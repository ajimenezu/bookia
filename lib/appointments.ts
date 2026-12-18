import { AppointmentStatus } from "@prisma/client"
import prisma from "./prisma"
import { toCRDate, fromCRDate } from "./date-utils"


/**
 * Fetches appointments within a date range for a specific shop.
 */
export async function getAppointmentsInRange(
  start: Date,
  end: Date,
  shopId: string,
  staffId?: string,
  excludeStatus?: AppointmentStatus
) {
  return await prisma.appointment.findMany({
    where: {
      shopId,
      ...(staffId ? { staffId } : {}),
      startTime: {
        gte: fromCRDate(start),
        lte: fromCRDate(end),
      },
      ...(excludeStatus ? { status: { not: excludeStatus } } : {}),
    },
    include: {
      services: true,
      service: true,
      staff: true,
      customer: true,
      notes: {
        include: { author: { select: { name: true, email: true } } },
        orderBy: { createdAt: "desc" }
      }
    },
    orderBy: { startTime: "asc" },
  })
}

/**
 * Fetches dashboard data for a specific shop:
 * - Today's appointments (full objects)
 * - Current month's total appointment count (excluding cancelled)
 */
export async function getAppointmentsData(shopId: string) {
  const crNow = toCRDate(new Date())
  
  // Today's boundaries in CR Time
  const todayStart = new Date(crNow)
  todayStart.setHours(0, 0, 0, 0)
  const todayEnd = new Date(crNow)
  todayEnd.setHours(23, 59, 59, 999)
  
  // Month boundaries in CR Time
  const monthStart = new Date(crNow.getFullYear(), crNow.getMonth(), 1, 0, 0, 0, 0)
  const monthEnd = new Date(crNow.getFullYear(), crNow.getMonth() + 1, 0, 23, 59, 59, 999)

  const [todayAppointments, monthCount] = await Promise.all([
    getAppointmentsInRange(todayStart, todayEnd, shopId, undefined, "CANCELLED"),
    prisma.appointment.count({
      where: {
        shopId,
        startTime: {
          gte: fromCRDate(monthStart),
          lte: fromCRDate(monthEnd)
        },
        status: { not: "CANCELLED" }
      }
    })
  ])

  return { todayAppointments, monthCount }
}

/** An appointment as returned by `getAppointmentsInRange` (with services, staff, customer, notes). */
export type AppointmentWithDetails = Awaited<ReturnType<typeof getAppointmentsInRange>>[number]

/** A note on an appointment, including its author's display fields. */
export type AppointmentNoteWithAuthor = AppointmentWithDetails["notes"][number]

/** A persisted note, or an optimistic placeholder shown in the UI while the save is in flight. */
export type LocalNote = Pick<AppointmentNoteWithAuthor, "id" | "content" | "author"> & {
  createdAt: Date | string
  isOptimistic?: boolean
}
