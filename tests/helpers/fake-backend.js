// ============================================
// fake-backend.js — an in-memory Supabase (PostgREST subset) + WhatsApp + KV,
// so the preferences route can be tested end to end with no network.
//
// Supports exactly what the app uses: eq. / is.null / gt. / lt. filters,
// order=created_at.desc, limit, select, Prefer: return=representation.
// ============================================
import { vi } from 'vitest';

const clone = (o) => JSON.parse(JSON.stringify(o));
const RESERVED = new Set(['select', 'order', 'limit']);

function matches(row, filters) {
  for (const [col, expr] of filters) {
    const [op, ...rest] = expr.split('.');
    const val = rest.join('.');
    const cell = row[col];
    if (op === 'eq') { if (String(cell) !== val) return false; }
    else if (op === 'is' && val === 'null') { if (cell != null) return false; }
    else if (op === 'gt') { if (cell == null || !(new Date(cell) > new Date(val))) return false; }
    else if (op === 'lt') { if (cell == null || !(new Date(cell) < new Date(val))) return false; }
    else throw new Error(`fake-backend: unsupported filter ${col}=${expr}`);
  }
  return true;
}

export function makeKV() {
  const m = new Map();
  return {
    store: m,
    get: async (k) => (m.has(k) ? m.get(k) : null),
    put: async (k, v) => { m.set(k, v); },
    delete: async (k) => { m.delete(k); },
  };
}

export function makeBackend({ users = [], sessions = [] } = {}) {
  const state = {
    users: users.map(clone),
    prefs_sessions: sessions.map(clone),
    events: [],
    sent: [],            // { to, body } for every WhatsApp text
    requests: [],        // { method, table, query } for every REST call
    // switches the tests flip
    failUsersPatch: false,
    failUsersSelect: null,      // a column name: GETs that select it fail (500)
    corruptUsersPatch: false,   // PATCH "succeeds" but returns a row that is not what was sent
    emptyUsersPatch: false,     // PATCH matches zero rows
    failSend: false,
    throwSend: false,
    failInteractive: false,     // WhatsApp refuses button messages only
    claudeReplies: [],          // queued Claude replies, one per call
    claudeCalls: [],            // every request body sent to Claude
    reactions: [],
    // columns the users table does NOT have yet (migration not run): PostgREST
    // rejects the WHOLE request when a select or a PATCH names one.
    missingColumns: [],
  };

  async function handle(url, init = {}) {
    const u = new URL(url);
    const method = (init.method || 'GET').toUpperCase();

    if (u.host === 'api.anthropic.com') {
      state.claudeCalls.push(JSON.parse(init.body));
      const text = state.claudeReplies.length ? state.claudeReplies.shift() : '✅ SAFE — fine';
      return new Response(JSON.stringify({ content: [{ type: 'text', text }], usage: { input_tokens: 10, output_tokens: 5 } }), { status: 200 });
    }

    if (u.host === 'graph.facebook.com') {
      if (state.throwSend) throw new Error('network down');
      const body = JSON.parse(init.body);
      if (body.type === 'reaction') { state.reactions.push(body); return new Response('{}', { status: 200 }); }
      if (state.failSend || (state.failInteractive && body.type === 'interactive')) {
        return new Response('{"error":"nope"}', { status: 400 });
      }
      const params = body.interactive?.action?.parameters;
      state.sent.push({
        to: body.to,
        type: body.type,
        body: body.text?.body ?? body.interactive?.body?.text,
        button: params?.display_text,
        url: params?.url,
        buttons: body.interactive?.action?.buttons?.map((b) => b.reply),
      });
      return new Response('{}', { status: 200 });
    }

    const m = u.pathname.match(/^\/rest\/v1\/([a-z_]+)$/);
    if (!m) return new Response('not found', { status: 404 });
    const table = m[1];
    state.requests.push({ method, table, query: u.search });

    if (table === 'events') {
      state.events.push(JSON.parse(init.body));
      return new Response(null, { status: 201 });
    }
    if (!state[table]) return new Response('{"message":"no such table"}', { status: 404 });

    const filters = [...u.searchParams].filter(([k]) => !RESERVED.has(k));
    const rows = state[table];
    const prefer = (init.headers?.Prefer || '').toLowerCase();
    const wantsRows = prefer.includes('return=representation');
    const json = (data, status = 200) => new Response(JSON.stringify(data), { status });

    if (table === 'users' && state.missingColumns.length) {
      const named = [
        ...(u.searchParams.get('select') || '').split(','),
        ...(method === 'PATCH' || method === 'POST' ? Object.keys(JSON.parse(init.body || '{}')) : []),
      ];
      const bad = named.find((c) => state.missingColumns.includes(c));
      if (bad) return new Response(JSON.stringify({ message: `column users.${bad} does not exist` }), { status: 400 });
    }

    if (method === 'GET') {
      if (table === 'users' && state.failUsersSelect && (u.searchParams.get('select') || '').split(',').includes(state.failUsersSelect)) {
        return json({ message: 'down' }, 500);
      }
      let out = rows.filter((r) => matches(r, filters));
      if (u.searchParams.get('order') === 'created_at.desc') {
        out = [...out].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      }
      const limit = Number(u.searchParams.get('limit'));
      if (limit) out = out.slice(0, limit);
      const select = u.searchParams.get('select');
      if (select) {
        const cols = select.split(',');
        out = out.map((r) => Object.fromEntries(cols.map((c) => [c, r[c]])));
      }
      return json(clone(out));
    }

    if (method === 'POST') {
      const row = JSON.parse(init.body);
      if (table === 'prefs_sessions') {
        row.created_at = row.created_at || new Date().toISOString();
        row.leased_at = row.leased_at ?? null;
        row.completed_at = row.completed_at ?? null;
      }
      rows.push(row);
      return wantsRows ? json([clone(row)], 201) : new Response(null, { status: 201 });
    }

    if (method === 'PATCH') {
      if (table === 'users' && state.failUsersPatch) return new Response('{"message":"boom"}', { status: 500 });
      const patch = JSON.parse(init.body);
      let hit = rows.filter((r) => matches(r, filters));
      if (table === 'users' && state.emptyUsersPatch) hit = [];
      for (const r of hit) Object.assign(r, patch);
      if (table === 'users' && state.corruptUsersPatch && hit.length) {
        return json(hit.map((r) => ({ ...clone(r), restrictions: ['potato'] })));
      }
      return wantsRows ? json(clone(hit)) : new Response(null, { status: 204 });
    }

    if (method === 'DELETE') {
      const keep = rows.filter((r) => !matches(r, filters));
      const removed = rows.length - keep.length;
      state[table] = keep;
      state.lastDeleted = removed;
      return new Response(null, { status: 204 });
    }
    return new Response('bad method', { status: 405 });
  }

  const fetchMock = vi.fn(handle);
  return { state, fetchMock };
}

