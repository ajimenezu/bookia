"use server"

import type { User } from "@supabase/supabase-js"
import { revalidatePath } from "next/cache"
import prisma from "@/lib/prisma"
import { requireAdmin } from "@/lib/auth-utils"
import { createServiceRoleClient } from "@/lib/supabase/service-role"
import { z } from "zod"
import type { Prisma } from "@prisma/client"
import { calculateAppointmentPrice } from "@/lib/appointment-pricing"
import { getTerminology } from "@/lib/dictionaries"
import { getShopUrl } from "@/lib/domain"
import { getErrorMessage } from "@/lib/utils"
import { fetchClientRows, phoneMatchedAppointmentIds } from "@/lib/clients"



const userSchema = z.object({
  name: z.string().optional(),
  email: z.email("Email inválido"),
  phone: z.string().min(8, "Teléfono inválido").optional().or(z.literal("")),
  role: z.enum(["SUPER_ADMIN", "OWNER", "STAFF", "CUSTOMER"]),
  shopId: z.string().min(1, "El ID de la tienda es obligatorio"),
  serviceIds: z.string()
    .optional()
    .transform((val) => {
      try {
        return val ? JSON.parse(val) : []
      } catch {
        return []
      }
    })
    .pipe(z.array(z.string())),
})

/**
 * Find a Supabase Auth user by email. The Admin API has no lookup by email, so try the
 * Prisma row first (its id is the Auth id), then page through `listUsers` (default page = 50).
 */
async function findAuthUserByEmail(
  supabaseAdmin: ReturnType<typeof createServiceRoleClient>,
  email: string
): Promise<User | null> {
  const target = email.toLowerCase()

  const dbUser = await prisma.user.findUnique({ where: { email }, select: { id: true } })
  if (dbUser) {
    const { data } = await supabaseAdmin.auth.admin.getUserById(dbUser.id)
    if (data?.user?.email?.toLowerCase() === target) return data.user
  }

  const perPage = 1000
  for (let page = 1; ; page++) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage })
    if (error) throw new Error(error.message)
    const match = data.users.find(u => u.email?.toLowerCase() === target)
    if (match) return match
    if (data.users.length < perPage) return null
  }
}

