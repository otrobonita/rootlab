/**
 * ISO 8601 duration parsing/formatting and nanosecond timestamp helpers.
 */

const DURATION_RE = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/;

export function parseIsoDurationMs(iso: string): number {
  const m = DURATION_RE.exec(iso.trim());
  if (!m || iso === 'P' || iso === 'PT') {
    throw new Error(`Invalid ISO 8601 duration: "${iso}"`);
  }
  const days = m[1] ? Number(m[1]) : 0;
  const hours = m[2] ? Number(m[2]) : 0;
  const minutes = m[3] ? Number(m[3]) : 0;
  const seconds = m[4] ? Number(m[4]) : 0;
  return ((days * 24 + hours) * 3600 + minutes * 60 + seconds) * 1000;
}

export function tryParseIsoDurationMs(iso: string): number | null {
  try {
    return parseIsoDurationMs(iso);
  } catch {
    return null;
  }
}

export function formatIsoDurationFromSeconds(totalSeconds: number): string {
  const clamped = Math.max(1, Math.round(totalSeconds));
  if (clamped % 86400 === 0 && clamped >= 86400) {
    return `P${clamped / 86400}D`;
  }
  const hours = Math.floor(clamped / 3600);
  const remAfterHours = clamped % 3600;
  const minutes = Math.floor(remAfterHours / 60);
  const seconds = remAfterHours % 60;
  let out = 'PT';
  if (hours > 0) out += `${hours}H`;
  if (minutes > 0) out += `${minutes}M`;
  if (seconds > 0 || (hours === 0 && minutes === 0)) out += `${seconds}S`;
  return out;
}

export function formatMinutesAsIsoDuration(minutes: number): string {
  return formatIsoDurationFromSeconds(Math.max(1, Math.round(minutes * 60)));
}

export function formatDurationHuman(iso: string): string {
  const ms = tryParseIsoDurationMs(iso);
  if (ms === null) return iso;
  const totalSec = Math.round(ms / 1000);
  if (totalSec % 3600 === 0 && totalSec >= 3600) {
    return `${totalSec / 3600}h`;
  }
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const parts: string[] = [];
  if (h > 0) parts.push(`${h}h`);
  if (m > 0) parts.push(`${m}m`);
  if (s > 0 || parts.length === 0) parts.push(`${s}s`);
  return parts.join(' ');
}

export function parseIsoTimestampToUnixNano(iso: string): bigint {
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?Z$/.exec(iso.trim());
  if (!m) {
    throw new Error(`Invalid UTC ISO 8601 timestamp: "${iso}"`);
  }
  const secMs = Date.parse(`${m[1]}Z`);
  if (Number.isNaN(secMs)) {
    throw new Error(`Unparseable UTC ISO 8601 timestamp: "${iso}"`);
  }
  const fracPadded = (m[2] ?? '').padEnd(9, '0');
  const subSecNano = BigInt(fracPadded);
  return (BigInt(secMs) / 1000n) * 1_000_000_000n + subSecNano;
}

export function unixNanoToIso(nano: bigint): string {
  const ms = Number(nano / 1_000_000n);
  const remMicroNano = nano % 1_000_000_000n;
  const baseDate = new Date(Math.floor(ms / 1000) * 1000);
  const prefix = baseDate.toISOString().slice(0, 19);
  if (remMicroNano === 0n) {
    return `${prefix}Z`;
  }
  const frac = remMicroNano.toString().padStart(9, '0').replace(/0+$/, '');
  return `${prefix}.${frac}Z`;
}
