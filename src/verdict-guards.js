// Pure post-processing of Claude's food verdict text. No I/O, no env.
// Extracted verbatim from handleRebuildFood so it can be characterization-tested.

import { stripTags, stripLevelMenu, stripLeadingFalseVerdict } from './utils.js';
import { labelFor, ORDINAL, LEVELS } from './strictness.js';

// Case 1 (both paths, identical): Claude wrote ✋ NOT SAFE but its closing line
// confirms the food is fine for this user. Flip the verdict, turn every ✗
// ingredient line into ✓, drop the correction line, add a short close.
// `onFlip` is called only when the flip happens (so the caller can log).
const SELF_CORRECTION_LINE = /\n[^\n]*\b(?:safe for you overall|this is safe for you|are allowed[^.]*safe)\b[^\n]*$/i;
function flipSelfCorrectedVerdict(text, onFlip) {
  const hasNotSafeVerdict = /^✋\s*NOT SAFE/i.test(text.trimStart());
  if (!(hasNotSafeVerdict && SELF_CORRECTION_LINE.test(text))) return text;
  const out = text
    .replace(/✋\s*NOT SAFE/, '✅ SAFE')
    .replace(/^✗([^\n]*)/gm, '✓$1')
    .replace(SELF_CORRECTION_LINE, '')
    .trim() + '\nAll good 🙏🏾';
  onFlip();
  return out;
}