export async function createUser(formData: FormData) {
  const rawData = {
    name: formData.get("name"),
    email: formData.get("email"),
    phone: formData.get("phone"),
    role: formData.get("role"),
    shopId: formData.get("shopId"),
    serviceIds: formData.get("serviceIds"),
  }

  const validated = userSchema.safeParse(rawData)
  if (!validated.success) {
    return { success: false, error: validated.error.issues[0].message }
  }

  const { name, email, phone, role, shopId: targetShopId, serviceIds } = validated.data



  try {
    // SECURITY FIX: Mandatory targetShopId validation
    const { role: currentUserRole, isSuperAdmin, user: inviter } = await requireAdmin(targetShopId)

    if (currentUserRole === "STAFF") {
      if (role !== "CUSTOMER") throw new Error("Personal solo puede crear clientes")
    } else if (currentUserRole === "OWNER") {
      if (role !== "STAFF" && role !== "CUSTOMER") throw new Error("Dueños solo pueden crear personal y clientes")
    } else if (!isSuperAdmin) {
      throw new Error("No autorizado para esta tienda")
    }

    if (role === "SUPER_ADMIN" && !isSuperAdmin) throw new Error("Solo los Super Admins pueden crear otros Super Admins")

    // Fetch the target shop so we can include its branding in the invite email
    const shop = await prisma.shop.findUnique({
      where: { id: targetShopId },
      select: { id: true, slug: true, name: true, logoUrl: true }
    })
    if (!shop) throw new Error("Tienda no encontrada")

    const supabaseAdmin = createServiceRoleClient()

    // 1. Invite the user via email — they set their own password by clicking the link.
    //    No temporary credentials are ever generated or stored.
    let authUser: User | null = null
    const { data: inviteData, error: inviteError } = await supabaseAdmin.auth.admin.inviteUserByEmail(email, {
      data: {
        full_name: name,
        phone,
        role,
        shop_slug: shop.slug,
        shop_name: shop.name,
        shop_logo_url: shop.logoUrl ?? null,
        invited_by: (inviter.user_metadata?.full_name as string | undefined) ?? inviter.email,
      },
      redirectTo: `${getShopUrl(shop.slug)}/update-password`,
    })

    if (inviteError) {
      // User already exists in Auth — link them to this shop without re-inviting.
      const msg = inviteError.message.toLowerCase()
      const alreadyExists = msg.includes("already") || msg.includes("registered") || msg.includes("exist")
      if (!alreadyExists) throw new Error(inviteError.message)

      const existing = await findAuthUserByEmail(supabaseAdmin, email)
      if (!existing) throw new Error("El usuario ya existe en Auth pero no se pudo recuperar")
      authUser = existing
    } else {
      authUser = inviteData.user
    }

    if (!authUser) throw new Error("No se pudo crear o recuperar el usuario en Auth")

    // 2. Create or Update in Prisma using the Auth UUID
    const user = await prisma.user.upsert({
      where: { email },
      update: {
        id: authUser.id,
        name,
        phone,
      },
      create: {
        id: authUser.id,
        email,
        name,
        phone,
      }
    })

    // 3. Link to Shop
    if (targetShopId && targetShopId !== "ALL") {
      await prisma.shopMember.upsert({
        where: { userId_shopId: { userId: user.id, shopId: targetShopId } },
        update: { role, isActive: true },
        create: { userId: user.id, shopId: targetShopId, role, isActive: true }
      })
    }

    // 4. Assign services for STAFF/OWNER roles
    if (role === "STAFF" || role === "OWNER") {
      // Cross-tenant validation
      if (serviceIds && serviceIds.length > 0) {
        const validServices = await prisma.service.findMany({
          where: { id: { in: serviceIds }, shopId: targetShopId }
        })
        if (validServices.length !== serviceIds.length) {
          throw new Error("Servicios inválidos o no pertenecen a esta tienda")
        }
      }

      const currentShopServices = await prisma.service.findMany({
        where: { shopId: targetShopId, staffMembers: { some: { id: user.id } } },
        select: { id: true }
      })

      await prisma.user.update({
        where: { id: user.id },
        data: {
          staffServices: {
            disconnect: currentShopServices.map(s => ({ id: s.id })),
            connect: serviceIds.map(id => ({ id }))
          }
        }
      })
    }

    revalidatePath("/", "layout")
    return { success: true }
  } catch (error) {
    console.error("CREATE_USER_ERROR:", error)
    return { success: false, error: getErrorMessage(error, "Error al crear el usuario") } as const
  }
}

const getShopServicesSchema = z.string().min(1, "El ID de la tienda es obligatorio")

export async function getShopServices(shopIdRaw: string) {
  try {
    const validated = getShopServicesSchema.safeParse(shopIdRaw)
    if (!validated.success) throw new Error("Parámetros inválidos")
    const shopId = validated.data

    await requireAdmin(shopId)
    const services = await prisma.service.findMany({
      where: { shopId },
      select: { id: true, name: true, duration: true },
      orderBy: { name: "asc" }
    })
    return { success: true, data: services } as const
  } catch (error) {
    return { success: false, error: getErrorMessage(error) } as const
  }
}

/** Appointment fields shown in the client history. */
const clientAppointmentInclude = {
  staff: { select: { id: true, name: true } },
  services: { select: { id: true, name: true, price: true } },
  service: { select: { id: true, name: true, price: true } }, // Legacy support
  notes: {
    include: { author: { select: { name: true, email: true } } },
    orderBy: { createdAt: "desc" }
  }
} satisfies Prisma.AppointmentInclude

/**
 * A client's appointments in the shop: their own bookings plus bookings without an
 * account made with their phone number (see lib/clients.ts).
 */
async function clientAppointmentsWhere(clientId: string, shopId: string, phone?: string | null): Promise<Prisma.AppointmentWhereInput> {
  if (phone === undefined) {
    phone = (await prisma.user.findUnique({ where: { id: clientId }, select: { phone: true } }))?.phone ?? null
  }
  const phoneMatched = await phoneMatchedAppointmentIds(shopId, phone)
  return phoneMatched.length
    ? { shopId, OR: [{ customerId: clientId }, { customerId: null, id: { in: phoneMatched } }] }
    : { shopId, customerId: clientId }
}

const getClientDetailsSchema = z.object({
  clientId: z.string().min(1, "El ID del cliente es obligatorio"),
  shopId: z.string().min(1, "El ID de la tienda es obligatorio")
})

