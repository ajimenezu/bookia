/**
 * Phone helpers shared by the client and the server.
 *
 * Shops are in Costa Rica, so a bare 8-digit number is treated as a local
 * number (+506). Anything else must be entered in international format with a
 * leading "+" (or as 506 + 8 digits).
 */

export const DEFAULT_COUNTRY_CODE = "506"

const CR_LOCAL_DIGITS = 8

/** Characters people commonly type inside a phone number. */
const SEPARATORS = /[\s\-().]/g

/**
 * Normalize a phone number to E.164 (`+50688888888`).
 * Returns null when the input isn't a valid number.
 */
export function normalizePhone(
  raw: string | null | undefined,
  defaultCountryCode: string = DEFAULT_COUNTRY_CODE,
): string | null {
  if (!raw) return null
  const compact = raw.trim().replace(SEPARATORS, "")
  if (!compact) return null

  const hasPlus = compact.startsWith("+")
  const digits = hasPlus ? compact.slice(1) : compact
  if (!/^\d+$/.test(digits)) return null

  if (hasPlus) {
    // Costa Rica numbers must have exactly 8 digits after the country code.
    if (digits.startsWith("506")) {
      return digits.length === 3 + CR_LOCAL_DIGITS ? `+${digits}` : null
    }
    // E.164: up to 15 digits, country codes never start with 0.
    return digits.length >= 8 && digits.length <= 15 && digits[0] !== "0" ? `+${digits}` : null
  }

  if (digits.length === CR_LOCAL_DIGITS) return `+${defaultCountryCode}${digits}`
  if (digits.startsWith("506") && digits.length === 3 + CR_LOCAL_DIGITS) return `+${digits}`
  if (digits.startsWith("00")) return normalizePhone(`+${digits.slice(2)}`, defaultCountryCode)

  return null
}

export function isValidPhone(raw: string | null | undefined): boolean {
  return normalizePhone(raw) !== null
}

/**
 * Formats that the same number may already be stored in (legacy rows weren't
 * normalized), for exact-match lookups.
 */
export function phoneLookupVariants(raw: string): string[] {
  const variants = new Set<string>([raw.trim()])
  const e164 = normalizePhone(raw)
  if (e164) {
    variants.add(e164)
    if (e164.startsWith("+506")) {
      const local = e164.slice(4)
      variants.add(local)
      variants.add(`${local.slice(0, 4)}-${local.slice(4)}`)
      variants.add(`${local.slice(0, 4)} ${local.slice(4)}`)
      variants.add(`+506 ${local.slice(0, 4)} ${local.slice(4)}`)
      variants.add(`506${local}`)
    }
  }
  return [...variants].filter(Boolean)
}

/** Display format: `+506 8663 8572`. Falls back to the raw value when it can't be parsed. */
export function formatPhone(raw: string | null | undefined): string {
  if (!raw) return ""
  const e164 = normalizePhone(raw)
  if (!e164) return raw
  if (e164.startsWith("+506")) {
    const local = e164.slice(4)
    return `+506 ${local.slice(0, 4)} ${local.slice(4)}`
  }
  return e164
}

/**
 * wa.me link for a phone number. wa.me needs the full international number
 * with digits only, so local numbers get the country code prepended.
 * Returns null when the number can't be parsed.
 */
export function getWhatsAppUrl(raw: string | null | undefined, text?: string): string | null {
  const e164 = normalizePhone(raw)
  if (!e164) return null
  const url = `https://wa.me/${e164.slice(1)}`
  return text ? `${url}?text=${encodeURIComponent(text)}` : url
}
