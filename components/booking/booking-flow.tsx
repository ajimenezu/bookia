"use client"

import { useState, useTransition, useEffect, useCallback, useMemo, useRef } from "react"

import { CheckCircle2, Sparkles } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { cn } from "@/lib/utils"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { fetchAvailableSlots, createBooking } from "@/app/schedule/actions"
import { BusinessType, getTerminology } from "@/lib/dictionaries"
import { getBusinessIcon } from "@/lib/business-icons"
import { convertTo12h } from "@/lib/date-utils"
import { getPlatformUrl } from "@/lib/domain"
import { validateBookingContact, hasBookingContactErrors } from "@/lib/booking-contact"

// Step Components
import { ServiceStep } from "./steps/service-step"
import { StaffStep } from "./steps/staff-step"
import { DateStep } from "./steps/date-step"
import { TimeStep } from "./steps/time-step"
import { InfoStep } from "./steps/info-step"
import { BusinessTypeIcon } from "@/components/icons/business-type-icon"
import { formatPrice, formatDuration } from "@/lib/format"

interface ServiceData {
  id: string
  name: string
  price: number
  duration: number
  description: string | null
  categories?: string[]
}

interface StaffData {
  id: string
  name: string
  serviceIds: string[]
}

interface ClientData {
  id: string
  name: string
  phone: string | null
}

interface BookingFlowProps {
  shopId: string
  shopName: string
  shopSlug: string
  businessType?: BusinessType
  whatsappPhone: string | null
  services: ServiceData[]
  staff: StaffData[]
  initialClientName?: string
  initialClientPhone?: string
  initialClientEmail?: string
  hideHeader?: boolean
  isAdmin?: boolean
  clients?: ClientData[]
  shopSchedules?: {
    dayOfWeek: number
    closeTime: string
    isOpen: boolean
  }[]
  /** Full days off per professional (`YYYY-MM-DD`), from `getStaffDaysOff`. */
  staffDaysOff?: Record<string, string[]>
  initialServiceId?: string
  rescheduleId?: string
  initialSelectedServices?: string[]
  initialSelectedStaffId?: string | null
  isLoggedIn?: boolean
  /** Called after the user dismisses the success dialog (admin sheet closes and refreshes). */
  onBooked?: () => void
}

type Step = "service" | "barber" | "date" | "time" | "info"

