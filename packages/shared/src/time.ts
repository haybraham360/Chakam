/** Lagos is one hour ahead of UTC all year, so no time zone library is needed. */
const LAGOS = 60 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const inLagos = (time: string | number) => new Date(new Date(time).getTime() + LAGOS).toISOString();

/** The date in Lagos, as 2026-12-28. The phone's own time zone does not matter. */
export const lagosDay = (time: string | number) => inLagos(time).slice(0, 10);

/** 2:14 PM */
export function formatTime(time: string | number): string {
  const [hour, minute] = inLagos(time).slice(11, 16).split(':');
  const hours = Number(hour);
  return `${hours % 12 || 12}:${minute} ${hours < 12 ? 'AM' : 'PM'}`;
}

/** 28 Dec 2026 */
export function formatDate(day: string): string {
  const [year, month, date] = day.split('-');
  return `${Number(date)} ${months[Number(month) - 1]} ${year}`;
}

/** Today, Yesterday, or 28 Dec 2026 */
export function formatDay(day: string, now: number = Date.now()): string {
  if (day === lagosDay(now)) return 'Today';
  if (day === lagosDay(now - DAY)) return 'Yesterday';
  return formatDate(day);
}

/** Mon 28 Dec */
export function formatWeekday(day: string): string {
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(day).getUTCDay()];
  const [, month, date] = day.split('-');
  return `${weekday} ${Number(date)} ${months[Number(month) - 1]}`;
}

/** The day this many days later, or earlier if it is negative. */
export const addDays = (day: string, days: number) =>
  new Date(Date.parse(day) + days * DAY).toISOString().slice(0, 10);

/** When the customer sent it. Adds the day when it landed on a later one, so nobody is misled. */
export function formatPaid({ paidAt, landedAt }: { paidAt: string; landedAt: string }): string {
  const day = lagosDay(paidAt);
  if (day === lagosDay(landedAt)) return formatTime(landedAt);
  return `${formatDate(day)}, ${formatTime(paidAt)}`;
}
