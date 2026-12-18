import { z } from "zod"
import { isValidPhone } from "@/lib/phone"

/**
 * Validation for the customer contact fields of a booking ("Tus datos").
 * Shared by the booking form (inline errors + button state) and createBooking,
 * so both apply exactly the same rules.
 */

export const BOOKING_CONTACT_MESSAGES = {
  nameRequired: "El nombre es requerido",
  nameTooShort: "Ingresa tu nombre completo",
  phoneRequired: "El teléfono es requerido",
  phoneInvalid: "Ingresa un número de teléfono válido",
  emailInvalid: "Ingresa un correo electrónico válido",
} as const

const emailSchema = z.email()

export interface BookingContactInput {
  name: string
  phone: string
  email: string
  /** Phone is optional only for admin bookings of an existing client. */
  requirePhone: boolean
}

export interface BookingContactErrors {
  name?: string
  phone?: string
  email?: string
}

export function validateBookingContact({ name, phone, email, requirePhone }: BookingContactInput): BookingContactErrors {
  const errors: BookingContactErrors = {}

  const trimmedName = name.trim()
  if (!trimmedName) errors.name = BOOKING_CONTACT_MESSAGES.nameRequired
  else if (trimmedName.length < 2) errors.name = BOOKING_CONTACT_MESSAGES.nameTooShort

  const trimmedPhone = phone.trim()
  if (!trimmedPhone) {
    if (requirePhone) errors.phone = BOOKING_CONTACT_MESSAGES.phoneRequired
  } else if (!isValidPhone(trimmedPhone)) {
    errors.phone = BOOKING_CONTACT_MESSAGES.phoneInvalid
  }

  const trimmedEmail = email.trim()
  if (trimmedEmail && !emailSchema.safeParse(trimmedEmail).success) {
    errors.email = BOOKING_CONTACT_MESSAGES.emailInvalid
  }

  return errors
}

export function hasBookingContactErrors(errors: BookingContactErrors): boolean {
  return Boolean(errors.name || errors.phone || errors.email)
}
