/**
 * Shared display formatters so prices, durations and dates look the same
 * everywhere in the app (Costa Rica locale).
 */

const crcFormatter = new Intl.NumberFormat("es-CR", { style: "currency", currency: "CRC" })

/** ₡3 000,00 */
export function formatPrice(price: number): string {
  return crcFormatter.format(price).replace("CRC", "₡")
}

/** 45 min · 3h · 2h 30min */
export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m > 0 ? `${h}h ${m}min` : `${h}h`
}

/**
 * 22/12/2026. Dates in the DB are stored as Costa Rica wall-clock time in UTC
 * ("fake UTC"), so format in UTC to get the intended calendar day.
 */
export function formatDateCR(date: Date | string): string {
  return new Date(date).toLocaleDateString("es-CR", { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric" })
}
