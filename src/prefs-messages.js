// ============================================
// prefs-messages.js — the WhatsApp text sent after the form is saved
// (docs/SPEC_INGREDIENT_RESTRICTIONS_2026-10-18.md §7.4). Pure.
//
// It lists BOTH sides and what changed (newly flagged AND stopped), so a mistaken tick or untick is visible
// straight away: a false ✅ is worse than a false ✋.
// ============================================

import { FOOD_KEYS, WARNING_KEYS } from './restrictions.js';
import { t, formatList, removeHint } from './prefs-strings.js';

// before: { foods:Set, warnings:Set } | null   (null = a user who had no list)
// after:  { foods:Set, warnings:Set }          (both from effectiveRestrictions)
// chatEdit: may this user remove items by typing? Then say so (they are looking at
// their list right now, and nobody would guess it).
export function buildConfirmationText({ lang, before, after, chatEdit = false }) {
  const foodsOn = FOOD_KEYS.filter((k) => after.foods.has(k));
  const foodsOff = FOOD_KEYS.filter((k) => !after.foods.has(k));
  const warnsOn = WARNING_KEYS.filter((k) => after.warnings.has(k));
  const added = before
    ? [
        ...FOOD_KEYS.filter((k) => after.foods.has(k) && !before.foods.has(k)),
        ...WARNING_KEYS.filter((k) => after.warnings.has(k) && !before.warnings.has(k)),
      ]
    : [];
  const stopped = before
    ? [
        ...FOOD_KEYS.filter((k) => before.foods.has(k) && !after.foods.has(k)),
        ...WARNING_KEYS.filter((k) => before.warnings.has(k) && !after.warnings.has(k)),
      ]
    : [];

  const lines = [t(lang, 'conf_saved'), ''];
  lines.push(foodsOn.length ? t(lang, 'conf_flag', { list: formatList(lang, foodsOn) }) : t(lang, 'conf_flag_none'));
  // "I won't flag: <every food>" after "I won't flag anything beyond…" says the
  // same thing twice; the long list only helps when some foods ARE flagged.
  if (foodsOn.length && foodsOff.length) lines.push(t(lang, 'conf_noflag', { list: formatList(lang, foodsOff) }));
  if (warnsOn.length) lines.push(t(lang, 'conf_warn_on', { list: formatList(lang, warnsOn) }));
  if (added.length) lines.push(t(lang, 'conf_added', { list: formatList(lang, added) }));
  if (stopped.length) lines.push(t(lang, 'conf_stopped', { list: formatList(lang, stopped) }));
  const hint = chatEdit ? removeHint(lang, after.foods) : '';
  if (hint) lines.push('', hint);
  lines.push('', t(lang, 'conf_footer'));
  return lines.join('\n');
}
