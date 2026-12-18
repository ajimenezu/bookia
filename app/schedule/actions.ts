"use server"

import prisma from "@/lib/prisma"
import { getAvailableSlots, getAvailableStaff, checkStaffConflict } from "@/lib/availability"
import { createClient } from "@/lib/supabase/server"
import { combineDateAndTime } from "@/lib/date-utils"
import { triggerAppointmentNotifications } from "@/lib/email/trigger-notifications"
import type { ServiceSnapshot } from "@/lib/appointment-pricing"
import { z } from "zod"
import { revalidatePath } from "next/cache"
import { AppointmentStatus } from "@prisma/client"
import { validateBookingContact } from "@/lib/booking-contact"
import { normalizePhone, phoneLookupVariants } from "@/lib/phone"

const bookingSchema = z.object({
  shopId: z.string().min(1),
  serviceIds: z.array(z.string().min(1)).min(1),
  staffId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}$/),
  // Contact fields are checked by validateBookingContact (same rules as the form).
  customerName: z.string().max(200),
  customerPhone: z.string().max(40).optional(),
  customerEmail: z.string().max(254).optional(),
  customerId: z.string().optional(),
  isAdminBooking: z.boolean().optional(),
  rescheduleId: z.string().optional(),
})

const querySchema = z.object({
  shopId: z.string().min(1),
  staffId: z.string().min(1).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  serviceIds: z.array(z.string().min(1)).optional(),
  excludeAppointmentId: z.string().optional(),
})

const addNoteSchema = z.object({
  appointmentId: z.string().min(1),
  content: z.string().min(1).max(2000),
  shopId: z.string().min(1),
})

const deleteNoteSchema = z.object({
  noteId: z.string().min(1),
  shopId: z.string().min(1),
})

const updateNoteSchema = z.object({
  noteId: z.string().min(1),
  content: z.string().min(1).max(2000),
  shopId: z.string().min(1),
})

