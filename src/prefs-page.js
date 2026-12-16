// ============================================
// prefs-page.js — the preferences form's HTML
// (docs/SPEC_INGREDIENT_RESTRICTIONS_2026-10-18.md §7.2).
//
// One self-contained document: inline CSS and JS, no external requests, so the
// route's strict CSP (default-src 'none') holds. The page is rendered on the
// server for the user's language (works for reading with no JS) and the script
// adds the language switch, the Save call and the saved / expired screens.
//
// Design: the brand is "calm, precise, unhurried" (PRODUCT.md) — warm neutral
// paper, one muted green, big type and big tap targets for older readers,
// light and dark, no motion.
// ============================================

import { FORM_GROUPS } from './restrictions.js';
import { LANGS, LANG_NAMES, EXAMPLES, normalizeLang, t, buildPageI18n } from './prefs-strings.js';

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// JSON that is safe inside a <script type="application/json"> block: no way to
// close the tag, open a comment, or hit the line separators that break old parsers.
export function jsonForScript(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

const CSS = `
:root{--bg:#faf8f4;--card:#ffffff;--ink:#1f2a24;--muted:#5d675f;--line:#d9d4c9;--accent:#2f5d50;--accent-ink:#ffffff;--soft:#eef3ef;--warn:#8a3b12}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#121815;--card:#1b231f;--ink:#eef1ec;--muted:#a3ada5;--line:#33403a;--accent:#8cc4b0;--accent-ink:#0f1a15;--soft:#22302a;--warn:#f0a77f}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:18px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans","Noto Sans Devanagari","Noto Sans Gujarati",Roboto,sans-serif}
main{max-width:640px;margin:0 auto;padding:20px 16px 120px}
h1{font-size:1.5rem;line-height:1.25;margin:8px 0 6px}
h2{font-size:1.05rem;margin:28px 0 8px;letter-spacing:.01em}
p{margin:0 0 12px}
.muted{color:var(--muted)}
.tools{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 10px}
.tools button{min-height:44px;padding:8px 16px;border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:999px;font:inherit;cursor:pointer}
.hint{margin:0 0 8px}
.changes p{margin:0 0 8px}
.langs{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 8px}
.langs button{min-height:44px;padding:8px 16px;border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:999px;font:inherit;cursor:pointer}
.langs button[aria-pressed="true"]{background:var(--accent);color:var(--accent-ink);border-color:var(--accent)}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;overflow:hidden}
.locked{background:var(--soft);border:1px solid var(--line);border-radius:14px;padding:14px 16px}
.row{display:flex;gap:14px;align-items:flex-start;padding:14px 16px;min-height:56px;cursor:pointer}
.row+.row{border-top:1px solid var(--line)}
.row input{width:28px;height:28px;flex:none;margin:2px 0 0;accent-color:var(--accent)}
.name{display:block}
.ex{display:block;color:var(--muted);font-size:.9rem;margin-top:2px}
.bar{position:fixed;left:0;right:0;bottom:0;background:var(--bg);border-top:1px solid var(--line);padding:12px 16px calc(12px + env(safe-area-inset-bottom))}
.bar-inner{max-width:640px;margin:0 auto}
.btn{display:block;width:100%;min-height:56px;padding:12px 16px;border:0;border-radius:12px;background:var(--accent);color:var(--accent-ink);font:inherit;font-weight:600;text-align:center;text-decoration:none;cursor:pointer}
.btn[disabled]{opacity:.6;cursor:default}
.err{color:var(--warn);margin:0 0 10px}
.big{font-size:1.5rem}
[hidden]{display:none!important}
:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
`;

// The browser side. ES5-style on purpose: it must run on old phones.
const SCRIPT = `
(function () {
  var D = JSON.parse(document.getElementById('d').textContent);
  var lang = D.lang;
  var $ = function (id) { return document.getElementById(id); };
  function say(key) { return (D.i18n[lang] && D.i18n[lang][key]) || D.i18n.en[key] || ''; }
  var changes = null;
  function names(tokens) {
    var out = [];
    for (var i = 0; i < tokens.length; i++) out.push(say('cat_' + tokens[i]));
    return out.join(', ');
  }
  function renderChanges() {
    var box = $('changes');
    if (!box || !changes) return;
    while (box.firstChild) box.removeChild(box.firstChild);
    var lines = [];
    if (changes.added.length) lines.push(say('saved_added').split('{list}').join(names(changes.added)));
    if (changes.removed.length) lines.push(say('saved_removed').split('{list}').join(names(changes.removed)));
    if (!lines.length) lines.push(say('saved_nochange'));
    for (var i = 0; i < lines.length; i++) {
      var p = document.createElement('p');
      p.textContent = lines[i];
      box.appendChild(p);
    }
  }
  function apply() {
    document.documentElement.lang = lang;
    var nodes = document.querySelectorAll('[data-k]');
    for (var i = 0; i < nodes.length; i++) nodes[i].textContent = say(nodes[i].getAttribute('data-k'));
    document.title = say('page_title');
    var bs = document.querySelectorAll('[data-lang]');
    for (var j = 0; j < bs.length; j++) bs[j].setAttribute('aria-pressed', bs[j].getAttribute('data-lang') === lang ? 'true' : 'false');
    renderChanges();
  }
  function setGroup(id, on) {
    var boxes = document.querySelectorAll('.card[data-group="' + id + '"] input[name="k"]');
    for (var i = 0; i < boxes.length; i++) boxes[i].checked = on;
  }
  var tickBtns = document.querySelectorAll('[data-tick],[data-clear]');
  for (var t = 0; t < tickBtns.length; t++) {
    tickBtns[t].addEventListener('click', function (e) {
      var el = e.currentTarget;
      if (el.getAttribute('data-tick')) setGroup(el.getAttribute('data-tick'), true);
      else setGroup(el.getAttribute('data-clear'), false);
    });
  }
  function show(id) {
    var views = ['form', 'saved', 'dead'];
    for (var i = 0; i < views.length; i++) $(views[i]).hidden = views[i] !== id;
    $('bar').hidden = id !== 'form';
    var h = $(id).querySelector('h1');
    if (h) { h.setAttribute('tabindex', '-1'); h.focus(); }
    window.scrollTo(0, 0);
  }
  var langBtns = document.querySelectorAll('[data-lang]');
  for (var b = 0; b < langBtns.length; b++) {
    langBtns[b].addEventListener('click', function (e) { lang = e.currentTarget.getAttribute('data-lang'); apply(); });
  }
  var save = $('save');
  save.addEventListener('click', function () {
    var boxes = document.querySelectorAll('input[name="k"]');
    var checked = [];
    for (var i = 0; i < boxes.length; i++) if (boxes[i].checked) checked.push(boxes[i].value);
    $('err').hidden = true;
    save.disabled = true;
    save.textContent = say('saving');
    fetch('/api/prefs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: D.token, checked: checked, lang: lang, v: 2 })
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, j: j }; });
    }).then(function (res) {
      if (res.status === 200 && res.j && res.j.ok) {
        $('saved-body').setAttribute('data-k', res.j.messageSent ? 'saved_body' : 'saved_body_nomsg');
        changes = res.j.changes || { added: [], removed: [] };
        apply();
        show('saved');
      } else if (res.status === 410) {
        if (res.j && res.j.reason === 'list_changed') {
          $('dead-h').setAttribute('data-k', 'dead_heading_changed');
          $('dead-b').setAttribute('data-k', 'dead_body_changed');
          apply();
        }
        show('dead');
      } else {
        throw new Error('save');
      }
    }).catch(function () {
      save.disabled = false;
      save.textContent = say('save');
      $('err').textContent = say('save_failed');
      $('err').hidden = false;
    });
  });
  apply();
})();
`;

function langToggle(lang) {
  return `<div class="langs" role="group" aria-label="${escapeHtml(t(lang, 'lang_aria'))}">${LANGS.map(
    (l) => `<button type="button" data-lang="${l}" aria-pressed="${l === lang}">${escapeHtml(LANG_NAMES[l])}</button>`
  ).join('')}</div>`;
}

function rowHtml(key, kind, lang, checked, i18n) {
  const nameKey = kind === 'warn' ? `warn_${key}` : `cat_${key}`;
  const exKey = kind === 'warn' ? `hint_${key}` : null;
  const name = i18n[lang][nameKey];
  const ex = kind === 'warn' ? i18n[lang][exKey] : (EXAMPLES[key] || '');
  const exHtml = kind === 'warn'
    ? `<span class="ex" data-k="${exKey}">${escapeHtml(ex)}</span>`
    : (ex ? `<span class="ex">${escapeHtml(ex)}</span>` : '');
  return `<label class="row"><input type="checkbox" name="k" value="${escapeHtml(key)}"${checked ? ' checked' : ''}>`
    + `<span><span class="name" data-k="${nameKey}">${escapeHtml(name)}</span>${exHtml}</span></label>`;
}

// ticked: Set of editable keys to pre-tick. waLink: https://wa.me/<number>?text=… or null.
export function renderPrefsPage({ token, lang, ticked, waLink }) {
  const L = normalizeLang(lang);
  const i18n = buildPageI18n();
  const groups = FORM_GROUPS.map((g) => {
    const kind = g.id === 'warn' ? 'warn' : 'food';
    const rows = g.keys.map((k) => rowHtml(k, kind, L, ticked.has(k), i18n)).join('');
    // The root vegetables are eleven separate choices: a hint and Tick all / Clear all
    // so someone who avoids them all does not have to tap eleven times.
    const tools = g.id === 'roots'
      ? `<p class="muted hint" data-k="roots_hint">${escapeHtml(i18n[L].roots_hint)}</p>`
        + `<div class="tools"><button type="button" data-tick="roots" data-k="tick_all">${escapeHtml(i18n[L].tick_all)}</button>`
        + `<button type="button" data-clear="roots" data-k="clear_all">${escapeHtml(i18n[L].clear_all)}</button></div>`
      : '';
    return `<h2 data-k="${g.titleKey}">${escapeHtml(i18n[L][g.titleKey])}</h2>${tools}<div class="card" data-group="${g.id}">${rows}</div>`;
  }).join('');
  const data = jsonForScript({ token, lang: L, i18n, waLink: waLink || null });
  const backBtn = waLink
    ? `<a class="btn" id="back" href="${escapeHtml(waLink)}" data-k="back_to_whatsapp">${escapeHtml(i18n[L].back_to_whatsapp)}</a>`
    : '';
  return `<!doctype html>
<html lang="${L}"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(i18n[L].page_title)}</title>
<style>${CSS}</style>
</head><body><main>
${langToggle(L)}
<section id="form">
<h1 data-k="page_title">${escapeHtml(i18n[L].page_title)}</h1>
<p class="muted" data-k="page_intro">${escapeHtml(i18n[L].page_intro)}</p>
<div class="locked"><strong data-k="locked_heading">${escapeHtml(i18n[L].locked_heading)}</strong><br><span data-k="locked_body">${escapeHtml(i18n[L].locked_body)}</span></div>
${groups}
</section>
<section id="saved" hidden>
<h1 class="big" data-k="saved_heading">${escapeHtml(i18n[L].saved_heading)}</h1>
<div class="changes" id="changes"></div>
<p id="saved-body" data-k="saved_body">${escapeHtml(i18n[L].saved_body)}</p>
${backBtn}
</section>
<section id="dead" hidden>
<h1 id="dead-h" data-k="dead_heading">${escapeHtml(i18n[L].dead_heading)}</h1>
<p id="dead-b" data-k="dead_body">${escapeHtml(i18n[L].dead_body)}</p>
${waLink ? `<a class="btn" href="${escapeHtml(waLink)}" data-k="dead_button">${escapeHtml(i18n[L].dead_button)}</a>` : ''}
</section>
</main>
<div class="bar" id="bar"><div class="bar-inner">
<p class="err" id="err" role="alert" hidden></p>
<button type="button" class="btn" id="save" data-k="save">${escapeHtml(i18n[L].save)}</button>
</div></div>
<script type="application/json" id="d">${data}</script>
<script>${SCRIPT}</script>
</body></html>`;
}

// wa.me link that opens WhatsApp with "change my preferences" typed in.
export function waLinkFor(env) {
  const number = String(env?.PREFS_WA_NUMBER || '').replace(/\D/g, '');
  if (!number) return null;
  return `https://wa.me/${number}?text=${encodeURIComponent('change my preferences')}`;
}

// The page for an unknown, expired, used, replaced or malformed link. ONE body
// for all of them, in all three languages stacked, so a probing request learns
// nothing about which case it hit and nothing depends on a language we do not
// know yet.
//
// The one exception: listChanged, for a real link that was closed because its owner
// changed the list in chat. Without a reason that would look like a fault.
export function renderDeadPage({ waLink, listChanged = false }) {
  const suffix = listChanged ? '_changed' : '';
  const blocks = LANGS.map((l) => `<section lang="${l}">`
    + `<h1>${escapeHtml(t(l, `dead_heading${suffix}`))}</h1><p>${escapeHtml(t(l, `dead_body${suffix}`))}</p>`
    + (waLink ? `<a class="btn" href="${escapeHtml(waLink)}">${escapeHtml(t(l, 'dead_button'))}</a>` : '')
    + `</section>`).join('<hr>');
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<meta name="referrer" content="no-referrer">
<title>Samta</title>
<style>${CSS}hr{border:0;border-top:1px solid var(--line);margin:24px 0}</style>
</head><body><main>${blocks}</main></body></html>`;
}
