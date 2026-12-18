/**
 * Pure, client-safe helpers for resolving an appointment's price and service
 * names. Kept free of Prisma/database imports so Client Components can use them
 * without pulling the database driver into the browser bundle.
 */

/**
 * Shape of one entry in the `Appointment.serviceDetails` JSON snapshot.
 * A `type` (not `interface`) so it stays assignable to Prisma's JSON input type.
 */
export type ServiceSnapshot = {
  id?: string
  name: string
  price: number
}

/** Fields read by `calculateAppointmentPrice`. All optional so any appointment shape fits. */
export interface AppointmentPriceInput {
  priceAtBooking?: number | null
  serviceDetails?: unknown
  services?: { price: number }[] | null
  service?: { price: number } | null
}

/** Fields read by `getAppointmentServicesName`. */
export interface AppointmentNamesInput {
  serviceDetails?: unknown
  services?: { name: string }[] | null
  service?: { name: string } | null
}

function getSnapshot(serviceDetails: unknown): ServiceSnapshot[] | null {
  return Array.isArray(serviceDetails) ? (serviceDetails as ServiceSnapshot[]) : null
}

/**
 * Calculates the total price of an appointment handling historical snapshots and multiple services.
 * Priority:
 * 1. priceAtBooking (Snapshotted total)
 * 2. serviceDetails JSON (Historical service names/prices)
 * 3. services array (Current relations)
 * 4. service object (Legacy single service)
 */
export function calculateAppointmentPrice(appointment: AppointmentPriceInput): number {
  if (appointment.priceAtBooking !== null && appointment.priceAtBooking !== undefined) {
    return appointment.priceAtBooking
  }

  const snapshot = getSnapshot(appointment.serviceDetails)
  if (snapshot) {
    return snapshot.reduce((acc, s) => acc + (s.price || 0), 0)
  }

  if (appointment.services && appointment.services.length > 0) {
    return appointment.services.reduce((acc, s) => acc + (s.price || 0), 0)
  }

  return appointment.service?.price || 0
}

/**
 * Formats the services name string handling snapshots and relations.
 */
export function getAppointmentServicesName(appointment: AppointmentNamesInput): string {
  const snapshot = getSnapshot(appointment.serviceDetails)
  if (snapshot) {
    return snapshot.map((s) => s.name).join(", ")
  }

  if (appointment.services && appointment.services.length > 0) {
    return appointment.services.map((s) => s.name).join(", ")
  }

  return appointment.service?.name || "Servicio no especificado"
}