export async function createBooking(rawData: unknown) {
  const validated = bookingSchema.safeParse(rawData)
  if (!validated.success) {
    return { success: false, error: "Datos de reserva inválidos" }
  }

  const { shopId, serviceIds, staffId, date, time, customerName: rawCustomerName, customerPhone: rawCustomerPhone, customerEmail: inputCustomerEmail, customerId: inputCustomerId, isAdminBooking, rescheduleId } = validated.data

  // Admin bookings for an existing client may carry a legacy phone (or none) from the DB.
  const isExistingClientAdminBooking = Boolean(isAdminBooking && inputCustomerId)
  const contactErrors = validateBookingContact({
    name: rawCustomerName,
    phone: rawCustomerPhone ?? "",
    email: inputCustomerEmail ?? "",
    requirePhone: !isExistingClientAdminBooking,
  })
  if (isExistingClientAdminBooking) delete contactErrors.phone
  const contactError = contactErrors.name || contactErrors.phone || contactErrors.email
  if (contactError) {
    return { success: false, error: contactError }
  }

  const customerName = rawCustomerName.trim()
  // Stored in E.164 (+50688888888) so WhatsApp links and lookups are consistent.
  const customerPhone = normalizePhone(rawCustomerPhone) ?? (rawCustomerPhone?.trim() || undefined)

  // 1. Get services to calculate end time and capture total price
  // SECURITY FIX: Mandatory shopId filter to prevent cross-tenant service selection
  const services = await prisma.service.findMany({
    where: {
      id: { in: serviceIds },
      shopId: shopId
    }
  })

  if (services.length !== serviceIds.length) {
    return { success: false, error: "Uno o más servicios no son válidos para esta tienda" }
  }

  const totalDuration = services.reduce((acc, s) => acc + s.duration, 0)
  const totalPrice = services.reduce((acc, s) => acc + s.price, 0)

  // 2. Calculate start and end times
  const startTime = combineDateAndTime(date, time)
  const endTime = new Date(startTime.getTime() + totalDuration * 60 * 1000)

  // 3. Resolve staff. Customer bookings must fit the staff's approved hours, breaks and time
  // off; admin bookings only need to be free of overlapping appointments (admins may book
  // outside regular hours). The appointment being rescheduled doesn't count as a conflict.
  let resolvedStaffId: string | null = null

  if (staffId === "auto") {
    const availableStaff = await getAvailableStaff(shopId, date, time, totalDuration, {
      excludeAppointmentId: rescheduleId,
    })
    if (availableStaff.length === 0) {
      return { success: false, error: "No hay disponibilidad para este horario" }
    }
    resolvedStaffId = availableStaff[Math.floor(Math.random() * availableStaff.length)].id
  } else if (isAdminBooking) {
    const hasConflict = await checkStaffConflict(shopId, staffId, startTime, endTime, rescheduleId)
    if (hasConflict) {
      return { success: false, error: "Este horario ya fue reservado" }
    }
    resolvedStaffId = staffId
  } else {
    const available = await getAvailableStaff(shopId, date, time, totalDuration, {
      staffId,
      excludeAppointmentId: rescheduleId,
    })
    if (available.length === 0) {
      return { success: false, error: "Este horario ya no está disponible" }
    }
    resolvedStaffId = staffId
  }

  // 4. Find or create customer by session or phone
  const supabase = await createClient()
  const { data: { user: authUser } } = await supabase.auth.getUser()

  let customerId: string | null = null

  if (isAdminBooking) {
    // SECURITY: Validate that the request maker is an admin of the shop
    if (!authUser) {
      return { success: false, error: "Debes iniciar sesión" }
    }

    // Check 1: JWT app_metadata claim (set via Supabase Admin API)
    const globalRoleFromJwt = authUser.app_metadata?.role as string | undefined

    // Check 2: DB membership fallback (same logic used in requireAdmin/getAdminUser)
    const membership = await prisma.shopMember.findUnique({
      where: { userId_shopId: { userId: authUser.id, shopId } }
    })

    const isSuperAdmin =
      globalRoleFromJwt === "SUPER_ADMIN" || membership?.role === "SUPER_ADMIN"

    const isAuthorized =
      isSuperAdmin || (membership && ["OWNER", "STAFF"].includes(membership.role))

    if (!isAuthorized) {
      return { success: false, error: "No tienes permisos de administrador para esta tienda" }
    }

    // Trust the provided customerId or leave it null (unregistered client created by admin)
    customerId = inputCustomerId || null
  } else {
    // SECURITY: If authenticated, must have verified email
    if (authUser && !authUser.email_confirmed_at) {
      return {
        success: false,
        error: "Por favor, confirma tu correo electrónico antes de realizar una reserva."
      }
    }

    customerId = authUser?.id || null

    if (!customerId && customerPhone) {
      const existingUser = await prisma.user.findFirst({
        where: { phone: { in: phoneLookupVariants(customerPhone) } }
      })

      if (existingUser) {
        customerId = existingUser.id
        // Update name if it was missing
        if (!existingUser.name && customerName) {
          await prisma.user.update({
            where: { id: existingUser.id },
            data: { name: customerName }
          })
        }
      }
    }
  }

  // 5. Resolve customer email — priority: form input > authUser.email > matched User.email
  let resolvedEmail: string | null = (inputCustomerEmail || "").trim() || null
  if (!resolvedEmail && authUser?.email) {
    resolvedEmail = authUser.email
  }
  if (!resolvedEmail && customerId) {
    const dbCustomer = await prisma.user.findUnique({
      where: { id: customerId },
      select: { email: true }
    })
    if (dbCustomer?.email) resolvedEmail = dbCustomer.email
  }

  // 6. Create or Update the appointment
  const appointmentDataCore = {
    shopId,
    serviceId: serviceIds[0], // Keep for backward compatibility
    staffId: resolvedStaffId,
    customerId,
    startTime,
    endTime,
    priceAtBooking: totalPrice,
    customerName,
    customerPhone,
    customerEmail: resolvedEmail,
    status: "CONFIRMED" as AppointmentStatus,
    isNotified: false, // Always reset to false on creation or reschedule
    serviceDetails: services.map(s => ({ id: s.id, name: s.name, price: s.price }))
  }

  let appointment
  if (rescheduleId) {
    // Security: Verify ownership before updating
    const existing = await prisma.appointment.findUnique({
      where: { id: rescheduleId, shopId }
    })

    if (!existing) throw new Error("Cita original no encontrada")
    if (!isAdminBooking && existing.customerId !== customerId) {
      throw new Error("No tienes permiso para reagendar esta cita")
    }
    // Customers may only move upcoming, active appointments. Rescheduling resets the status to
    // CONFIRMED, so allowing it on past/cancelled/completed ones would rewrite history.
    if (
      !isAdminBooking &&
      (!["PENDING", "CONFIRMED"].includes(existing.status) || existing.startTime <= new Date())
    ) {
      throw new Error("Esta cita ya no se puede reagendar")
    }

    appointment = await prisma.appointment.update({
      where: { id: rescheduleId },
      data: {
        ...appointmentDataCore,
        services: {
          set: [], // Clear existing relations if updating
          connect: serviceIds.map(id => ({ id }))
        }
      }
    })
  } else {
    appointment = await prisma.appointment.create({
      data: {
        ...appointmentDataCore,
        services: {
          connect: serviceIds.map(id => ({ id }))
        },
        isNotified: isAdminBooking ?? false, // For brand new admin bookings, mark as notified
      }
    })
  }

  // 7. Trigger centralized notifications
  const actionType = rescheduleId ? "UPDATED" : "CREATED"
  void triggerAppointmentNotifications(appointment.id, actionType, !isAdminBooking)

  return { success: true, appointmentId: appointment.id } as const
}

