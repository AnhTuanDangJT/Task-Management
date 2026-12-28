/** Format a Date as YYYY-MM-DD in local time. */
export function toDateString(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Parse YYYY-MM-DD into a local Date (midnight). */
export function parseDateString(value: string): Date {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function getTodayString(): string {
  return toDateString(new Date());
}

export function isValidDateString(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(parseDateString(value).getTime());
}

export function formatDisplayDate(value: string): string {
  const date = parseDateString(value);
  return date.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const MONTH_LABELS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

export function getWeekdayLabels(): string[] {
  return WEEKDAY_LABELS;
}

export function getMonthShortLabels(): string[] {
  return MONTH_LABELS;
}

export function hasMarkedInMonth(
  markedDates: Set<string> | undefined,
  year: number,
  month: number
): boolean {
  if (!markedDates?.size) return false;
  const prefix = `${year}-${String(month + 1).padStart(2, '0')}-`;
  for (const date of markedDates) {
    if (date.startsWith(prefix)) return true;
  }
  return false;
}

export function hasMarkedInYear(
  markedDates: Set<string> | undefined,
  year: number
): boolean {
  if (!markedDates?.size) return false;
  const prefix = `${year}-`;
  for (const date of markedDates) {
    if (date.startsWith(prefix)) return true;
  }
  return false;
}

/** Build a grid of years from a start year forward (no past years). */
export function buildForwardYearRange(startYear: number, count = 12): number[] {
  return Array.from({ length: count }, (_, i) => startYear + i);
}

export function getYearRangeStartForYear(viewYear: number, currentYear: number): number {
  const offset = Math.max(0, viewYear - currentYear);
  return currentYear + Math.floor(offset / 12) * 12;
}

export function clampDayInMonth(year: number, month: number, day: number): number {
  const maxDay = new Date(year, month + 1, 0).getDate();
  return Math.min(Math.max(1, day), maxDay);
}

/** Build a 6-row calendar grid for the given month. Null = empty cell. */
export function buildMonthGrid(year: number, month: number): (Date | null)[][] {
  const firstDay = new Date(year, month, 1);
  const startOffset = firstDay.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const cells: (Date | null)[] = [];
  for (let i = 0; i < startOffset; i++) cells.push(null);
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push(new Date(year, month, day));
  }
  while (cells.length % 7 !== 0) cells.push(null);

  const weeks: (Date | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) {
    weeks.push(cells.slice(i, i + 7));
  }
  return weeks;
}

export function getMonthLabel(year: number, month: number): string {
  return new Date(year, month, 1).toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  });
}
