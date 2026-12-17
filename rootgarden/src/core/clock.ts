/**
 * The clock of the trace list and of the time filter (RG-012): time from the start of the first flow, the same zero as
 * `start_ms` of schema/tabular.md section 2. A run of shared state from before the first flow has a time below 0.
 */

const UNITS = /^([-−]?)\s*(?:(\d+)h)?\s*(?:(\d+)m)?\s*(?:(\d+(?:\.\d+)?)s)?\s*(?:(\d+)ms)?$/;

/** Milliseconds of a time such as `5h20m`, `90s` or `-250ms`, or null when it is none. A number alone names no unit. */
export function parseClock(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === '0') return 0;
  const m = UNITS.exec(trimmed);
  if (!m || m.slice(2).every((part) => part === undefined)) return null;
  const [h, min, s, ms] = m.slice(2).map((part) => Number(part ?? 0)) as [number, number, number, number];
  const total = Math.round(h * 3_600_000 + min * 60_000 + s * 1000 + ms);
  return m[1] && total !== 0 ? -total : total;
}

/** A time to find a place by: to the second from a second on, and to the millisecond below that. */
export function formatCoarse(ms: number): string {
  return formatClock(Math.abs(ms) < 1000 ? Math.round(ms) : Math.trunc(ms / 1000) * 1000);
}

/** A time in whole milliseconds as `parseClock` reads it back. */
export function formatClock(ms: number): string {
  const whole = Math.abs(ms);
  const h = Math.floor(whole / 3_600_000);
  const min = Math.floor(whole / 60_000) % 60;
  const s = (whole % 60_000) / 1000;
  return `${ms < 0 ? '−' : ''}${h > 0 ? `${h}h ` : ''}${h > 0 || min > 0 ? `${min}m ` : ''}${s}s`;
}
