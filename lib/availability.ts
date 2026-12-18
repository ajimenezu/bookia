import prisma from "@/lib/prisma"
import { z } from "zod"
import { combineDateAndTime, toCRDate } from "@/lib/date-utils"
import type { StaffBreak, StaffSchedule, StaffTimeOff } from "@prisma/client"

export async function checkStaffConflict(
  shopId: string,
  staffId: string,
  startTime: Date,
  endTime: Date,
  excludeAppointmentId?: string
): Promise<boolean> {
  const validated = z.object({
    shopId: z.string().min(1),
    staffId: z.string().min(1),
  }).safeParse({ shopId, staffId })

  if (!validated.success) return true // Treat as conflict if invalid

  const conflict = await prisma.appointment.findFirst({
    where: {
      shopId,
      staffId,
      status: { not: "CANCELLED" },
      startTime: { lt: endTime },
      endTime: { gt: startTime },
      ...(excludeAppointmentId ? { id: { not: excludeAppointmentId } } : {})
    }
  })
  return !!conflict;
}

/**
 * Generate time slots between open and close times with a given interval.
 */
function generateSlots(openTime: string, closeTime: string, slotDuration: number): string[] {
  const slots: string[] = []
  const [openH, openM] = openTime.split(":").map(Number)
  const [closeH, closeM] = closeTime.split(":").map(Number)

  let currentMinutes = openH * 60 + openM
  const endMinutes = closeH * 60 + closeM

  while (currentMinutes + slotDuration <= endMinutes) {
    const h = Math.floor(currentMinutes / 60)
    const m = currentMinutes % 60
    slots.push(`${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}`)
    currentMinutes += slotDuration
  }

  return slots
}

/** Day of week (0 = Sunday) of a `YYYY-MM-DD` string, independent of the server time zone. */
function dayOfWeekOf(dateStr: string): number {
  const [year, month, day] = dateStr.split("-").map(Number)
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay()
}

type EffectiveShopSchedule = {
  openTime: string
  closeTime: string
  slotDuration: number
  isOpen: boolean
}

type StaffDay = {
  userId: string
  name: string
  /** Only an APPROVED schedule counts; `null` means "use the shop's hours". */
  schedule: (StaffSchedule & { breaks: StaffBreak[] }) | null
  timeOff: StaffTimeOff[]
  appointments: { startTime: Date; endTime: Date }[]
}

type DayContext = {
  dateStr: string
  dayStart: Date
  dayEnd: Date
  shopSchedule: EffectiveShopSchedule
  staff: StaffDay[]
}

/**
 * Load everything needed to decide staff availability on one day, in a fixed number of queries.
 * `staffId` limits the result to one member; otherwise every OWNER/STAFF of the shop is loaded.
 */
async function loadDayContext(
  shopId: string,
  dateStr: string,
  options: { staffId?: string; excludeAppointmentId?: string } = {}
): Promise<DayContext> {
  const { staffId, excludeAppointmentId } = options
  const dayOfWeek = dayOfWeekOf(dateStr)
  const dayStart = combineDateAndTime(dateStr, "00:00")
  const dayEnd = combineDateAndTime(dateStr, "23:59:59")

  // Independent flat queries, all in parallel. Nested includes would make Prisma run
  // one round trip per relation level (member → user → schedule → breaks, then
  // appointments), ~5 sequential trips per lookup.
  const staffFilter = staffId ? { staffId } : {}
  const [schedule, members, staffSchedules, timeOff, appointments] = await Promise.all([
    prisma.shopSchedule.findUnique({
      where: { shopId_dayOfWeek: { shopId, dayOfWeek } }
    }),
    prisma.shopMember.findMany({
      where: {
        shopId,
        role: { in: ["STAFF", "OWNER"] },
        ...(staffId ? { userId: staffId } : {})
      },
      select: { userId: true, user: { select: { name: true } } }
    }),
    prisma.staffSchedule.findMany({
      where: { shopId, dayOfWeek, status: "APPROVED", ...staffFilter },
      include: { breaks: true }
    }),
    prisma.staffTimeOff.findMany({
      where: {
        shopId,
        status: "APPROVED",
        startDate: { lte: dayEnd },
        endDate: { gte: dayStart },
        ...staffFilter
      }
    }),
    prisma.appointment.findMany({
      where: {
        shopId,
        ...(staffId ? { staffId } : { staffId: { not: null } }),
        startTime: { lt: dayEnd },
        endTime: { gt: dayStart },
        status: { not: "CANCELLED" },
        ...(excludeAppointmentId ? { id: { not: excludeAppointmentId } } : {})
      },
      select: { staffId: true, startTime: true, endTime: true }
    }),
  ])

  return {
    dateStr,
    dayStart,
    dayEnd,
    // FALLBACK: If no shop schedule exists, use standard business hours (08:00 - 20:00)
    shopSchedule: schedule ?? { openTime: "08:00", closeTime: "20:00", slotDuration: 30, isOpen: true },
    staff: members.map(m => ({
      userId: m.userId,
      name: m.user.name || "Sin nombre",
      schedule: staffSchedules.find(sc => sc.staffId === m.userId) ?? null,
      timeOff: timeOff.filter(to => to.staffId === m.userId),
      appointments: appointments.filter(a => a.staffId === m.userId),
    }))
  }
}

