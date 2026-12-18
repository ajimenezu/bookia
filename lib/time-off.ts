import type { Prisma } from "@prisma/client"

/** Time-off history rows per page in the staff schedule dialog. */
export const TIME_OFF_PAGE_SIZE = 10

/** Newest first; `id` breaks ties so keyset pagination is stable. */
export const TIME_OFF_ORDER: Prisma.StaffTimeOffOrderByWithRelationInput[] = [
  { startDate: "desc" },
  { id: "desc" },
]

export const TIME_OFF_LABELS: Record<string, string> = {
  VACATION: "Vacaciones",
  PERSONAL: "Motivo personal",
  SICK: "Enfermedad",
}

export function timeOffLabel(type: string) {
  return TIME_OFF_LABELS[type] ?? "Ausencia"
}