/** Total duration in minutes of the given services (only those belonging to the shop). */
async function getServicesDuration(shopId: string, serviceIds: string[] | undefined): Promise<number | undefined> {
  if (!serviceIds || serviceIds.length === 0) return undefined
  const services = await prisma.service.findMany({
    where: { id: { in: serviceIds }, shopId },
    select: { duration: true }
  })
  if (services.length === 0) return undefined
  return services.reduce((acc, s) => acc + s.duration, 0)
}

export async function fetchAvailableSlots(
  shopId: string,
  staffId: string,
  dateStr: string,
  options: { excludeAppointmentId?: string; serviceIds?: string[] } = {}
): Promise<string[]> {
  const { excludeAppointmentId, serviceIds } = options
  const validated = querySchema.safeParse({ shopId, staffId, date: dateStr, excludeAppointmentId, serviceIds })
  if (!validated.success) return []

  const duration = await getServicesDuration(shopId, serviceIds)
  return getAvailableSlots(shopId, staffId, dateStr, excludeAppointmentId, duration)
}

export async function getAvailableStaffForSlot(
  shopId: string,
  date: string,
  time: string,
  serviceIds: string[],
  excludeAppointmentId?: string
): Promise<{ id: string; name: string }[]> {
  const validated = querySchema.safeParse({ shopId, date, time, serviceIds, excludeAppointmentId })
  if (!validated.success) return []

  const duration = await getServicesDuration(shopId, serviceIds)
  if (!duration) return []

  return getAvailableStaff(shopId, date, time, duration, { excludeAppointmentId })
}

async function validateAdminSession(shopId: string) {
  const supabase = await createClient()
  const { data: { user: authUser } } = await supabase.auth.getUser()
  if (!authUser) return { success: false as const, error: "Debes iniciar sesión" }

  const membership = await prisma.shopMember.findUnique({
    where: { userId_shopId: { userId: authUser.id, shopId } }
  })

  const isSuperAdmin = authUser.app_metadata?.role === "SUPER_ADMIN" || membership?.role === "SUPER_ADMIN"
  const isAuthorized = isSuperAdmin || (membership && ["OWNER", "STAFF"].includes(membership.role))

  if (!isAuthorized) return { success: false as const, error: "No tienes permisos" }

  return { success: true as const, user: authUser, membership }
}