/**
 * Whether one staff member can take an appointment from `start` to `end` on the context's day:
 * not on approved time off, within their approved hours (or the shop's hours when they have no
 * approved schedule), outside their breaks, and with no overlapping appointment.
 */
function isStaffFree(ctx: DayContext, staff: StaffDay, start: Date, end: Date): boolean {
  const { dateStr, dayStart, dayEnd, shopSchedule } = ctx

  // 1. Approved time off / vacation
  const hasTimeOff = staff.timeOff.some((to) => {
    const isStartDay = to.startDate.toISOString().startsWith(dateStr)
    const isEndDay = to.endDate.toISOString().startsWith(dateStr)
    // Partial-day time off only applies on its first/last day; days in between are fully blocked.
    const toStart = (isStartDay && to.startTime) ? combineDateAndTime(dateStr, to.startTime) : dayStart
    const toEnd = (isEndDay && to.endTime) ? combineDateAndTime(dateStr, to.endTime) : dayEnd
    return start < toEnd && end > toStart
  })
  if (hasTimeOff) return false

  // 2. Working hours: approved staff schedule, falling back to the shop's hours
  const { schedule } = staff
  if (schedule && !schedule.isOpen) return false
  const open = combineDateAndTime(dateStr, schedule?.openTime || shopSchedule.openTime)
  const close = combineDateAndTime(dateStr, schedule?.closeTime || shopSchedule.closeTime)
  if (start < open || end > close) return false

  // 3. Breaks
  const inBreak = schedule?.breaks.some((b) => {
    const bStart = combineDateAndTime(dateStr, b.startTime)
    const bEnd = combineDateAndTime(dateStr, b.endTime)
    return start < bEnd && end > bStart
  })
  if (inBreak) return false

  // 4. Existing appointments
  return !staff.appointments.some((app) => start < app.endTime && end > app.startTime)
}

/**
 * Get available start times for a specific staff member on a specific date.
 * If staffId is "auto", returns slots where at least one staff member is available.
 * `durationMinutes` is the total length of the booking (defaults to one slot), so a slot is
 * only offered when the whole booking fits.
 */
export async function getAvailableSlots(
  shopId: string,
  staffId: string,
  dateStr: string,
  excludeAppointmentId?: string,
  durationMinutes?: number
): Promise<string[]> {
  const ctx = await loadDayContext(shopId, dateStr, {
    staffId: staffId === "auto" ? undefined : staffId,
    excludeAppointmentId,
  })
  const { shopSchedule } = ctx
  if (!shopSchedule.isOpen || ctx.staff.length === 0) return []

  const duration = durationMinutes && durationMinutes > 0 ? durationMinutes : shopSchedule.slotDuration

  // Ensure we do not consider past times for today (America/Costa_Rica wall time)
  const crNow = toCRDate(new Date())
  const todayStr = `${crNow.getFullYear()}-${String(crNow.getMonth() + 1).padStart(2, "0")}-${String(crNow.getDate()).padStart(2, "0")}`
  const currentMinutes = crNow.getHours() * 60 + crNow.getMinutes()

  return generateSlots(shopSchedule.openTime, shopSchedule.closeTime, shopSchedule.slotDuration)
    .filter((slot) => {
      if (dateStr !== todayStr) return true
      const [h, m] = slot.split(":").map(Number)
      return h * 60 + m > currentMinutes
    })
    .filter((slot) => {
      const slotStart = combineDateAndTime(dateStr, slot)
      const slotEnd = new Date(slotStart.getTime() + duration * 60000)
      return ctx.staff.some((member) => isStaffFree(ctx, member, slotStart, slotEnd))
    })
}

/**
 * Staff members who can take a booking of `durationMinutes` starting at `time` on `dateStr`.
 * Pass `staffId` to check a single member (the result is then empty or that member).
 */
export async function getAvailableStaff(
  shopId: string,
  dateStr: string,
  time: string,
  durationMinutes: number,
  options: { staffId?: string; excludeAppointmentId?: string } = {}
): Promise<{ id: string; name: string }[]> {
  const ctx = await loadDayContext(shopId, dateStr, options)
  if (!ctx.shopSchedule.isOpen) return []

  const start = combineDateAndTime(dateStr, time)
  const end = new Date(start.getTime() + durationMinutes * 60000)

  return ctx.staff
    .filter((member) => isStaffFree(ctx, member, start, end))
    .map((member) => ({ id: member.userId, name: member.name }))
}
