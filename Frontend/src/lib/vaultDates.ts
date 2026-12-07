const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const MONTH_INDEX: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

export function isLifetimeVaultDate(value?: string | null): boolean {
  if (!value) return false;
  return /^(lifetime|no\s*expiry)$/i.test(value.trim());
}

export function isValidCalendarYMD(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (year < 1900 || year > 2150 || month < 1 || month > 12 || day < 1) {
    return false;
  }
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const daysInMonth = [31, isLeap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return day <= daysInMonth;
}

/**
 * Normalizes YYYY-MM-DD, DD MMM YYYY ("17 May 2030"), or DD/MM/YYYY to canonical YYYY-MM-DD
 * strictly using integer calendar math (zero JS Date UTC offset conversion).
 */
export function parseVaultDateToIso(value?: string | null): string {
  if (!value) return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (isLifetimeVaultDate(trimmed)) return 'Lifetime';

  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (isValidCalendarYMD(year, month, day)) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    return '';
  }

  const dmyTextMatch = /^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})$/.exec(trimmed);
  if (dmyTextMatch) {
    const day = Number(dmyTextMatch[1]);
    const month = MONTH_INDEX[dmyTextMatch[2].slice(0, 3).toLowerCase()];
    const year = Number(dmyTextMatch[3]);
    if (month && isValidCalendarYMD(year, month, day)) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  const slashMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  if (slashMatch) {
    const day = Number(slashMatch[1]);
    const month = Number(slashMatch[2]);
    const year = Number(slashMatch[3]);
    if (isValidCalendarYMD(year, month, day)) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  return '';
}

export function isValidVaultDateInput(value?: string | null): boolean {
  if (!value || !value.trim()) return false;
  if (isLifetimeVaultDate(value)) return true;
  return Boolean(parseVaultDateToIso(value));
}

/**
 * Formats canonical YYYY-MM-DD cleanly ("17 May 2030") using pure lookup tables
 * so negative or positive UTC offsets never cause a +/- 1 day shift.
 */
export function formatVaultDateDisplay(value?: string | null): string {
  if (!value) return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (isLifetimeVaultDate(trimmed)) return 'Lifetime';

  const iso = parseVaultDateToIso(trimmed);
  if (!iso || iso === 'Lifetime') return trimmed;

  const parts = iso.split('-');
  const year = parts[0];
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const monthLabel = SHORT_MONTHS[monthIdx];
  if (!monthLabel || !day) return trimmed;
  return `${day} ${monthLabel} ${year}`;
}
