import prisma from "@/lib/prisma"
import { toCRDate } from "@/lib/date-utils"
import { timeOffLabel } from "@/lib/time-off"

/**
 * Closed days, by calendar date (`YYYY-MM-DD`, Costa Rica):
 * - the shop's weekly hours mark that weekday as closed, or
 * - every professional is off the whole day: their approved schedule marks the weekday as
 *   closed, or approved time off covers their full working hours.
 *
 * Same rules as `lib/availability.ts`, so a day shown as closed never has free slots.
 */

const DAY_MS = 24 * 60 * 60 * 1000

export type DayClosure =
  | { kind: "SHOP" }
  | { kind: "STAFF"; detail: string }

function toDateStr(d: Date) {
  return d.toISOString().slice(0, 10)
}

function dateRange(from: string, to: string): string[] {
  const out: string[] = []
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += DAY_MS) {
    out.push(toDateStr(new Date(t)))
  }
  return out
}

type StaffOff = { id: string; name: string; offersServices: boolean; off: Map<string, string> }

async function loadClosures(shopId: string, from: string, to: string) {
  const rangeStart = new Date(`${from}T00:00:00Z`)
  const rangeEnd = new Date(`${to}T23:59:59Z`)

  const [shopSchedules, members, staffSchedules, timeOff] = await Promise.all([
    prisma.shopSchedule.findMany({ where: { shopId } }),
    prisma.shopMember.findMany({
      where: { shopId, role: { in: ["STAFF", "OWNER"] } },
      select: {
        userId: true,
        user: { select: { name: true, staffServices: { where: { shopId }, select: { id: true }, take: 1 } } },
      },
    }),
    prisma.staffSchedule.findMany({ where: { shopId, status: "APPROVED" } }),
    prisma.staffTimeOff.findMany({
      where: { shopId, status: "APPROVED", startDate: { lte: rangeEnd }, endDate: { gte: rangeStart } },
    }),
  ])

  const shopByDay = new Map(shopSchedules.map(s => [s.dayOfWeek, s]))
  const shopClosed = new Set<string>()
  const staff: StaffOff[] = members.map(m => ({
    id: m.userId,
    name: m.user.name || "Sin nombre",
    offersServices: m.user.staffServices.length > 0,
    off: new Map(),
  }))

  for (const date of dateRange(from, to)) {
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay()
    const shopDay = shopByDay.get(dow)
    if (shopDay && !shopDay.isOpen) shopClosed.add(date)

    for (const s of staff) {
      const schedule = staffSchedules.find(sc => sc.staffId === s.id && sc.dayOfWeek === dow)
      if (schedule && !schedule.isOpen) {
        s.off.set(date, "Día libre")
        continue
      }
      // Working hours that day, with the same fallbacks as the availability engine.
      const open = schedule?.openTime || shopDay?.openTime || "08:00"
      const close = schedule?.closeTime || shopDay?.closeTime || "20:00"
      const fullDay = timeOff.find(to => {
        if (to.staffId !== s.id) return false
        const startDay = toDateStr(to.startDate)
        const endDay = toDateStr(to.endDate)
        if (date < startDay || date > endDay) return false
        // Partial hours only apply on the first/last day; days in between are fully off.
        const offFrom = date === startDay && to.startTime ? to.startTime : "00:00"
        const offTo = date === endDay && to.endTime ? to.endTime : "24:00"
        return offFrom <= open && offTo >= close
      })
      if (fullDay) s.off.set(date, timeOffLabel(fullDay.type))
    }
  }

  return { shopClosed, staff }
}

/**
 * Closures for the admin calendar. A day counts as closed for staff reasons only when every
 * professional who offers services is off (all OWNER/STAFF members if nobody offers any).
 */
export async function getCalendarClosures(shopId: string, from: string, to: string): Promise<Record<string, DayClosure>> {
  const { shopClosed, staff } = await loadClosures(shopId, from, to)
  const bookable = staff.some(s => s.offersServices) ? staff.filter(s => s.offersServices) : staff
  const result: Record<string, DayClosure> = {}

  for (const date of dateRange(from, to)) {
    if (shopClosed.has(date)) {
      result[date] = { kind: "SHOP" }
    } else if (bookable.length > 0 && bookable.every(s => s.off.has(date))) {
      result[date] = {
        kind: "STAFF",
        detail: bookable.length === 1
          ? `${bookable[0].off.get(date)} · ${bookable[0].name}`
          : "Todo el personal ausente",
      }
    }
  }
  return result
}

/** How far ahead the booking calendar greys out staff days off. */
const BOOKING_WINDOW_DAYS = 365

/**
 * Full days off per professional for the booking calendar, from today (Costa Rica) onward.
 * Only dates are exposed, never the reason.
 */
export async function getStaffDaysOff(shopId: string): Promise<Record<string, string[]>> {
  const crToday = toCRDate(new Date())
  const from = `${crToday.getFullYear()}-${String(crToday.getMonth() + 1).padStart(2, "0")}-${String(crToday.getDate()).padStart(2, "0")}`
  const to = toDateStr(new Date(Date.parse(`${from}T00:00:00Z`) + BOOKING_WINDOW_DAYS * DAY_MS))
  const { staff } = await loadClosures(shopId, from, to)
  return Object.fromEntries(staff.map(s => [s.id, [...s.off.keys()]]))
}