export async function getClientDetails(clientIdRaw: string, shopIdRaw: string) {
  try {
    const validated = getClientDetailsSchema.safeParse({ clientId: clientIdRaw, shopId: shopIdRaw })
    if (!validated.success) throw new Error("Parámetros inválidos")
    const { clientId, shopId } = validated.data

    const { businessType } = await requireAdmin(shopId)
    const t = getTerminology(businessType)

    const client = await prisma.user.findUnique({
      where: { id: clientId },
      select: { id: true, name: true, email: true, phone: true }
    })
    if (!client) return { success: false, error: `${t.client} no encontrado` } as const

    const appointmentsWhere = await clientAppointmentsWhere(clientId, shopId, client.phone)
    const recentAppointments = await prisma.appointment.findMany({
      where: appointmentsWhere,
      include: clientAppointmentInclude,
      orderBy: { startTime: "desc" },
      take: 5
    })

    // Stats cover the client's whole history in this shop, not just the first page above.
    const completedApps = await prisma.appointment.findMany({
      where: { ...appointmentsWhere, status: "COMPLETED" },
      select: {
        priceAtBooking: true,
        serviceDetails: true,
        services: { select: { price: true } },
        service: { select: { price: true } }
      }
    })
    const stats = {
      completedVisits: completedApps.length,
      totalSpent: completedApps.reduce((acc, app) => acc + calculateAppointmentPrice(app), 0),
    }

    return { success: true, data: { ...client, appointmentsAsCustomer: recentAppointments }, stats } as const
  } catch (error) {
    console.error("GET_CLIENT_DETAILS_ERROR:", error)
    return { success: false, error: "Error al obtener detalles del cliente" } as const
  }
}

/** Client record returned by `getClientDetails` (type-only exports; erased at build time). */
export type ClientDetails = Extract<Awaited<ReturnType<typeof getClientDetails>>, { success: true }>["data"]
/** One appointment in a client's history (same shape from `getClientDetails` and `getClientAppointments`). */
export type ClientAppointment = ClientDetails["appointmentsAsCustomer"][number]

const getClientAppointmentsSchema = z.object({
  clientId: z.string().min(1, "El ID del cliente es obligatorio"),
  shopId: z.string().min(1, "El ID de la tienda es obligatorio"),
  page: z.number().int().min(1).default(1),
  limit: z.number().int().min(1).max(50).default(5)
})

export async function getClientAppointments(clientIdRaw: string, shopIdRaw: string, pageRaw: number = 1, limitRaw: number = 5) {
  try {
    const validated = getClientAppointmentsSchema.safeParse({ clientId: clientIdRaw, shopId: shopIdRaw, page: pageRaw, limit: limitRaw })
    if (!validated.success) throw new Error("Parámetros inválidos")
    const { clientId, shopId, page, limit } = validated.data

    await requireAdmin(shopId)

    const skip = (page - 1) * limit

    const appointments = await prisma.appointment.findMany({
      where: await clientAppointmentsWhere(clientId, shopId),
      include: clientAppointmentInclude,
      orderBy: { startTime: "desc" },
      skip,
      take: limit
    })

    return { success: true, data: appointments } as const
  } catch (error) {
    console.error("GET_CLIENT_APPOINTMENTS_ERROR:", error)
    return { success: false, error: "Error al obtener citas del cliente" } as const
  }
}

const getClientsSchema = z.object({
  shopId: z.string().min(1, "El ID de la tienda es obligatorio"),
  page: z.number().int().min(1).default(1),
  limit: z.number().int().min(1).max(100).default(10),
  q: z.string().optional()
})

export async function getClients(shopIdRaw: string, pageRaw: number = 1, limitRaw: number = 10, qRaw?: string) {
  try {
    const validated = getClientsSchema.safeParse({ shopId: shopIdRaw, page: pageRaw, limit: limitRaw, q: qRaw })
    if (!validated.success) throw new Error("Parámetros inválidos")
    
    const { shopId, page, limit, q } = validated.data
    const { businessType } = await requireAdmin(shopId)
    const t = getTerminology(businessType)
    
    const skip = (page - 1) * limit

    const clients = await fetchClientRows(shopId, { q, skip, take: limit, unnamedLabel: `${t.client} sin nombre` })

    return { success: true, data: clients } as const
  } catch (error) {
    console.error("GET_CLIENTS_ERROR:", error)
    return { success: false, error: getErrorMessage(error, "Error al obtener clientes") } as const
  }
}


