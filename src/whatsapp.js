// ============================================
// whatsapp.js — Meta WhatsApp API functions
// ============================================

import { hashPhone } from './utils.js';
import { LOCATION_SHARE_INVITE } from './prompts.js';

const WA_BASE = `https://graph.facebook.com/v22.0`;

export async function sendMessage(to, text, env) {
  if (!text || !text.trim()) {
    console.log(`[whatsapp] refused_empty_send to=${await hashPhone(to)}`);
    return;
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
}

// Send up to 3 tappable reply buttons. buttons: [{ id, title }] — id must be
// the exact token the typed flow accepts (a tap becomes that text upstream);
// title is capped at 20 chars (WhatsApp hard limit). On ANY send failure this
// falls back to the equivalent numbered-text message, so a stored pending is
// never left waiting on a question the user can't see.
export async function sendButtons(to, bodyText, buttons, env, headerImageUrl = null) {
  const capped = buttons.slice(0, 3);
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
        type: 'interactive',
        interactive: {
          type: 'button',
          ...(headerImageUrl ? { header: { type: 'image', image: { link: headerImageUrl } } } : {}),
          body: { text: bodyText },
          action: {
            buttons: capped.map(b => ({
              type: 'reply',
              reply: { id: b.id, title: b.title.slice(0, 20) },
            })),
          },
        },
      })
    }
  );
  if (!res.ok) {
    const errBody = await res.text();
    console.log(`[whatsapp] sendButtons_error status=${res.status} to=${await hashPhone(to)} body=${errBody.slice(0, 200)} — falling back to text`);
    const textVersion = `${bodyText}\n\n${capped.map(b => `${b.id} — ${b.title}`).join('\n')}`;
    await sendMessage(to, textVersion, env);
  }
}

// Send a tappable list (max 10 rows). rows: [{ id, title, description? }] —
// id must be the exact token the typed flow accepts (a tap becomes that text
// upstream). Title caps at 24 chars, description at 72 (API hard limits).
// Falls back to fallbackText (the classic numbered menu) on any send failure,
// so a stored pending is never left waiting on a menu the user can't see.
export async function sendList(to, bodyText, buttonLabel, rows, env, fallbackText = null) {
  const capped = rows.slice(0, 10);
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
        type: 'interactive',
        interactive: {
          type: 'list',
          body: { text: bodyText },
          action: {
            button: buttonLabel.slice(0, 20),
            sections: [{
              rows: capped.map(r => ({
                id: r.id,
                title: r.title.slice(0, 24),
                ...(r.description ? { description: r.description.slice(0, 72) } : {}),
              })),
            }],
          },
        },
      })
    }
  );
  if (!res.ok) {
    const errBody = await res.text();
    console.log(`[whatsapp] sendList_error status=${res.status} to=${await hashPhone(to)} body=${errBody.slice(0, 200)} — falling back to text`);
    const textVersion = fallbackText
      || `${bodyText}\n\n${capped.map(r => `${r.id} — ${r.title}${r.description ? ', ' + r.description : ''}`).join('\n')}`;
    await sendMessage(to, textVersion, env);
  }
}

// Native "share location" request — renders a Send Location button that opens
// WhatsApp's location UI directly. The share arrives as a normal 'location'
// message (already fully handled by the pin path). On failure, falls back to
// plain text with the manual share instructions, so the ask never dies.
export async function sendLocationRequest(to, bodyText, env) {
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
        type: 'interactive',
        interactive: {
          type: 'location_request_message',
          body: { text: bodyText },
          action: { name: 'send_location' },
        },
      })
    }
  );
  if (!res.ok) {
    const errBody = await res.text();
    console.log(`[whatsapp] sendLocationRequest_error status=${res.status} to=${await hashPhone(to)} body=${errBody.slice(0, 200)} — falling back to text`);
    await sendMessage(to, bodyText + LOCATION_SHARE_INVITE, env);
  }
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
