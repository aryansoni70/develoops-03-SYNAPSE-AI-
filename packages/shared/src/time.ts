import type { LocalTime } from "./types.ts";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const HOUR_MS = 3_600_000;
const LOCAL_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** Local times are wall-clock strings; treat them as UTC for arithmetic only. */
export function toMs(local: LocalTime): number {
  return Date.parse(local.length === 10 ? `${local}T00:00Z` : `${local}:00Z`);
}

export function fromMs(ms: number): LocalTime {
  return new Date(ms).toISOString().slice(0, 16);
}

export function isLocalTime(value: unknown): value is LocalTime {
  return typeof value === "string" && LOCAL_TIME.test(value) && !Number.isNaN(toMs(value));
}

export function addHours(local: LocalTime, hours: number): LocalTime {
  return fromMs(toMs(local) + hours * HOUR_MS);
}

export function hoursBetween(from: LocalTime, to: LocalTime): number {
  return (toMs(to) - toMs(from)) / HOUR_MS;
}

/** `2027-03-26T12:00` → `26 Mar, 12:00`. */
export function timeLabel(local: LocalTime): string {
  const [date = "", time = ""] = local.split("T");
  const [, month = "1", day = "1"] = date.split("-");
  return `${Number(day)} ${MONTHS[Number(month) - 1]}${time ? ", " + time : ""}`;
}

/** `2027-03-25` → `25 Mar`. */
export function dateLabel(local: string): string {
  return timeLabel(local.slice(0, 10));
}

export function horizonEnd(start: string, days: number): LocalTime {
  return addHours(`${start}T00:00`, days * 24);
}

export function rupees(amount: number): string {
  return "₹" + Math.round(amount).toLocaleString("en-IN");
}
