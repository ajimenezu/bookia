import prisma from "@/lib/prisma"
import { getStaffDaysOff } from "@/lib/closures"
import { BookingFlow } from "@/components/booking/booking-flow"
import { getAdminUser, getShopRole } from "@/lib/auth-utils"
import { notFound } from "next/navigation"
import type { Metadata } from "next"
import { ShopNavbar } from "@/components/shop/shop-navbar"
import Link from "next/link"
import { ChevronLeft } from "lucide-react"

interface PageProps {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  const shop = await prisma.shop.findFirst({ where: { slug } })
  if (!shop) return {}
  return { title: `Reservar cita — ${shop.name}` }
}

export default async function ShopSchedulePage({ params, searchParams }: PageProps) {
  const { slug } = await params
  const { service, rescheduleId } = await searchParams
  const initialServiceId = typeof service === 'string' ? service : undefined
  const initialRescheduleId = typeof rescheduleId === 'string' ? rescheduleId : undefined

  // The signed-in user and the shop are independent: load them in parallel
  // (each is a round trip to Supabase / the database).
  const loadDbUser = async () => {
    const account = await getAdminUser()
    if (!account?.user) return { account, dbUser: null }
    const dbUser = await prisma.user.findUnique({
      where: { id: account.user.id },
      select: { name: true, phone: true, email: true }
    })
    return { account, dbUser }
  }

  const [{ account, dbUser }, shop] = await Promise.all([
    loadDbUser(),
    prisma.shop.findFirst({
      where: { slug },
      include: {
        services: {
          where: { isHidden: false },
          orderBy: { price: "asc" },
          include: { categories: true }
        },
        memberships: {
          where: { role: { in: ["STAFF", "OWNER"] }, isActive: true },
          include: {
            user: {
              select: {
                id: true,
                name: true,
                staffServices: {
                  where: { shop: { slug } },
                  select: { id: true }
                }
              }
            }
          }
        },
        // All schedules, evaluated dynamically on the client
        schedules: { select: { dayOfWeek: true, closeTime: true, isOpen: true } },
      }
    }),
  ])

  const user = dbUser ? {
    name: dbUser.name || account?.user?.email,
    phone: dbUser.phone || null,
    email: dbUser.email
  } : null

  if (!shop) {
    notFound()
  }

  // Staff days off, plus the appointment being rescheduled (if any)
  const [staffDaysOff, existingApp] = await Promise.all([
    getStaffDaysOff(shop.id),
    initialRescheduleId
      ? prisma.appointment.findUnique({
          where: { id: initialRescheduleId, shopId: shop.id },
          include: { services: { select: { id: true } } }
        })
      : null,
  ])
  const rescheduleData = existingApp
    ? { serviceIds: existingApp.services.map(s => s.id), staffId: existingApp.staffId || null }
    : null

  const services = shop.services.map(s => ({
    id: s.id,
    name: s.name,
    price: s.price,
    duration: s.duration,
    description: s.description,
    categories: s.categories.map(c => c.name),
  }))

  const staff = shop.memberships.map(m => ({
    id: m.user.id,
    name: m.user.name || "Sin nombre",
    serviceIds: m.user.staffServices?.map(s => s.id) || [],
  }))

  const mappedSchedules = shop.schedules.map(s => ({
    dayOfWeek: s.dayOfWeek,
    closeTime: s.closeTime,
    isOpen: s.isOpen
  }))

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <ShopNavbar 
        shop={shop} 
        user={user} 
        role={getShopRole(account, slug)} 
        showScheduleButton={false} 
      />

      <main className="flex-1 pb-20">
        <div className="mx-auto max-w-5xl px-4 pt-6">
          <Link
            href={`/`}
            className="group inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-primary transition-colors mb-6"
          >
            <ChevronLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
            Volver al inicio
          </Link>

          <div className="mx-auto max-w-lg">
            <BookingFlow
              shopId={shop.id}
              shopName={shop.name}
              shopSlug={shop.slug}
              businessType={shop.businessType}
              whatsappPhone={shop.whatsappPhone}
              services={services}
              staff={staff}
              initialClientName={user?.name ?? undefined}
              initialClientPhone={user?.phone ?? undefined}
              initialClientEmail={user?.email ?? undefined}
              hideHeader={true}
              shopSchedules={mappedSchedules}
              staffDaysOff={staffDaysOff}
              initialServiceId={initialServiceId}
              rescheduleId={initialRescheduleId}
              initialSelectedServices={rescheduleData?.serviceIds}
              initialSelectedStaffId={rescheduleData?.staffId}
              isLoggedIn={!!user}
            />
          </div>
        </div>
      </main>
    </div>
  )
}
