import prisma from "@/lib/prisma"
import { Prisma } from "@prisma/client"
import { calculateAppointmentPrice } from "@/lib/appointment-pricing"
import { formatLastVisit } from "@/lib/date-utils"
import { formatPrice } from "@/lib/format"
import { formatPhone } from "@/lib/phone"
import type { ClientRow } from "@/components/admin/clientes-table"

/**
 * A shop's clients are registered users (they have an account) with a CUSTOMER
 * membership in the shop, or who booked in the shop as the customer (e.g. an admin
 * who booked for themselves). People without an account (walk-ins, admin
 * "Cliente Nuevo" bookings) are not listed.
 *
 * A booking without an account made with a registered client's phone number
 * (normalized, so `8888-8888` and `+50688888888` match) counts for that client:
 * the same rule `createBooking` uses to link bookings to users.
 *
 * Callers must have checked admin access to `shopId`.
 */

const phoneDigits = (col: Prisma.Sql) => Prisma.sql`regexp_replace(coalesce(${col}, ''), '\\D', '', 'g')`

/**
 * Phone identity key (`50688888888`), or NULL when there's no real number:
 * empty, or a placeholder made of one repeated digit (`00000000`, `+506 9999 9999`).
 */
const phoneKeySql = (col: Prisma.Sql) => {
  const d = phoneDigits(col)
  const full = Prisma.sql`(CASE WHEN length(${d}) = 8 THEN '506' || ${d} ELSE ${d} END)`
  const local = Prisma.sql`(CASE WHEN length(${full}) = 11 AND ${full} LIKE '506%' THEN substr(${full}, 4) ELSE ${full} END)`
  return Prisma.sql`(CASE WHEN ${d} = '' OR ${local} ~ '^(\\d)\\1*$' THEN NULL ELSE ${full} END)`
}

/** Registered clients of the shop, optionally filtered by name / email / phone. */
function clientsCte(shopId: string, q?: string) {
  const term = q?.trim()
  const like = term ? `%${term}%` : null
  const digits = term ? term.replace(/\D/g, "") : ""
  const digitsLike = digits.length >= 3 ? `%${digits}%` : null

  return Prisma.sql`
    WITH filtered AS (
      SELECT u.id::text AS id, u.name, u.email, u.phone
      FROM "User" u
      WHERE (
          EXISTS (SELECT 1 FROM "ShopMember" m WHERE m."userId" = u.id AND m."shopId" = ${shopId} AND m.role = 'CUSTOMER')
          OR EXISTS (SELECT 1 FROM "Appointment" ap WHERE ap."customerId" = u.id AND ap."shopId" = ${shopId})
        )
        AND (
          ${like}::text IS NULL
          OR u.name ILIKE ${like} OR u.email ILIKE ${like} OR u.phone ILIKE ${like}
          OR (${digitsLike}::text IS NOT NULL AND ${phoneDigits(Prisma.sql`u.phone`)} LIKE ${digitsLike})
        )
    )`
}

/** Number of clients matching `q` (for the "N clientes" header). */
export async function countClients(shopId: string, q?: string): Promise<number> {
  const rows = await prisma.$queryRaw<{ count: bigint }[]>`${clientsCte(shopId, q)} SELECT count(*) AS count FROM filtered`
  return Number(rows[0]?.count ?? 0)
}

/**
 * One page of the clients list with visit stats (completed appointments in this shop).
 * Shared by the server-rendered first page and the infinite-scroll action.
 */
export async function fetchClientRows(
  shopId: string,
  { q, skip = 0, take, unnamedLabel }: { q?: string; skip?: number; take: number; unnamedLabel: string }
): Promise<ClientRow[]> {
  const page = await prisma.$queryRaw<{ id: string; name: string | null; email: string | null; phone: string | null; pkey: string | null }[]>`
    ${clientsCte(shopId, q)}
    SELECT f.*, ${phoneKeySql(Prisma.sql`f.phone`)} AS pkey FROM filtered f
    ORDER BY lower(coalesce(name, email, '')) ASC, id ASC
    LIMIT ${take} OFFSET ${skip}`

  const userIds = page.map(c => c.id)
  const clientIdByPhoneKey = new Map(page.filter(c => c.pkey).map(c => [c.pkey as string, c.id]))

  const completedSelect = {
    id: true,
    customerId: true,
    startTime: true,
    priceAtBooking: true,
    serviceDetails: true,
    services: { select: { price: true } },
    service: { select: { price: true } }
  } as const

  const [userApps, phoneMatches] = await Promise.all([
    userIds.length
      ? prisma.appointment.findMany({
          where: { shopId, status: "COMPLETED", customerId: { in: userIds } },
          select: completedSelect
        })
      : [],
    phoneMatchedAppointments(shopId, [...clientIdByPhoneKey.keys()], { completedOnly: true })
  ])
  const phoneApps = phoneMatches.length
    ? await prisma.appointment.findMany({ where: { id: { in: phoneMatches.map(m => m.id) } }, select: completedSelect })
    : []
  const phoneKeyByAppId = new Map(phoneMatches.map(m => [m.id, m.key]))

  type CompletedApp = (typeof userApps)[number]
  const completedByClient = new Map<string, CompletedApp[]>()
  const push = (clientId: string | undefined | null, app: CompletedApp) => {
    if (!clientId) return
    const list = completedByClient.get(clientId) ?? []
    list.push(app)
    completedByClient.set(clientId, list)
  }
  for (const app of userApps) push(app.customerId, app)
  for (const app of phoneApps) push(clientIdByPhoneKey.get(phoneKeyByAppId.get(app.id) ?? ""), app)

  return page.map((client) => {
    const completedApps = (completedByClient.get(client.id) ?? []).sort((a, b) => b.startTime.getTime() - a.startTime.getTime())
    const totalSpentValue = completedApps.reduce((acc, app) => acc + calculateAppointmentPrice(app), 0)
    const lastVisitDate = completedApps[0]?.startTime
    return {
      id: client.id,
      name: client.name?.trim() || client.email || unnamedLabel,
      phone: client.phone ? formatPhone(client.phone) : "Sin teléfono",
      visits: completedApps.length,
      totalSpent: formatPrice(totalSpentValue),
      lastVisit: lastVisitDate ? formatLastVisit(new Date(lastVisitDate)) : "Sin visitas"
    }
  })
}

/** Bookings without an account in the shop whose phone matches one of the given phone keys. */
async function phoneMatchedAppointments(
  shopId: string,
  keys: string[],
  { completedOnly = false }: { completedOnly?: boolean } = {}
): Promise<{ id: string; key: string }[]> {
  if (keys.length === 0) return []
  return prisma.$queryRaw<{ id: string; key: string }[]>`
    SELECT id, key FROM (
      SELECT a.id, ${phoneKeySql(Prisma.sql`a."customerPhone"`)} AS key, a.status
      FROM "Appointment" a
      WHERE a."shopId" = ${shopId} AND a."customerId" IS NULL
    ) t
    WHERE t.key IN (${Prisma.join(keys)})
      ${completedOnly ? Prisma.sql`AND t.status = 'COMPLETED'` : Prisma.empty}`
}

/** Bookings without an account made with a registered client's phone number (all statuses). */
export async function phoneMatchedAppointmentIds(shopId: string, phone: string | null): Promise<string[]> {
  if (!phone) return []
  const [{ key } = { key: null }] = await prisma.$queryRaw<{ key: string | null }[]>`SELECT ${phoneKeySql(Prisma.sql`${phone}::text`)} AS key`
  if (!key) return []
  const rows = await phoneMatchedAppointments(shopId, [key])
  return rows.map(r => r.id)
}