export function makeEnv(overrides = {}) {
  return {
    SUPABASE_URL: 'https://sb.test',
    SUPABASE_KEY: 'test-key',
    PHONE_NUMBER_ID: '999',
    WHATSAPP_TOKEN: 'wa-token',
    KV: makeKV(),
    PREFS_ENABLED: 'true',
    PREFS_ORIGIN: 'https://prefs.example.com',
    PREFS_WA_NUMBER: '19387770555',
    ANTHROPIC_KEY: 'test-claude-key',
    BOT_WA_LINK: 'wa.me/19387770555',
    ...overrides,
  };
}

export const PHONE = '15125550123';
// A list seeded in a test looks like one saved by the form AFTER eggs became a choice
// (restrictions_set_at far in the future of the cutoff), so it means exactly what it
// says. Pass restrictions_set_at yourself to test an OLD list (see restrictions.test.js).
export const FRESH_LIST_TIME = '2099-01-01T00:00:00.000Z';
export const baseUser = (extra = {}) => {
  const user = {
    phone_number: PHONE, community: 'jain', language: 'en', city: 'Austin',
    strictness: null, restrictions: null, ...extra,
  };
  if (Array.isArray(user.restrictions) && !('restrictions_set_at' in extra)) {
    user.restrictions_set_at = FRESH_LIST_TIME;
  }
  return user;
};
export const liveSession = (extra = {}) => ({
  token: 'tok-live', phone_number: PHONE, leased_at: null, completed_at: null,
  created_at: new Date().toISOString(),
  expires_at: new Date(Date.now() + 6 * 3600 * 1000).toISOString(), ...extra,
});