export function BookingFlow({
  shopId,
  shopName,
  businessType,
  whatsappPhone,
  services,
  staff,
  initialClientName,
  initialClientPhone,
  initialClientEmail,
  hideHeader = false,
  isAdmin = false,
  clients = [],
  shopSchedules = [],
  staffDaysOff = {},
  initialServiceId,
  rescheduleId,
  initialSelectedServices,
  initialSelectedStaffId,
  isLoggedIn = false,
  onBooked
}: BookingFlowProps) {
  const t = getTerminology(businessType)
  const BusinessIcon = getBusinessIcon(businessType)
  const router = useRouter()
  const [selectedServices, setSelectedServices] = useState<string[]>(
    initialSelectedServices || (initialServiceId ? [initialServiceId] : [])
  )
  const [isServiceStepDone, setIsServiceStepDone] = useState(!!initialSelectedServices)
  const [chosenBarber, setSelectedBarber] = useState<string | null>(
    initialSelectedStaffId || (staff.length === 1 ? staff[0].id : null)
  )
  const [selectedDate, setSelectedDate] = useState<Date | undefined>(undefined)
  const [selectedTime, setSelectedTime] = useState<string | null>(null)
  const [clientName, setClientName] = useState(initialClientName || "")
  const [clientPhone, setClientPhone] = useState(initialClientPhone || "")
  const [clientEmail, setClientEmail] = useState(initialClientEmail || "")
  const [clientType, setClientType] = useState<"registered" | "unregistered">(isAdmin ? "registered" : "unregistered")
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null)
  const [clientSearch, setClientSearch] = useState("")
  const [touched, setTouched] = useState({ name: false, phone: false, email: false })
  const [showConfirmation, setShowConfirmation] = useState(false)

  const [availableSlots, setAvailableSlots] = useState<string[]>([])
  const [loadingSlots, setLoadingSlots] = useState(false)
  const [assignedAutoStaff, setAssignedAutoStaff] = useState<{ id: string; name: string } | null>(null)
  const [loadingStaff, setLoadingStaff] = useState(false)
  const [isPending, startTransition] = useTransition()
  const [bookingError, setBookingError] = useState<string | null>(null)

  // Filter staff to only those offering at least one of the selected services
  // Staff with serviceIds.length === 0 ("Ninguno") are excluded
  const filteredStaff = useMemo(() => {
    return selectedServices.length > 0
      ? staff.filter(s => (s.serviceIds || []).length > 0 && selectedServices.some(sid => (s.serviceIds || []).includes(sid)))
      : staff.filter(s => (s.serviceIds || []).length > 0)
  }, [selectedServices, staff])

  const allStaff = useMemo(() => {
    return filteredStaff.length > 1
      ? [{ id: "auto", name: "Asignación automática", serviceIds: [] }, ...filteredStaff]
      : filteredStaff
  }, [filteredStaff])

  // Effective staff selection, derived from the user's choice once services are picked:
  // auto-assign when only one staff member offers the selected services, and drop a choice
  // that no longer offers them.
  const selectedBarber = !isServiceStepDone
    ? chosenBarber
    : filteredStaff.length === 1
      ? filteredStaff[0].id
      : chosenBarber && chosenBarber !== "auto" && !filteredStaff.some(s => s.id === chosenBarber)
        ? null
        : chosenBarber

  const currentStep: Step = !isServiceStepDone
    ? "service"
    : !selectedBarber
      ? "barber"
      : !selectedDate
        ? "date"
        : !selectedTime
          ? "time"
          : "info"

  // The staff step is skipped when only one staff member offers the selected services,
  // so it's left out of the progress indicator too.
  const visibleSteps: Step[] = filteredStaff.length === 1
    ? ["service", "date", "time", "info"]
    : ["service", "barber", "date", "time", "info"]
  const currentStepIndex = Math.max(0, visibleSteps.indexOf(currentStep))

  // 1. Persistence Logic
  const saveBookingState = useCallback((step?: Step) => {
    const state = {
      shopId,
      selectedServices,
      selectedBarber,
      selectedDate: selectedDate?.toISOString(),
      selectedTime,
      step: step || currentStep,
      isServiceStepDone: step === 'barber' || isServiceStepDone,
      createdAt: Date.now()
    }
    localStorage.setItem(`pending_booking_${shopId}`, JSON.stringify(state))
  }, [shopId, selectedServices, selectedBarber, selectedDate, selectedTime, currentStep, isServiceStepDone])

  const clearBookingState = useCallback(() => {
    localStorage.removeItem(`pending_booking_${shopId}`)
  }, [shopId])

  // Restore state on mount. This must run after hydration (localStorage doesn't exist on the
  // server), so it is a genuine sync from an external system and stays an effect.
  const restoredRef = useRef(false)
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (restoredRef.current) return
    restoredRef.current = true
    const saved = localStorage.getItem(`pending_booking_${shopId}`)
    if (saved) {
      try {
        const state = JSON.parse(saved)
        const expirationTime = 15 * 60 * 1000
        const isExpired = !state.createdAt || (Date.now() - state.createdAt > expirationTime)

        if (isExpired) {
          localStorage.removeItem(`pending_booking_${shopId}`)
          return
        }

        if (state.selectedServices) {
          const restored = state.selectedServices as string[]
          if (initialServiceId && !restored.includes(initialServiceId)) {
            setSelectedServices([...restored, initialServiceId])
          } else {
            setSelectedServices(restored)
          }
        }

        if (initialServiceId) {
          setIsServiceStepDone(false)
        } else if (state.isServiceStepDone) {
          setIsServiceStepDone(true)
        }

        if (state.selectedBarber) setSelectedBarber(state.selectedBarber)
        if (state.selectedDate) setSelectedDate(new Date(state.selectedDate))
        if (state.selectedTime) setSelectedTime(state.selectedTime)
      } catch (e) {
        console.error("Failed to restore booking state", e)
        localStorage.removeItem(`pending_booking_${shopId}`)
      }
    }
  }, [shopId, initialServiceId])
  /* eslint-enable react-hooks/set-state-in-effect */

  const handleAuthRedirect = (type: 'login' | 'register') => {
    saveBookingState()
    const path = type === 'login' ? 'login' : 'register'
    router.push(`/${path}`)
  }

  const handleDateSelect = async (date: Date | undefined) => {
    setSelectedDate(date)
    setSelectedTime(null)

    if (date && selectedBarber) {
      setLoadingSlots(true)
      try {
        const dateStr = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
        const slots = await fetchAvailableSlots(shopId, selectedBarber, dateStr, {
          serviceIds: selectedServices,
          excludeAppointmentId: rescheduleId,
        })
        setAvailableSlots(slots)
      } catch {
        setAvailableSlots([])
      } finally {
        setLoadingSlots(false)
      }
    }
  }

  const handleConfirm = () => {
    const isExistingClientAdminBooking = isAdmin && clientType === "registered"
    if (isExistingClientAdminBooking && !selectedClientId) return
    const contactErrors = validateBookingContact({
      name: clientName,
      phone: clientPhone,
      email: clientEmail,
      requirePhone: !isExistingClientAdminBooking,
    })
    if (isExistingClientAdminBooking) delete contactErrors.phone
    if (hasBookingContactErrors(contactErrors) || selectedServices.length === 0 || !selectedBarber || !selectedDate || !selectedTime) return

    setBookingError(null)
    startTransition(async () => {
      const dateStr = `${selectedDate.getFullYear()}-${String(selectedDate.getMonth() + 1).padStart(2, '0')}-${String(selectedDate.getDate()).padStart(2, '0')}`
      const result = await createBooking({
        shopId,
        serviceIds: selectedServices,
        staffId: selectedBarber === "auto" && assignedAutoStaff ? assignedAutoStaff.id : selectedBarber,
        date: dateStr,
        time: selectedTime,
        customerName: clientName.trim(),
        customerPhone: clientPhone.trim() || undefined,
        customerEmail: clientEmail.trim() || undefined,
        rescheduleId,
        ...(isAdmin ? { isAdminBooking: true, customerId: clientType === 'registered' ? selectedClientId || undefined : undefined } : {})
      })

      if (result.success) {
        setShowConfirmation(true)
        clearBookingState()
      } else {
        setBookingError(result.error || "Error al crear la reserva")
      }
    })
  }

  const handleReset = () => {
    setSelectedServices([])
    setIsServiceStepDone(false)
    setSelectedBarber(staff.length === 1 ? staff[0].id : null)
    setSelectedDate(undefined)
    setSelectedTime(null)
    setClientName(initialClientName || "")
    setClientPhone(initialClientPhone || "")
    setClientEmail(initialClientEmail || "")
    setTouched({ name: false, phone: false, email: false })
    setShowConfirmation(false)
    setBookingError(null)
    setAvailableSlots([])
    setAssignedAutoStaff(null)
    clearBookingState()

    if (onBooked) {
      onBooked()
    } else if (!isAdmin) {
      if (isLoggedIn) {
        router.push(`/profile`)
      } else {
        router.push(`/`)
      }
    }
  }

  const selectedServicesDetails = services.filter((s) => selectedServices.includes(s.id))
  const totalPrice = selectedServicesDetails.reduce((sum, s) => sum + s.price, 0)
  const totalDuration = selectedServicesDetails.reduce((sum, s) => sum + s.duration, 0)
  const barber = allStaff.find((b) => b.id === selectedBarber)

  return (
    <div className={cn(!hideHeader && "min-h-screen bg-background")}>
      {!hideHeader && (
        <header className="sticky top-0 z-50 border-b border-border bg-card/80 backdrop-blur-lg">
          <div className="mx-auto flex h-16 max-w-lg items-center justify-between px-6">
            <Link href="/" className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-lg shadow-primary/20">
                <BusinessTypeIcon businessType={businessType} className="h-4.5 w-4.5" />
              </div>
              <span className="text-xl font-black text-foreground tracking-tight">BookIA</span>
            </Link>

            {initialClientName && (
              <div className="flex items-center gap-2.5 bg-muted/20 px-3 py-1.5 rounded-full border border-border/40">
                <span className="text-xs font-bold text-muted-foreground hidden sm:inline">
                  {initialClientName.split(' ')[0]}
                </span>
                <div className="h-6 w-6 rounded-full bg-primary text-primary-foreground flex items-center justify-center font-black text-[10px] shadow-sm">
                  {initialClientName.charAt(0)}
                </div>
              </div>
            )}
          </div>
        </header>
      )}

      <main className={cn(
        "w-full min-w-0",
        isAdmin ? "py-6" : "mx-auto max-w-lg py-10"
      )}>
        {/* Shop name */}
        <div className={cn("text-center space-y-2 px-4 sm:px-6", isAdmin ? "mb-6" : "mb-10")}>
          <h1 className="text-3xl font-black text-foreground tracking-tight">{shopName}</h1>
          {rescheduleId ? (
            <p className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 border border-primary/20 text-primary font-black text-[10px] uppercase tracking-widest">
              Reagendando cita
            </p>
          ) : (
            <p className="text-muted-foreground font-medium text-sm">Agenda tu {t.appointment.toLowerCase()} en segundos</p>
          )}
        </div>

        {/* Progress */}
        <div className={cn("flex items-center justify-center gap-3 px-4 sm:px-6", isAdmin ? "mb-8" : "mb-12")}>
          <span className="sr-only">Paso {currentStepIndex + 1} de {visibleSteps.length}</span>
          {visibleSteps.map((step, index) => (
            <div
              key={step}
              aria-hidden="true"
              className={cn(
                "h-2 rounded-full transition-all duration-500 shadow-inner",
                index === currentStepIndex ? "w-12 bg-primary" : index < currentStepIndex ? "w-6 bg-primary/40" : "w-6 bg-secondary"
              )}
            />
          ))}
        </div>

        {/* Steps */}
        {currentStep === "service" && (
          <ServiceStep
            services={services}
            selectedServices={selectedServices}
            setSelectedServices={setSelectedServices}
            setIsServiceStepDone={setIsServiceStepDone}
            t={t}
            BusinessIcon={BusinessIcon}
            formatPrice={formatPrice}
            formatDuration={formatDuration}
            totalPrice={totalPrice}
            isAdmin={isAdmin}
            initialClientName={initialClientName}
            handleAuthRedirect={handleAuthRedirect}
            whatsappPhone={whatsappPhone}
          />
        )}

        {currentStep === "barber" && (
          <StaffStep
            allStaff={allStaff}
            selectedBarber={selectedBarber}
            setSelectedBarber={setSelectedBarber}
            setIsServiceStepDone={setIsServiceStepDone}
            t={t}
          />
        )}

        {currentStep === "date" && (
          <DateStep
            selectedDate={selectedDate}
            handleDateSelect={handleDateSelect}
            shopSchedules={shopSchedules}
            staffDaysOff={staffDaysOff}
            selectedBarber={selectedBarber}
            staff={filteredStaff}
            setIsServiceStepDone={setIsServiceStepDone}
            setSelectedBarber={setSelectedBarber}
            setSelectedDate={setSelectedDate}
            setAvailableSlots={setAvailableSlots}
          />
        )}

        {currentStep === "time" && (
          <TimeStep
            selectedDate={selectedDate}
            loadingSlots={loadingSlots}
            availableSlots={availableSlots}
            selectedTime={selectedTime}
            setSelectedTime={setSelectedTime}
            selectedBarber={selectedBarber}
            shopId={shopId}
            selectedServices={selectedServices}
            rescheduleId={rescheduleId}
            setAssignedAutoStaff={setAssignedAutoStaff}
            setLoadingStaff={setLoadingStaff}
            setBookingError={setBookingError}
            setSelectedDate={setSelectedDate}
            setAvailableSlots={setAvailableSlots}
            t={t}
          />
        )}

        {currentStep === "info" && (
          <InfoStep
            shopId={shopId}
            initialClientName={initialClientName}
            loadingStaff={loadingStaff}
            t={t}
            selectedServicesDetails={selectedServicesDetails}
            formatPrice={formatPrice}
            formatDuration={formatDuration}
            selectedDate={selectedDate}
            selectedTime={selectedTime}
            selectedBarber={selectedBarber}
            assignedAutoStaff={assignedAutoStaff}
            barber={barber}
            totalDuration={totalDuration}
            totalPrice={totalPrice}
            isAdmin={isAdmin}
            isReschedule={!!rescheduleId}
            clientType={clientType}
            setClientType={setClientType}
            setSelectedClientId={setSelectedClientId}
            setClientName={setClientName}
            setClientPhone={setClientPhone}
            clients={clients}
            clientSearch={clientSearch}
            setClientSearch={setClientSearch}
            selectedClientId={selectedClientId}
            clientName={clientName}
            clientPhone={clientPhone}
            clientEmail={clientEmail}
            setClientEmail={setClientEmail}
            touched={touched}
            setTouched={setTouched}
            bookingError={bookingError}
            handleConfirm={handleConfirm}
            setSelectedTime={setSelectedTime}
            isPending={isPending}
            handleAuthRedirect={handleAuthRedirect}
          />
        )}

        <div className="mt-12 flex items-center justify-center gap-1.5 text-xs font-medium text-muted-foreground/60">
          <Sparkles className="h-3.5 w-3.5 text-primary/70" />
          <span>Reserva rápida y segura con</span>
          <a href={getPlatformUrl()} className="font-black text-foreground hover:text-primary transition-colors">
            Bookia
          </a>
        </div>
      </main>

      {/* Success Dialog */}
      <Dialog open={showConfirmation} onOpenChange={(open) => { if (!open) handleReset() }}>
        <DialogContent className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[90%] max-w-md bg-card border-border shadow-2xl rounded-[2.5rem] p-8 sm:p-12 overflow-hidden animate-in zoom-in duration-500">
          <div className="absolute top-0 left-0 w-full h-2 bg-gradient-to-r from-primary/40 via-primary to-primary/40" />
          <DialogHeader className="items-center space-y-6">
            <div className="relative">
              <div className="absolute inset-0 bg-success/20 blur-3xl rounded-full scale-150 animate-pulse" />
              <div className="relative mx-auto flex h-24 w-24 items-center justify-center rounded-[2rem] bg-success/15 border border-success/20 shadow-inner">
                <CheckCircle2 className="h-12 w-12 text-success animate-bounce duration-1000" />
              </div>
            </div>
            <div className="space-y-2">
              <DialogTitle className="text-3xl font-black text-card-foreground tracking-tight">¡Todo listo!</DialogTitle>
              <DialogDescription className="text-muted-foreground font-medium text-lg">
                {rescheduleId ? "Tu cita ha sido reagendada con éxito" : "Tu cita ha sido agendada con éxito"}
              </DialogDescription>
            </div>
          </DialogHeader>
          <div className="mt-10 rounded-3xl bg-secondary/30 border border-border/60 p-6 space-y-4 shadow-inner">
            <div className="flex justify-between items-center text-sm">
              <span className="text-muted-foreground font-bold uppercase tracking-widest text-[10px]">Servicios</span>
              <span className="font-black text-foreground">{selectedServicesDetails.map(s => s.name).join(', ')}</span>
            </div>
            <div className="flex justify-between items-center text-sm">
              <span className="text-muted-foreground font-bold uppercase tracking-widest text-[10px]">Fecha y Hora</span>
              <span className="font-black text-primary text-lg">
                {selectedDate ? `${selectedDate.getDate()} de ${selectedDate.toLocaleDateString("es-ES", { month: "long" }).replace(/^[a-z]/, c => c.toUpperCase())}` : ""}, {selectedTime ? convertTo12h(selectedTime).toLowerCase() : ""}
              </span>
            </div>
          </div>
          <div className="mt-8 flex flex-col gap-3">
            <Button onClick={handleReset} className="h-14 w-full rounded-2xl text-base font-black uppercase tracking-widest shadow-lg shadow-primary/20 hover:-translate-y-1 transition-all">
              Listo, gracias
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