export async function updateAppointmentStatus(
  appointmentId: string,
  status: AppointmentStatus,
  shopId: string
) {
  // 1. SECURITY: Require admin session for this shop
  const auth = await validateAdminSession(shopId)
  if (!auth.success) return { success: false, error: auth.error }

  // 2. Perform the update
  try {
    await prisma.appointment.update({
      where: {
        id: appointmentId,
        shopId // Extra security: ensure the appointment belongs to the reported shop
      },
      data: { status }
    })

    if (status === "CANCELLED") {
      void triggerAppointmentNotifications(appointmentId, "CANCELLED", false)
    }

    // 3. Revalidate relevant paths
    const shop = await prisma.shop.findUnique({ where: { id: shopId }, select: { slug: true } })
    if (shop) {
      revalidatePath(`/${shop.slug}/admin/citas`)
      revalidatePath(`/${shop.slug}/admin`)
    }

    return { success: true } as const
  } catch (error) {
    console.error("Error updating appointment status:", error)
    return { success: false, error: "Error al actualizar el estado de la cita" } as const
  }
}

export async function updateBooking(rawData: unknown) {
  const updateSchema = z.object({
    appointmentId: z.string().min(1),
    shopId: z.string().min(1),
    serviceIds: z.array(z.string().min(1)).min(1),
    staffId: z.string().min(1),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    time: z.string().regex(/^\d{2}:\d{2}$/),
    status: z.enum(AppointmentStatus).optional(),
    customerName: z.string().optional(),
    customerPhone: z.string().optional(),
  })

  const validated = updateSchema.safeParse(rawData)
  if (!validated.success) {
    return { success: false, error: "Datos de actualización inválidos" }
  }

  const { appointmentId, shopId, serviceIds, staffId, date, time, status, customerName, customerPhone } = validated.data

  // 1. SECURITY: Validate admin rights
  const auth = await validateAdminSession(shopId)
  if (!auth.success) return { success: false, error: auth.error }

  // 2. Validate services
  const services = await prisma.service.findMany({
    where: { id: { in: serviceIds }, shopId }
  })
  if (services.length !== serviceIds.length) {
    return { success: false, error: "Servicios inválidos" }
  }

  const existingAppointment = await prisma.appointment.findUnique({
    where: { id: appointmentId, shopId },
    include: { services: true }
  })
  if (!existingAppointment) {
    return { success: false, error: "Cita no encontrada" }
  }


  const totalDuration = services.reduce((acc, s) => acc + s.duration, 0)
  const startTime = combineDateAndTime(date, time)
  const endTime = new Date(startTime.getTime() + totalDuration * 60 * 1000)

  // 3. Check Conflict
  const hasConflict = await checkStaffConflict(shopId, staffId, startTime, endTime, appointmentId)
  if (hasConflict) {
    return { success: false, error: "Este horario ya está ocupado por otra cita" }
  }

  // 4. Update
  try {
    const hasStaffChanged = existingAppointment.staffId !== staffId
    // --- Intelligent Snapshot Merging ---
    const oldDetails = (existingAppointment.serviceDetails as ServiceSnapshot[] | null) || []
    const finalServiceDetails = services.map(s => {
      // If the service was already in the appointment, keep its historical details
      const existingDetail = oldDetails.find(d => d.id === s.id)
      if (existingDetail) return existingDetail
      
      // If it's a brand new service being added, use current price snapshot
      return { id: s.id, name: s.name, price: s.price }
    })

    const finalPriceAtBooking = finalServiceDetails.reduce((acc, s) => acc + s.price, 0)

    await prisma.appointment.update({
      where: { id: appointmentId, shopId },
      data: {
        staffId,
        startTime,
        endTime,
        status,
        priceAtBooking: finalPriceAtBooking,
        customerName,
        customerPhone,
        isNotified: hasStaffChanged ? false : existingAppointment.isNotified,
        serviceId: serviceIds[0], // backward compat
        services: {
          set: [], // Clear existing relations
          connect: serviceIds.map(id => ({ id }))
        },
        serviceDetails: finalServiceDetails
      }
    })

    void triggerAppointmentNotifications(appointmentId, "UPDATED", false)

    const shop = await prisma.shop.findUnique({ where: { id: shopId }, select: { slug: true } })
    if (shop) {
      revalidatePath(`/${shop.slug}/admin`)
      revalidatePath(`/${shop.slug}/admin/citas`)
    }
    return { success: true } as const
  } catch (error) {
    console.error(error)
    return { success: false, error: "Error al actualizar la cita" } as const
  }
}

