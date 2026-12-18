import prisma from "@/lib/prisma"
import { getTerminology, BusinessType } from "@/lib/dictionaries"
import { getShopUrl } from "@/lib/domain"
import { sendBookingConfirmation } from "./send-booking-confirmation"
import { sendBookingNotificationStaff } from "./send-booking-notification-staff"
import { calculateAppointmentPrice } from "@/lib/appointment-pricing"

export async function triggerAppointmentNotifications(
  appointmentId: string,
  actionType: "CREATED" | "UPDATED" | "CANCELLED",
  notifyStaff: boolean = true
) {
  try {
    // 1. Fetch full appointment details
    const appointment = await prisma.appointment.findUnique({
      where: { id: appointmentId },
      include: {
        shop: {
          select: { name: true, slug: true, logoUrl: true, address: true, latitude: true, longitude: true, whatsappPhone: true, businessType: true }
        },
        staff: {
          select: { name: true, email: true }
        },
        customer: {
          select: { name: true, email: true, phone: true }
        },
        services: true
      }
    })

    if (!appointment) return
    const shop = appointment.shop

    // 2. Resolve Service Details (Use historical snapshot if available, else current services)
    const serviceDetails = (appointment.serviceDetails as Array<{ id: string; name: string; price: number }>) || []
    const services = serviceDetails.length > 0 
      ? serviceDetails.map(sd => {
          // Duration is not in the snapshot by default, try to find from relations or default to 30
          const rel = appointment.services.find(s => s.id === sd.id)
          return { name: sd.name, price: sd.price, duration: rel?.duration || 30 }
        })
      : appointment.services.map(s => ({ name: s.name, price: s.price, duration: s.duration }))

    // 3. Resolve Customer Details
    const terminology = getTerminology(shop.businessType as BusinessType)
    const customerName = appointment.customerName || appointment.customer?.name || terminology.client
    const customerEmail = appointment.customerEmail || appointment.customer?.email
    const customerPhone = appointment.customerPhone || appointment.customer?.phone || null

    // Per-shop subdomain base, e.g. https://vanity-salon.mibookia.com
    const siteUrl = getShopUrl(shop.slug)

    const appointmentPayload = {
      startTime: appointment.startTime,
      endTime: appointment.endTime,
      services,
      staffName: appointment.staff?.name || null,
      // priceAtBooking can be null on legacy rows — resolve via snapshot/relations instead.
      totalPrice: calculateAppointmentPrice(appointment),
    }

    // 4. Send Confirmation to Customer
    if (customerEmail) {
      void sendBookingConfirmationSafe({
        to: customerEmail,
        siteUrl,
        shop,
        customer: { name: customerName },
        appointment: appointmentPayload,
        actionType
      })
    }

    // 5. Send Notification to Staff
    if (notifyStaff) {
      const ownerships = await prisma.shopMember.findMany({
        where: { shopId: appointment.shopId, role: "OWNER" },
        select: { user: { select: { email: true } } }
      })

      const recipients: string[] = []
      if (appointment.staff?.email) recipients.push(appointment.staff.email)
      for (const o of ownerships) {
        if (o.user?.email) recipients.push(o.user.email)
      }

      if (recipients.length > 0) {
        void sendBookingNotificationStaffSafe({
          recipients,
          siteUrl,
          shop,
          customer: { name: customerName, email: customerEmail || null, phone: customerPhone },
          appointment: appointmentPayload,
          actionType
        })
      }
    }

  } catch (error) {
    console.error("TRIGGER_NOTIFICATIONS_ERROR:", error)
  }
}

async function sendBookingConfirmationSafe(args: Parameters<typeof sendBookingConfirmation>[0]) {
  try {
    await sendBookingConfirmation(args)
  } catch (err) {
    console.error("BOOKING_EMAIL_ERROR:", err)
  }
}

async function sendBookingNotificationStaffSafe(args: Parameters<typeof sendBookingNotificationStaff>[0]) {
  try {
    await sendBookingNotificationStaff(args)
  } catch (err) {
    console.error("STAFF_NOTIFICATION_EMAIL_ERROR:", err)
  }
}
