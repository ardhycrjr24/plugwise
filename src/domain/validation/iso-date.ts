/**
 * ISO 8601 date-time check with a required zone designator (requirements 22.3, 23.10; design §7.8).
 * Accepted form: `YYYY-MM-DDTHH:mm:ss`, optional `.fraction` of one or more digits, then `Z` or
 * `±hh:mm`. The pattern limits month, hour, minute, second and offset ranges (hour 24 and second
 * 60 are rejected); the day of the month is checked by hand because it depends on month and
 * leap year, so the result does not rely on `Date.parse`.
 */

const ISO_DATE_TIME =
  /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

const FEBRUARY = 2;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** `month` is 1..12. */
function daysInMonth(year: number, month: number): number {
  if (month === FEBRUARY && isLeapYear(year)) {
    return 29;
  }
  return DAYS_IN_MONTH[month - 1] as number;
}

/** True when `value` is a string holding a real calendar date-time with a zone designator. */
export function isIsoDateTimeWithZone(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }
  const match = ISO_DATE_TIME.exec(value);
  if (match === null) {
    return false;
  }
  return Number(match[3]) <= daysInMonth(Number(match[1]), Number(match[2]));
}
