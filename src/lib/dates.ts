const DAY = 86_400_000;

/**
 * The business day: "today", follow-ups and answer dates all use this time
 * zone, in the browser, on the server and in the database (public.app_today).
 */
export const APP_TIME_ZONE = "Europe/Paris";

const dayFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: APP_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The business day (YYYY-MM-DD) of an instant. */
export function dayOf(instant: Date | string) {
  return dayFormat.format(typeof instant === "string" ? new Date(instant) : instant);
}

/** Today's business day, as YYYY-MM-DD. */
export function todayIso() {
  return dayOf(new Date());
}

/** Parses a YYYY-MM-DD date as a local calendar day. */
export function parseDay(iso: string) {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function today() {
  return parseDay(todayIso());
}

export function toIsoDay(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDays(iso: string, n: number) {
  const d = parseDay(iso);
  d.setDate(d.getDate() + n);
  return toIsoDay(d);
}

export function daysBetween(from: string, to: string) {
  return Math.round((parseDay(to).getTime() - parseDay(from).getTime()) / DAY);
}

export function daysFromToday(iso: string) {
  return Math.round((parseDay(iso).getTime() - today().getTime()) / DAY);
}

export function formatDay(iso: string | null, locale: string, style: "short" | "long" = "short") {
  if (!iso) return null;
  return parseDay(iso).toLocaleDateString(locale === "fr" ? "fr-FR" : "en-GB", {
    day: "numeric",
    month: style === "long" ? "long" : "short",
    year: style === "long" ? "numeric" : undefined,
  });
}
