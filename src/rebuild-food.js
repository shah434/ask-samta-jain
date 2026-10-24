// Handles food questions (text) and label/product image scans.
// This is the default journey — everything that isn't claimed by another handler.

import { formatEventsForClaude } from './calendar.js';
import { callClaude, CLAUDE_UNAVAILABLE } from './claude.js';
import { sendMessage } from './whatsapp.js';
import { updateUser } from './database.js';
import { buildSystemPrompt, buildHistoryMessages, buildHistoryUpdate, verdictFooter } from './utils.js';
import { searchProductIngredients } from './search.js';
import { serializePending, readPending } from './pending.js';
import { getStrictnessQuestion } from './onboarding.js';
import { shouldAskStrictness } from './strictness.js';
import { applyVerdictGuards } from './verdict-guards.js';
import { usesRestrictions, effectiveRestrictions, shouldOfferForm } from './restrictions.js';
import { sendPrefsButton } from './prefs-offer.js';
import { normalizeLang, offerText } from './prefs-strings.js';

const TITHI_CLAIM_PATTERNS = [
  /\btoday\s+is\s+(a\s+)?(?:beej|bij|chaturdashi|chaumasi|paryushan(?:a)?|ekadashi|atthai|attham|chhath|punam|ashtami|nom|amavasya|purnima|fast day|tithi)\b/i,
  /\b(?:it\s+is|it'?s)\s+(?:beej|bij|chaturdashi|chaumasi|paryushan(?:a)?|ekadashi|atthai|attham|chhath|punam|ashtami|nom|amavasya|purnima)\b/i,
  /\bno food (?:should be eaten )?until tomorrow\b/i,
  /\btoday\s+is\s+a\s+fast(?:ing)?\s+day\b/i,
];

function isLikelyGreeting(text) {
  return /^(hi|hello|hey|jai jinendra|namaste|hola)\b/i.test((text || '').trim());
}

// context = { messageType, imagePromise, calendarEvents, t0, ctx, prefsOn }
// prefsOn: the PREFS_ENABLED switch for this user (worker.js); absent means off.
export async function handleRebuildFood(phone, text, user, intent, env, context) {
  const { messageType, imagePromise, calendarEvents, t0, ctx, prefsOn } = context;
  // Jain restrictions path (personal list) vs today's level path.
  const restrictionsOn = usesRestrictions(user, prefsOn === true);

  // -- Calendar data ---------------------------------------------------------
  // Only Jain users need it, and only when the query touches fasting/tithi/today.
  // Pure ingredient or label checks don't need upcoming events — skipping saves
  // tokens in the dynamic prompt block (the only block that isn't prompt-cached).
  // Always include calendar for Jain users — even plain food questions need
  // today's tithi status so Claude doesn't hallucinate yesterday's fast from history.
  const needsCalendar = user.community === 'jain';
  const calendarData = needsCalendar
    ? formatEventsForClaude(calendarEvents, user.timezone, 3)
    : '';

  const m = calendarData.match(/TODAY_IS_TITHI:\s*true[\s\S]*?TODAY_TITHI_NAME:\s*(.+)/i);
  const tithiFact = m ? `Today is ${m[1].trim()} 🙏🏾\n\n` : '';

  // -- Build Claude messages --------------------------------------------------
  let claudeMessages = [];
  let searchSnippets = null;
  let scanBranch = null;
  let productName = null;
  let response; // set here for image branch A; set after the block for B and text

  // Built once and reused across all paths. Branch B reassigns after search
  // results are available; text path uses this directly.
  let system = buildSystemPrompt(user, calendarData, '', null, { prefsOn: prefsOn === true });

  if (messageType === 'image') {
    try {
      const { base64, mimeType } = await imagePromise;
      console.log(`[perf] image_ready=${Date.now() - t0}ms`);

      // Single Claude call: identify whether the ingredient list is visible AND
      // analyse it if so. Branch A (label visible) returns the full verdict here,
      // eliminating the separate identification round-trip. Branch B (product
      // front) returns "PRODUCT: <name>" and we fall through to a Brave search
      // followed by a second Claude call with the text-only search snippets.
      const identifyPrompt = text
        ? `${text}\n\nIMPORTANT: If the full ingredient list is NOT visible in this image, your ENTIRE reply must be exactly this format and nothing else:\nPRODUCT: [full product name and brand]\nDo NOT explain. Do NOT ask questions. Do NOT say anything else.`
        : `If the full ingredient list is visible in this image, scan it and assess each ingredient for my diet.\n\nIMPORTANT: If only the product front is visible (no ingredient list), your ENTIRE reply must be exactly:\nPRODUCT: [full product name and brand]\nNothing else — no explanation, no questions, just that one line.`;

      console.log(`[perf] claude_start=${Date.now() - t0}ms`);
      const firstReply = await callClaude([{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mimeType, data: base64 } },
          { type: 'text', text: identifyPrompt }
        ]
      }], system, env, 600, ctx);
      console.log(`[perf] claude_done=${Date.now() - t0}ms`);

      // API failure — apologise and stop. No history write, no strictness ask.
      if (firstReply === null) {
        await sendMessage(phone, CLAUDE_UNAVAILABLE, env);
        return true;
      }

      // Fallback: Claude sometimes ignores the PRODUCT: format and writes a
      // conversational response instead. If it mentions it can't read the ingredient
      // list but named the product, extract the name and continue as Branch B.
      let resolvedFirstReply = firstReply;
      const cantReadIngredients = /back (panel|label|photo)|ingredient[^.]*not.*(?:visible|readable|clear)|can'?t (?:see|read).*ingredient|send.*(?:back|clearer)|clearer (?:image|photo)/i.test(firstReply);
      if (cantReadIngredients && !firstReply.trim().toUpperCase().startsWith('PRODUCT:')) {
        const nameMatch = firstReply.match(/(?:this is (?:a )?|it'?s (?:a )?|see (?:this is (?:a )?)?|recognize[^a-z]*(?:as (?:a )?)?)([A-Z][A-Za-z0-9®™\s'-]{4,80})/);
        if (nameMatch) {
          resolvedFirstReply = `PRODUCT: ${nameMatch[1].trim()}`;
          console.log(`[image] format_fallback extracted="${nameMatch[1].trim()}"`);
        } else {
          // Regex couldn't extract the name from the conversational response.
          // Make a focused second call — just identify the product, nothing else.
          console.log(`[image] name_extract_retry latency=${Date.now() - t0}ms`);
          const retryReply = await callClaude([{
            role: 'user',
            content: [
              { type: 'image', source: { type: 'base64', media_type: mimeType, data: base64 } },
              { type: 'text', text: 'What product is shown in this image? Reply in exactly this format and nothing else:\nPRODUCT: [full product name and brand]' }
            ]
          }], system, env, 30, ctx);
          if (retryReply && retryReply.trim().toUpperCase().startsWith('PRODUCT:')) {
            resolvedFirstReply = retryReply.trim();
            console.log(`[image] name_extract_retry success="${retryReply.trim()}"`);
          } else {
            console.log(`[image] name_extract_retry failed response="${(retryReply || '').trim()}" latency=${Date.now() - t0}ms`);
            await sendMessage(phone, `I can see the front of the package but not the ingredient list. Can you send a photo of the back label? 🙏🏾`, env);
            return true;
          }
        }
      }

      if (resolvedFirstReply.trim().toUpperCase().startsWith('PRODUCT:')) {
        // Branch B: product front — search for ingredients then call Claude again
        scanBranch = 'B';
        // Only the first line — Claude sometimes appends an explanation paragraph
        // after the "PRODUCT: <name>" line, which would pollute the search query.
        productName = resolvedFirstReply.trim().slice(8).split('\n')[0].trim() || null;
        console.log(`[image] branch=B product="${productName}" latency=${Date.now() - t0}ms`);

        const snippets = productName ? await searchProductIngredients(productName, env) : null;
        if (!snippets) {
          await sendMessage(phone,
            `I couldn't find ingredient info for ${productName || 'this product'} online. Can you send a photo of the back label or ingredients panel? 🙏🏾`,
            env);
          return true;
        }
        searchSnippets =
          `PRODUCT SEARCH RESULTS — ${productName}\n` +
          `User sent a photo of the product front (no ingredient list visible).\n` +
          `Web snippets retrieved to identify ingredients:\n\n${snippets}\n\n` +
          `Use these to identify likely ingredients. If no clear ingredient list, ask for the back label. Do not invent ingredients.`;
        system = buildSystemPrompt(user, calendarData, '', searchSnippets, { prefsOn: prefsOn === true });
        claudeMessages = [{
          role: 'user',
          content: text || `Please check if ${productName} is safe for my diet based on the search results provided.`
        }];
        // response will be set by the main callClaude below
      } else {
        // Branch A: ingredient list visible — first reply IS the full analysis
        scanBranch = 'A';
        console.log(`[image] branch=A latency=${Date.now() - t0}ms`);
        response = firstReply;
      }
    } catch (err) {
      console.log('Image processing error:', err.message);
      await sendMessage(phone, 'I could not process that image. Please try a clearer photo or type out the ingredients list.', env);
      return true;
    }
  } else {
    claudeMessages = [...buildHistoryMessages(user), { role: 'user', content: text }];
  }

  // -- Second Claude call for branch B and all text messages -----------------
  if (!response) {
    console.log(`[perf] claude_start=${Date.now() - t0}ms`);
    response = await callClaude(claudeMessages, system, env, scanBranch === 'B' ? 400 : 250, ctx);
    console.log(`[perf] claude_done=${Date.now() - t0}ms`);
  }

  // API failure — apologise and stop. No verdict correction, no history write.
  if (response === null) {
    await sendMessage(phone, CLAUDE_UNAVAILABLE, env);
    return true;
  }

  // MULTILEVEL marker: the prompt emits this for an unset user when the verdict
  // is level-dependent. Detect before stripping — it drives the reactive ask.
  const multiLevelVerdict = /MULTILEVEL:\s*true/i.test(response);
  // Restrictions path: the new-user marker ("I wrote a ⚠️ not-everyone-avoids-this
  // line for someone with no list yet"). Read BEFORE the guards strip it.
  const offerMarker = restrictionsOn && /PREFS_OFFER:\s*true/i.test(response);

  let cleanResponse = applyVerdictGuards(response, user, { log: (line) => console.log(line), restrictions: restrictionsOn });


  // -- Scan log (image only) --------------------------------------------------
  if (messageType === 'image' && scanBranch) {
    try {
      await env.KV.put(
        `log:image:${new Date().toISOString()}:${Math.random().toString(36).slice(2, 8)}`,
        JSON.stringify({ productName, branch: scanBranch, snippetsFound: !!searchSnippets, response: cleanResponse, latencyMs: Date.now() - t0 }),
        { expirationTtl: 2592000 }
      );
    } catch {}
  }

  // -- Tithi-claim guard: prevent hallucinated tithi claims -------------------
  const calendarHadToday = /TODAY_IS_TITHI:\s*true/i.test(calendarData);
  if (!calendarHadToday && TITHI_CLAIM_PATTERNS.some(p => p.test(cleanResponse))) {
    const sentences = cleanResponse.split(/(?<=[.!?])\s+/);
    cleanResponse = sentences.filter(s => !TITHI_CLAIM_PATTERNS.some(p => p.test(s))).join(' ').trim()
      || "Let me know what you'd like to check 🙏🏾";
  }

  // -- Strictness ask --------------------------------------------------------
  // Ask the unset user their level ONLY when this answer was level-dependent —
  // Claude signals that with the MULTILEVEL marker (a food/label/medicine
  // verdict that changes with level). Safe-at-all-levels and never-permitted
  // answers carry no marker, so casual chatter ("thanks", "who are you") that
  // falls through classify's default `general` bucket never triggers an ask.
  //
  // A persistent per-user counter (strictness_ask_count) caps total asks at
  // STRICTNESS_ASK_MAX, so we stop nagging even across many sessions. The
  // transient strictness pending only blocks a double-ask while one is open.
  // Gap 3: if the final verdict is ✋ NOT SAFE (always-banned), suppress the
  // strictness ask even if Claude wrongly emitted MULTILEVEL:true. Asking
  // "what's your level?" after a definitive NOT SAFE is confusing — gelatin
  // fails at every level, so the level is irrelevant.
  const responseIsAlwaysBanned = /^✋\s*NOT SAFE/i.test(cleanResponse.trimStart());

  const askCount = user.strictness_ask_count || 0;
  // The numbered level question belongs to the level path only. A Jain user on
  // the restrictions path gets a button to the form instead (below), never this.
  const needsStrictnessAsk = !restrictionsOn && shouldAskStrictness({
    strictnessSet: !!user.strictness,
    multiLevelVerdict: multiLevelVerdict && !responseIsAlwaysBanned,
    askCount,
    alreadyAsked: readPending(user.pending_action)?.need === 'strictness',
    isFasting: intent.prompt_blocks.includes('fasting'),
    isGreeting: isLikelyGreeting(text),
  });

  const setPendingThisTurn = needsStrictnessAsk;
  if (setPendingThisTurn) {
    cleanResponse += '\n\n' + getStrictnessQuestion(user.community);
    const fields = { strictness_ask_count: askCount + 1 };
    const rec = serializePending({ need: 'strictness', intent });
    if (rec) fields.pending_action = rec;
    await updateUser(phone, fields, env);
  }

  // -- Send ------------------------------------------------------------------
  // Footer goes on label scans only, and only at send time — cleanResponse
  // itself stays footer-free so the followup-pending check and history never
  // see it. Two suppressions:
  //   - strictness ask appended this turn: the footer would sit between the
  //     question and the user's numbered reply (a second "close")
  //   - non-verdict replies ("send a clearer photo", fallback text): nothing
  //     was checked, so "checked with Samta" would be wrong
  if (!cleanResponse) cleanResponse = "Let me know what you'd like to check 🙏🏾";
  const isVerdict = /^(✅|✋|⚠️)/.test(cleanResponse.trimStart());
  const footer = verdictFooter(
    messageType === 'image' && isVerdict && !setPendingThisTurn,
    env.BOT_WA_LINK
  );
  await sendMessage(phone, tithiFact + cleanResponse + footer, env);

  // -- "Set your list" offer (restrictions path) --------------------------------
  // After the verdict, one button to set their list, for a user with no list yet:
  // always after their FIRST scan, then whenever the answer depends on their list,
  // up to PREFS_OFFER_MAX times in their life (shouldOfferForm has the full rule).
  // Each offer uses a different sentence (offerText), so it does not read as the
  // same nag. If no link can be made, nothing is sent and the offer is not counted
  // (a "tap below" with nothing below is a dead end).
  if (restrictionsOn && shouldOfferForm({
    answered: effectiveRestrictions(user).answered,
    offerMarker,
    isVerdict,
    isAlwaysBanned: responseIsAlwaysBanned,
    askCount,
    isFasting: intent.prompt_blocks.includes('fasting'),
    isGreeting: isLikelyGreeting(text),
  })) {
    const sentAs = await sendPrefsButton(phone, user, env, ctx, {
      bodyText: offerText(normalizeLang(user.language), askCount),
      buttonKey: 'offer_button',
      noLinkText: null,
    });
    if (sentAs !== 'none') {
      await updateUser(phone, { strictness_ask_count: askCount + 1 }, env);
    }
  }

  // -- Food follow-up pending ------------------------------------------------
  // Set when Claude ended with a question OR generated a numbered menu.
  // Numbered menus (e.g. "1 — X\n2 — Y") need the same pending so the user's
  // "2" reply falls through to Claude (which sees the menu in history) instead
  // of hitting the orphaned-bare-number trap.
  const hasNumberedMenu = /^[1-9][\s.—–-]/m.test(cleanResponse);
  if (!setPendingThisTurn && (cleanResponse.trimEnd().endsWith('?') || hasNumberedMenu)) {
    const rec = serializePending({ need: 'food_followup', intent });
    if (rec) await updateUser(phone, { pending_action: rec }, env);
  }
  console.log(`[perf] sent=${Date.now() - t0}ms TOTAL`);

  // -- History (deferred) ----------------------------------------------------
  // Captionless images used to store q='' which buildHistoryMessages silently
  // drops — the scan never entered history and "what did we just discuss?"
  // answered from an older exchange. Store a photo placeholder instead.
  const historyQuestion = text || (messageType === 'image'
    ? `[sent a photo${productName ? ` of ${productName}` : ' of a food label'}]`
    : text);
  ctx.waitUntil(updateUser(phone, buildHistoryUpdate(user, historyQuestion, cleanResponse), env));

  return true;
}