export async function addAppointmentNote(
  rawData: unknown
) {
  const validated = addNoteSchema.safeParse(rawData)
  if (!validated.success) {
    return { success: false, error: "Datos de nota inválidos" }
  }

  const { appointmentId, content, shopId } = validated.data

  // 1. SECURITY: Validate admin rights
  const auth = await validateAdminSession(shopId)
  if (!auth.success) return { success: false, error: auth.error }
  const { user: authUser } = auth

  // 1.1 SECURITY: Ensure the appointment belongs to this shop
  const appointment = await prisma.appointment.findUnique({
    where: { id: appointmentId, shopId }
  })
  if (!appointment) return { success: false, error: "Cita no encontrada" }

  if (!content.trim()) return { success: false, error: "La nota no puede estar vacía" }

  // 1.5 SELF-HEALING: Ensure user has a name in Prisma if available in Supabase metadata
  const fullName = authUser.user_metadata?.full_name || authUser.user_metadata?.name
  if (fullName) {
    try {
      await prisma.user.updateMany({
        where: { id: authUser.id, OR: [{ name: null }, { name: "" }] },
        data: { name: fullName }
      })
    } catch (e) {
      console.error("Failed to self-heal user name:", e)
    }
  }

  // 2. Create Note
  try {
    await prisma.appointmentNote.create({
      data: {
        appointmentId,
        authorId: authUser.id,
        content: content.trim()
      }
    })

    const shop = await prisma.shop.findUnique({ where: { id: shopId }, select: { slug: true } })
    if (shop) {
      revalidatePath(`/${shop.slug}/admin/citas`)
    }
    return { success: true } as const
  } catch (error) {
    console.error(error)
    return { success: false, error: "Error al crear la nota" } as const
  }
}

export async function deleteAppointmentNote(
  rawData: unknown
) {
  const validated = deleteNoteSchema.safeParse(rawData)
  if (!validated.success) {
    return { success: false, error: "Datos de eliminación inválidos" }
  }

  const { noteId, shopId } = validated.data

  // 1. SECURITY: Validate admin rights
  const auth = await validateAdminSession(shopId)
  if (!auth.success) return { success: false, error: auth.error }

  // 2. Delete Note
  try {
    // Security: ensure the note belongs to an appointment in this shop
    const note = await prisma.appointmentNote.findUnique({
      where: { id: noteId },
      include: { appointment: true }
    })

    if (!note || note.appointment.shopId !== shopId) {
      return { success: false, error: "Nota no encontrada o no autorizada" }
    }

    await prisma.appointmentNote.delete({
      where: { id: noteId }
    })

    const shop = await prisma.shop.findUnique({ where: { id: shopId }, select: { slug: true } })
    if (shop) {
      revalidatePath(`/${shop.slug}/admin/citas`)
    }
    return { success: true } as const
  } catch (error) {
    console.error(error)
    return { success: false, error: "Error al eliminar la nota" } as const
  }
}

export async function updateAppointmentNote(
  rawData: unknown
) {
  const validated = updateNoteSchema.safeParse(rawData)
  if (!validated.success) {
    return { success: false, error: "Datos de actualización de nota inválidos" }
  }

  const { noteId, content, shopId } = validated.data

  // 1. SECURITY: Validate admin rights
  const auth = await validateAdminSession(shopId)
  if (!auth.success) return { success: false, error: auth.error }

  // 2. Update Note
  try {
    // Security: ensure the note belongs to an appointment in this shop
    const note = await prisma.appointmentNote.findUnique({
      where: { id: noteId },
      include: { appointment: true }
    })

    if (!note || note.appointment.shopId !== shopId) {
      return { success: false, error: "Nota no encontrada o no autorizada" }
    }

    await prisma.appointmentNote.update({
      where: { id: noteId },
      data: { content: content.trim() }
    })

    const shop = await prisma.shop.findUnique({ where: { id: shopId }, select: { slug: true } })
    if (shop) {
      revalidatePath(`/${shop.slug}/admin/citas`)
    }
    return { success: true } as const
  } catch (error) {
    console.error(error)
    return { success: false, error: "Error al actualizar la nota" } as const
  }
}
