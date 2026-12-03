/**
 * Format exact ISO calendar dates for user-facing display across HAD IT GONE.
 * Dates with lower precision (year, decade, era, descriptive labels) are
 * preserved exactly; the formatter never invents missing day/month values.
 */
/** @param {string | null | undefined} value @returns {string} */
export function formatDisplayDate(value) {
  if (typeof value !== 'string') return '';

  const label = value.trim();
  const monthOnly = label.match(/^(\d{4})-(\d{2})$/);
  if (monthOnly) {
    const [, year, month] = monthOnly;
    const m = Number(month);
    return m >= 1 && m <= 12 ? `${month}.${year}` : label;
  }

  const match = label.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T)/);
  if (!match) return label;

  const [, year, month, day] = match;
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  const date = new Date(Date.UTC(y, m - 1, d));

  if (
    !Number.isFinite(date.getTime()) ||
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== d
  ) {
    return label;
  }

  return `${day}.${month}.${year}`;
}
