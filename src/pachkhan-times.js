// ============================================
// pachkhan-times.js — deterministic Navkarsi clock time
// ============================================
// Navkarsi ends 48 minutes after sunrise. Computed in code — never via
// Claude — so the answer is provably correct, same philosophy as
// strictness.js's threshold table.
// ============================================

const NAVKARSI_OFFSET_MIN = 48;

function fmtTime(date, timezone) {
  return date.toLocaleTimeString('en-US', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

/**
 * Compute the Navkarsi end time for a resolved sun lookup.
 * `sunInfo` must be the object returned by getSunForPlace (carries the
 * raw sunriseISO timestamp and timezoneId). Returns a formatted time string.
 */
export function computeNavkarsiTime(sunInfo) {
  const sunrise = new Date(sunInfo.sunriseISO);
  return fmtTime(new Date(sunrise.getTime() + NAVKARSI_OFFSET_MIN * 60000), sunInfo.timezoneId);
}

/** Block appended to sunrise replies only. */
export function formatPachkhanBlock(navkarsiTime) {
  return `\n\n*Navkarsi ends:* ${navkarsiTime}`;
}

/** Short direct answer for a standalone "what time is my Navkarsi?" ask. */
export function formatPachkhanAnswer(navkarsiTime, cityName, whenLabel) {
  return `Navkarsi ends at *${navkarsiTime}*${whenLabel} in ${cityName} 🙏🏾`;
}
