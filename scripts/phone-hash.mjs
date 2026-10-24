// Prints the hash the app uses for a phone number, so you can fill in
// PREFS_TESTERS (wrangler.toml) with the people who should see the new
// preferences form first.
//
//   node scripts/phone-hash.mjs 15125550123 919812345678
//
// Digits only, with the country code and no "+": exactly how WhatsApp reports
// a sender. The hash is the same one used in logs and the events table
// (src/utils.js hashPhone), so these values also identify the person there.
import { hashPhone } from '../src/utils.js';

const numbers = process.argv.slice(2).map((n) => n.replace(/\D/g, '')).filter(Boolean);
if (!numbers.length) {
  console.error('usage: node scripts/phone-hash.mjs <phone> [<phone> …]   (digits, country code, no +)');
  process.exit(1);
}
const hashes = [];
for (const n of numbers) {
  const h = await hashPhone(n);
  hashes.push(h);
  console.log(`${n} -> ${h}`);
}
console.log(`\nPREFS_TESTERS = "${hashes.join(',')}"`);
