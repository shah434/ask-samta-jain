// ============================================
// profile-view.js — "my profile" for a Jain user on the restrictions path
// (docs/SPEC_INGREDIENT_RESTRICTIONS_2026-10-18.md §7.6). Pure text builder.
//
// Layout and rules copied from ../ask-samta-ingredients/src/profile-view.js:
//  - list only what is FLAGGED; an unflagged food is simply absent
//  - the always-flagged foods are shown apart from the user's own choices,
//    never blurred together
//  - never invent a setting: a user with no list is told so
//  - show the date only when we really have one
//  - the only edit path mentioned is the one that exists (the button)
// ============================================

import { FOOD_KEYS, WARNING_KEYS, effectiveRestrictions, collapseRoots } from './restrictions.js';
import { t, label, removeHint } from './prefs-strings.js';

function formatDate(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

// chatEdit: may this user remove items by typing? Then say how, under the list.
export function getProfileViewText(user, lang, { chatEdit = false } = {}) {
  const r = effectiveRestrictions(user);
  const city = user?.city || t(lang, 'profile_city_unset');

  // A user with no list: say so, and let the button do the rest.
  if (!r.answered) return t(lang, 'profile_unset');

  const foods = FOOD_KEYS.filter((k) => r.foods.has(k));
  const warnings = WARNING_KEYS.filter((k) => r.warnings.has(k));

  const parts = [
    t(lang, 'profile_title'),
    `${t(lang, 'profile_always_heading')}\n${t(lang, 'profile_always')}`,
    foods.length
      ? `${t(lang, 'profile_also_heading')}\n${collapseRoots(foods).map((k) => `• ${label(lang, k)}`).join('\n')}`
      : `${t(lang, 'profile_also_heading')} ${t(lang, 'profile_none')}`,
  ];
  if (warnings.length) {
    parts.push(`${t(lang, 'profile_warn_heading')}\n${warnings.map((k) => `• ${label(lang, k)}`).join('\n')}`);
  }

  const hint = chatEdit ? removeHint(lang, r.foods) : '';
  if (hint) parts.push(hint);

  const tail = [];
  if (r.source === 'form') {
    const date = formatDate(user?.restrictions_set_at);
    if (date) tail.push(t(lang, 'profile_updated', { date }));
  } else if (r.source === 'level') {
    // Derived from an older choice and never saved from the form. No level name.
    tail.push(t(lang, 'profile_derived_note'));
  }
  tail.push(t(lang, 'profile_city', { city }));
  parts.push(tail.join('\n'));

  return parts.join('\n\n');
}