// applyVerdictGuards(responseText, user, opts?) → cleaned string.
// opts.log, if given, is called with each log line the guards emit.
// opts.restrictions === true selects the Jain restrictions path (personal list,
// no levels — docs/SPEC_INGREDIENT_RESTRICTIONS_*, §6.5). Anything else is the
// level path, which is unchanged and still serves BAPS and every user while the
// switch is off (pinned by tests/verdict-guards.test.js).
//
// On the restrictions path the level-keyed work is skipped (unset-user rewrites,
// the "not permitted at <Level>" correction block) and the guards that only
// compare the header with the ✗/⚠️ lines run for every user. They need no
// knowledge of the user's list because the prompt tells Claude to put ✗ only on
// an avoided category. Known limit: this does not check that ✗ landed on the
// RIGHT ingredient, only that the header agrees with the lines.
export function applyVerdictGuards(response, user, opts = {}) {
  const log = opts.log || (() => {});
  const restrictions = opts.restrictions === true;

  let cleanResponse = stripTags(response)
    .replace(/TODAY_IS_TITHI:\s*(true|false)/gi, '')
    .replace(/TODAY_TITHI_NAME:.*$/gim, '')
    .replace(/^.*MULTILEVEL:\s*true.*$/gim, '')
    .trim();

  // Restrictions path: the new-user marker is a hidden signal to the system
  // (rebuild-food.js reads it BEFORE calling this), never part of the message.
  if (restrictions) {
    cleanResponse = cleanResponse.replace(/^.*PREFS_OFFER:\s*true.*$/gim, '').trim();
  }

  // For unset users: Claude sometimes leads with ✋ NOT SAFE (wrong — treating
  // a level-dependent food like alcohol as always-banned) then self-corrects to
  // the proper threshold line. Strip the false opening, keep the threshold.
  if (!restrictions && !user.strictness) {
    // Leading false NOT SAFE followed by a threshold line (e.g. alcohol bug).
    cleanResponse = stripLeadingFalseVerdict(cleanResponse);
    // Transition phrases Claude adds when it knows strictness is unset:
    // "Since your strictness isn't set yet, here's where this falls: ✅ SAFE…"
    // Strip just the preamble clause, leave the threshold line intact.
    cleanResponse = cleanResponse
      .replace(/^[^\n]*\bstrictness(?:\s+isn?'?t?\s+set|'?s\s+not\s+set|\s+is(?:n'?t)?\s+set)\b[^:—]*[:—]\s*/im, '')
      .trim();
  }

  // Suppress any level menu Claude generated itself — the prompt tells it the
  // system appends that question, but it sometimes adds its own. We own the ask
  // (capped below), so strip Claude's unconditionally, or a menu would keep
  // appearing even after the cap. Our question is appended later, untouched.
  cleanResponse = stripLevelMenu(cleanResponse);

  // Guard: ⚠️ UNCERTAIN header but a ✗ line exists → always-banned ingredient
  // present. Claude sometimes picks UNCERTAIN when an uncertain ingredient
  // (natural flavors) co-exists with an always-banned one (gelatin), letting the
  // uncertain item "win" the header. Always-banned beats uncertain — upgrade.
  if (/^⚠️\s*UNCERTAIN/i.test(cleanResponse.trimStart()) && /^✗/m.test(cleanResponse)) {
    cleanResponse = cleanResponse.replace(/^⚠️\s*UNCERTAIN/, '✋ NOT SAFE');
    log('[verdict] upgraded UNCERTAIN→NOT SAFE: always-banned ✗ ingredient present');
  }

  // Gap 1: ✅ SAFE header + ✗ ingredient line (unset user) → must be NOT SAFE.
  // The hasSafeVerdict block below covers set users; unset users were unguarded.
  // ✗ at line-start is exclusively a label-scan ingredient marker — no false-positive risk.
  //
  // Gap 2: ✅ SAFE header + ⚠️ ingredient line (unset user) → must be UNCERTAIN.
  // ⚠️ appears in general responses too (warnings, notes), so this guard requires the
  // *Ingredients:* header to confirm we're actually in a label scan format.
  // On the restrictions path both run for every user (there is no "unset" level
  // to wait for): the header must agree with the ✗/⚠️ lines.
  if ((restrictions || !user.strictness) && /^✅\s*SAFE/i.test(cleanResponse.trimStart())) {
    const tag = restrictions ? '' : ' (unset)';
    if (/^✗/m.test(cleanResponse)) {
      cleanResponse = cleanResponse.replace(/^✅\s*SAFE/, '✋ NOT SAFE');
      log(`[verdict] upgraded SAFE→NOT SAFE${tag}: ✗ ingredient present`);
    } else if (/^\*Ingredients:\*\s*$/m.test(cleanResponse) && /^⚠️/m.test(cleanResponse)) {
      cleanResponse = cleanResponse.replace(/^✅\s*SAFE/, '⚠️ UNCERTAIN');
      log(`[verdict] upgraded SAFE→UNCERTAIN${tag}: ⚠️ ingredient in label scan`);
    }
  }

  // Restrictions path: Case 1 only (a self-correction that says the food is fine
  // for this user). The level block below does not run.
  if (restrictions) {
    cleanResponse = flipSelfCorrectedVerdict(cleanResponse, () => log('[verdict] self_correction detected, corrected not_safe→safe (restrictions)'));
  }

  // -- Verdict correction -------------------------------------------------------
  // Runs only when strictness is set (we know the user's actual level), and
  // never on the restrictions path.
  if (!restrictions && user.strictness) {
    const lvl = user.strictness; // canonical key, e.g. 'flex' | 'very_strict'
    // The prompt refers to levels by their label ("Flex", "Very Strict"). Match
    // either the label or the raw key so corrections fire regardless of phrasing.
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const lvlAlt = `(?:${esc(labelFor(lvl))}|${esc(lvl)})`;

    // Case 1: Claude self-corrected — wrote ✋ NOT SAFE but closing line confirms it's safe.
    // Flip verdict, fix all ✗ ingredient lines, strip the correction paragraph.
    cleanResponse = flipSelfCorrectedVerdict(cleanResponse, () => log(`[verdict] self_correction detected, corrected not_safe→safe strictness=${lvl}`));

    // Fix contradictory lines: ✓ symbol but body says "not permitted at [level]".
    cleanResponse = cleanResponse.replace(
      /^✓([^\n]*\bnot permitted at\b[^\n]*)$/gm, '✗$1'
    );

    // Case 2: Claude pre-decided ✅ SAFE but correctly flagged an ingredient below.
    const hasSafeVerdict = /^✅\s*SAFE/i.test(cleanResponse.trimStart());

    // Bug fix: allow optional words between "at" and the level name
    // e.g. "not permitted at your Moderate level" would previously not match.
    const notPermittedHere =
      new RegExp(`not permitted at (?:\\w+ )?${lvlAlt}`, 'i').test(cleanResponse) ||
      new RegExp(`not (?:safe|allowed) at (?:\\w+ )?${lvlAlt}`, 'i').test(cleanResponse);

    // Bug fix: detect when Claude names a threshold more relaxed than the user's level,
    // meaning the food is NOT permitted at the user's current level.
    // e.g. "Eggs are permitted at Relaxed" for a Flex user → eggs are NOT safe at Flex.
    const moreRelaxedLabels = LEVELS
      .filter(k => ORDINAL[k] > ORDINAL[lvl])
      .map(k => labelFor(k).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const permittedAtMoreRelaxed = moreRelaxedLabels.length > 0 && (() => {
      const lbls = moreRelaxedLabels.join('|');
      return (
        new RegExp(`\\bonly(?:\\s+(?:permitted|allowed))?\\s+at\\s+(?:${lbls})\\b`, 'i').test(cleanResponse) ||
        new RegExp(`\\b(?:permitted|allowed)\\s+only\\s+at\\s+(?:${lbls})\\b`, 'i').test(cleanResponse) ||
        new RegExp(`\\bpermitted at\\s+(?:${lbls})\\b`, 'i').test(cleanResponse)
      );
    })();

    const hasFlaggedIngredient =
      /^✗/m.test(cleanResponse) ||
      notPermittedHere ||
      new RegExp(`at ${lvlAlt}[^.]*not be permitted`, 'i').test(cleanResponse) ||
      new RegExp(`at ${lvlAlt}[^.]*not safe`, 'i').test(cleanResponse) ||
      new RegExp(`at ${lvlAlt}[^.]*would not`, 'i').test(cleanResponse) ||
      /i.?d skip this/i.test(cleanResponse) ||
      permittedAtMoreRelaxed;
    if (hasSafeVerdict && hasFlaggedIngredient) {
      cleanResponse = cleanResponse.replace(/✅\s*SAFE/, '✋ NOT SAFE');
      log(`[verdict] corrected safe→not_safe strictness=${lvl} permittedAtMoreRelaxed=${permittedAtMoreRelaxed}`);
    }
  }

  // Strip self-correction blocks: Claude writes "Wait — [reason]\n\n[full corrected response]".
  // Keep only the corrected version after the "Wait" paragraph.
  const waitMatch = cleanResponse.match(/\nWait[—–\-][^\n]*\n\n((?:✋|✅|⚠️)[\s\S]+)/i);
  if (waitMatch) {
    cleanResponse = waitMatch[1].trim();
    log('[response] stripped self-correction block');
  }

  return cleanResponse;
}
