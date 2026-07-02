// ============================================
// events.js — one analytics row per handled message
// ============================================
// Fire-and-forget insert into the Supabase `events` table (migration 003).
// NEVER on the critical path: the insert runs inside ctx.waitUntil and every
// failure is swallowed (logged only). Privacy: phone is hashed with the same
// hashPhone used for logs — raw phone numbers and message text never leave
// the request.
//
// fields: { journey, message_type, community?, strictness_set?, is_new_user? }
// ============================================

import { hashPhone } from './utils.js';

export function logEvent(env, ctx, phone, fields) {
  const task = (async () => {
    try {
      const phone_hash = await hashPhone(phone);
      const res = await fetch(`${env.SUPABASE_URL}/rest/v1/events`, {
        method: 'POST',
        headers: {
          apikey: env.SUPABASE_KEY,
          Authorization: `Bearer ${env.SUPABASE_KEY}`,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        },
        body: JSON.stringify({ phone_hash, ...fields }),
      });
      if (!res.ok) {
        console.log(`[events] insert_failed status=${res.status} journey=${fields.journey}`);
      }
    } catch (err) {
      console.log(`[events] insert_error err=${err.message}`);
    }
  })();
  if (ctx) ctx.waitUntil(task);
  return task; // returned for tests; production callers ignore it
}
