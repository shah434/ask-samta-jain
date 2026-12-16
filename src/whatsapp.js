// ============================================
// whatsapp.js — Meta WhatsApp API functions
// ============================================

import { hashPhone } from './utils.js';

const WA_BASE = `https://graph.facebook.com/v22.0`;

export async function sendMessage(to, text, env) {
  if (!text || !text.trim()) {
    console.log(`[whatsapp] refused_empty_send to=${await hashPhone(to)}`);
    return false;
  }
  const res = await fetch(
    `${WA_BASE}/${env.PHONE_NUMBER_ID}/messages`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.WHATSAPP_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to,
        type: 'text',
        text: { body: text }
      })
    }
  );
  if (!res.ok) {
    const errBody = await res.text();
    console.log(`[whatsapp] sendMessage_error status=${res.status} to=${await hashPhone(to)} body=${errBody.slice(0, 200)}`);
  }
  // true when WhatsApp accepted the message. Existing callers ignore the value;
  // the preferences form uses it to decide which receipt the saved page shows.
  return res.ok;
}

// A message with ONE tappable URL button (interactive cta_url). Copied from the
// sibling app (../ask-samta-ingredients/src/whatsapp.js). WhatsApp caps the
// button label at 20 characters. Returns true if WhatsApp accepted it; on any
// failure it calls `fallback()` (the caller sends the link as plain text) and
// returns false, so the user is never left without a way to open the link.
export async function sendCtaUrl(to, bodyText, displayText, url, env, fallback) {
  let res;
  try {
    res = await fetch(
      `${WA_BASE}/${env.PHONE_NUMBER_ID}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.WHATSAPP_TOKEN}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to,
          type: 'interactive',
          interactive: {
            type: 'cta_url',
            body: { text: bodyText },
            action: {
              name: 'cta_url',
              parameters: { display_text: displayText.slice(0, 20), url },
            },
          },
        })
      }
    );
  } catch (err) {
    console.log(`[whatsapp] sendCtaUrl_error to=${await hashPhone(to)} err=${err.message} — falling back`);
    if (fallback) await fallback();
    return false;
  }
  if (!res.ok) {
    const errBody = await res.text();
    console.log(`[whatsapp] sendCtaUrl_error status=${res.status} to=${await hashPhone(to)} body=${errBody.slice(0, 200)} — falling back`);
    if (fallback) await fallback();
    return false;
  }
  return true;
}

// A message with up to three quick-reply buttons: buttons = [{ id, title }]. A tap comes
// back to the webhook as an `interactive` message carrying the id. Titles are capped at
// 20 characters by WhatsApp. Same contract as sendCtaUrl: true if accepted, else
// fallback() runs and the answer is false.
export async function sendReplyButtons(to, bodyText, buttons, env, fallback) {
  let status = 'network';
  try {
    const res = await fetch(`${WA_BASE}/${env.PHONE_NUMBER_ID}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to,
        type: 'interactive',
        interactive: {
          type: 'button',
          body: { text: bodyText },
          action: {
            buttons: buttons.slice(0, 3).map(({ id, title }) => ({ type: 'reply', reply: { id, title: title.slice(0, 20) } })),
          },
        },
      }),
    });
    if (res.ok) return true;
    status = res.status;
  } catch { /* falls through to the fallback */ }
  // No response body or button id here: an id names an ingredient on the user's list.
  console.log(`[whatsapp] sendReplyButtons_error status=${status} to=${await hashPhone(to)} — falling back`);
  if (fallback) await fallback();
  return false;
}

export async function sendReaction(to, messageId, env) {
  const res = await fetch(
    `${WA_BASE}/${env.PHONE_NUMBER_ID}/messages`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.WHATSAPP_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to,
        type: 'reaction',
        reaction: {
          message_id: messageId,
          emoji: '🙏🏾'
        }
      })
    }
  );
  if (!res.ok) {
    console.log(`[whatsapp] sendReaction_error status=${res.status} to=${await hashPhone(to)}`);
  }
}

export async function sendImage(to, imageUrl, caption, env) {
  const res = await fetch(
    `${WA_BASE}/${env.PHONE_NUMBER_ID}/messages`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.WHATSAPP_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to,
        type: 'image',
        image: {
          link: imageUrl,
          caption
        }
      })
    }
  );
  if (!res.ok) {
    const errBody = await res.text();
    console.log(`[whatsapp] sendImage_error status=${res.status} to=${await hashPhone(to)} body=${errBody.slice(0, 200)}`);
  }
}

export async function getImageAsBase64(imageId, mimeType, env) {
  const mediaRes = await fetch(
    `${WA_BASE}/${imageId}`,
    { headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}` } }
  );
  if (!mediaRes.ok) {
    throw new Error(`WhatsApp media metadata fetch failed: ${mediaRes.status}`);
  }
  const mediaData = await mediaRes.json();

  const imgRes = await fetch(mediaData.url, {
    headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}` }
  });

  const imgBuffer = await imgRes.arrayBuffer();
  const bytes = new Uint8Array(imgBuffer);
  let binary = '';
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return {
    base64: btoa(binary),
    mimeType: mimeType || 'image/jpeg'
  };
}
