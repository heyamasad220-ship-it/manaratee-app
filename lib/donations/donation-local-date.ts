import { DEFAULT_EVENT_TIMEZONE } from "@/lib/events/event-datetime"

/**
 * Donations are filed by the calendar date where the organization is, which decides the
 * tax year. Organizations do not have a time zone setting yet, so all use this one.
 */
export const DONATION_TIME_ZONE = DEFAULT_EVENT_TIMEZONE

function localParts(instant: Date): Record<string, string> {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: DONATION_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant)
  return Object.fromEntries(parts.map((part) => [part.type, part.value]))
}

/**
 * payment_date for an online gift: the local calendar date at noon, the same way gifts
 * entered by staff are saved. Without this, a gift made on the evening of December 31
 * is saved as January 1 (UTC) and lands in the next tax year. The time of day is kept
 * only as a few extra seconds, so gifts from one day still sort in the order they came.
 */
export function onlineGiftPaymentDate(instant: Date): string {
  const at = localParts(instant)
  const secondOfDay = Number(at.hour) * 3600 + Number(at.minute) * 60 + Number(at.second)
  const noon = Date.UTC(Number(at.year), Number(at.month) - 1, Number(at.day), 12)
  return new Date(noon + secondOfDay).toISOString()
}

/** Today's date for receipts and statements, as MM/DD/YYYY. */
export function donationToday(now = new Date()): string {
  const at = localParts(now)
  return `${at.month}/${at.day}/${at.year}`
}

export function donationYear(now = new Date()): number {
  return Number(localParts(now).year)
}

function calendarDate(value: string | null | undefined): [string, string, string] | null {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})/)
  return match ? [match[1], match[2], match[3]] : null
}

/** A saved payment_date as MM/DD/YYYY, never shifted by the server's or browser's clock. */
export function formatPaymentDate(value: string | null | undefined): string | null {
  const date = calendarDate(value)
  return date ? `${date[1]}/${date[2]}/${date[0]}` : null
}

export function paymentDateYear(value: string | null | undefined): number | null {
  const date = calendarDate(value)
  return date ? Number(date[0]) : null
}
