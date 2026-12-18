import { getTerminology } from "@/lib/dictionaries"
import prisma from "@/lib/prisma"
import { Role, AppointmentStatus } from "@prisma/client"
import { StaffMemberCard } from "./staff-member-card"
import type { BusinessType } from "@/lib/dictionaries"
import type { Prisma } from "@prisma/client"
import { TIME_OFF_ORDER, TIME_OFF_PAGE_SIZE } from "@/lib/time-off"

interface StaffContentProps {
  shopId: string
  role: string
  currentUserId: string
  isSuperAdmin: boolean
  businessType: BusinessType
}

export async function StaffContent({ shopId, role, currentUserId, isSuperAdmin, businessType }: StaffContentProps) {

  // Always scoped to one shop (the page passes the subdomain's shop id, also for super admins).
  const whereClause: Prisma.ShopMemberWhereInput = {
    shopId,
    role: { in: [Role.OWNER, Role.STAFF] }
  }

  const now = new Date()
  const todayStart = new Date(now)
  todayStart.setHours(0, 0, 0, 0)
  const todayEnd = new Date(now)
  todayEnd.setHours(23, 59, 59, 999)

  const diffToMonday = now.getDay() === 0 ? -6 : 1 - now.getDay()
  const weekStart = new Date(now)
  weekStart.setDate(now.getDate() + diffToMonday)
  weekStart.setHours(0, 0, 0, 0)
  const weekEnd = new Date(weekStart)
  weekEnd.setDate(weekStart.getDate() + 6)
  weekEnd.setHours(23, 59, 59, 999)

  const shopSchedules = await prisma.shopSchedule.findMany({
    where: { shopId },
    select: { dayOfWeek: true, openTime: true, closeTime: true, isOpen: true }
  })

  const rawMembers = await prisma.shopMember.findMany({
    where: whereClause,
    include: {
      user: {
        include: {
          appointmentsAsStaff: {
            where: {
              shopId,
              status: { in: [AppointmentStatus.CONFIRMED, AppointmentStatus.COMPLETED, AppointmentStatus.PENDING] },
              startTime: { gte: weekStart, lte: weekEnd }
            }
          },
          staffSchedules: {
            where: { shopId },
            include: {
              breaks: true
            }
          },
          // First page of the history only (+1 to know if there's more); the dialog loads the rest.
          staffTimeOff: {
            where: { shopId },
            orderBy: TIME_OFF_ORDER,
            take: TIME_OFF_PAGE_SIZE + 1
          }
        }
      }
    },
    orderBy: {
      role: 'asc'
    }
  })


  const isOwner = role === Role.OWNER || isSuperAdmin
  const t = getTerminology(businessType)

  return (
    <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
      {rawMembers.map((member) => {
        const user = member.user
        const name = user.name || user.email.split("@")[0]
        const initials = name
          .split(" ")
          .filter(Boolean)
          .slice(0, 2)
          .map((n: string) => n[0])
          .join("")
          .toUpperCase()
        
        const appointments = user.appointmentsAsStaff || []
        let todayAppointments = 0,
          weekAppointments = 0

        for (const appt of appointments) {
          const time = appt.startTime.getTime()
          if (time >= todayStart.getTime() && time <= todayEnd.getTime()) todayAppointments++
          if (time >= weekStart.getTime() && time <= weekEnd.getTime()) weekAppointments++
        }

        let specialty = t.client
        if (member.role === Role.OWNER) specialty = "Propietario / Gerente"
        else if (member.role === Role.STAFF) specialty = "Personal"
        else if (member.role === Role.SUPER_ADMIN) specialty = "Administrador"

        return (
          <StaffMemberCard
            key={member.id}
            shopId={shopId}
            staffId={user.id}
            isOwner={isOwner}
            currentUserRole={role as Role}
            currentUserId={currentUserId}
            isSuperAdmin={isSuperAdmin}
            businessType={businessType}
            schedules={user.staffSchedules}
            shopSchedules={shopSchedules}
            timeOff={user.staffTimeOff}
            terminology={t}
            stats={{
              name,
              initials,
              specialty,
              status: member.isActive ? "Activo" : "Inactivo",
              isActive: member.isActive,
              todayAppointments,
              weekAppointments,
            }}
          />
        )
      })}
      {rawMembers.length === 0 && (
        <div className="col-span-full py-12 text-center text-muted-foreground bg-muted/20 rounded-xl border border-dashed border-border">
          No se encontraron {t.staffPlural.toLowerCase()}.
        </div>
      )}
    </div>
  )
}
