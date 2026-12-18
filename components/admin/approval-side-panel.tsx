"use client"

import { useMemo, useState, useSyncExternalStore, useTransition } from "react"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Check, Calendar, Clock, AlertCircle, Info, User, XCircle } from "lucide-react"
import { cn, getErrorMessage } from "@/lib/utils"
import { processRequest, markAppointmentAsNotified, markAllAppointmentsAsNotified, type PendingRequests } from "@/app/[slug]/admin/staff/actions"
import { toast } from "sonner"
import { Separator } from "@/components/ui/separator"
import { formatDateCR } from "@/lib/format"
import { timeOffLabel } from "@/lib/time-off"



/** Notified lists are optional: the sidebar starts with an empty placeholder before data loads. */
export type PanelRequests = Pick<PendingRequests, "schedules" | "timeOff" | "appointments"> &
  Partial<Pick<PendingRequests, "myNotifiedSchedules" | "myNotifiedTimeOff">>

interface ApprovalSidePanelProps {
  shopId: string
  open: boolean
  onOpenChange: (open: boolean) => void
  initialRequests: PanelRequests
  onRequestsChange?: (requests: PanelRequests) => void
}

const DISMISSED_KEY = "dismissedPermissions"
const DISMISSED_EVENT = "dismissed-permissions-change"

/** Permission notices the user already acknowledged, persisted in localStorage. */
function subscribeDismissed(onChange: () => void) {
  window.addEventListener("storage", onChange)
  window.addEventListener(DISMISSED_EVENT, onChange)
  return () => {
    window.removeEventListener("storage", onChange)
    window.removeEventListener(DISMISSED_EVENT, onChange)
  }
}
const getDismissedSnapshot = () => localStorage.getItem(DISMISSED_KEY) ?? "[]"
const getDismissedServerSnapshot = () => "[]"

function parseDismissed(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : []
  } catch {
    return []
  }
}

export function ApprovalSidePanel({
  shopId,
  open,
  onOpenChange,
  initialRequests,
  onRequestsChange
}: ApprovalSidePanelProps) {
  const [isPending, startTransition] = useTransition()
  const [storedRequests, setRequests] = useState(initialRequests)

  // Reset local edits when the server sends a new list
  const [prevInitialRequests, setPrevInitialRequests] = useState(initialRequests)
  if (prevInitialRequests !== initialRequests) {
    setPrevInitialRequests(initialRequests)
    setRequests(initialRequests)
  }

  const dismissedRaw = useSyncExternalStore(subscribeDismissed, getDismissedSnapshot, getDismissedServerSnapshot)
  const requests = useMemo(() => {
    const dismissed = parseDismissed(dismissedRaw)
    return {
      ...storedRequests,
      myNotifiedSchedules: storedRequests.myNotifiedSchedules?.filter(s => !dismissed.includes(s.id)),
      myNotifiedTimeOff: storedRequests.myNotifiedTimeOff?.filter(to => !dismissed.includes(to.id))
    }
  }, [storedRequests, dismissedRaw])

  const handleAction = (type: "SCHEDULE" | "TIMEOFF", id: string, action: "APPROVE" | "REJECT") => {
    startTransition(async () => {
      try {
        await processRequest(shopId, type, id, action)
        toast.success(action === "APPROVE" ? "Solicitud aprobada" : "Solicitud rechazada")
        
        // Optimistic UI update
        if (type === "SCHEDULE") {
          const updated = { ...requests, schedules: requests.schedules.filter(s => s.id !== id) }
          setRequests(updated)
          onRequestsChange?.(updated)
        } else {
          const updated = { ...requests, timeOff: requests.timeOff.filter(s => s.id !== id) }
          setRequests(updated)
          onRequestsChange?.(updated)
        }
      } catch (e) {
        toast.error(getErrorMessage(e))
      }
    })
  }

  const handleAcknowledgePermission = (type: "SCHEDULE" | "TIMEOFF", id: string) => {
    try {
      const dismissed = parseDismissed(getDismissedSnapshot())
      if (!dismissed.includes(id)) {
        dismissed.push(id)
        localStorage.setItem(DISMISSED_KEY, JSON.stringify(dismissed))
        window.dispatchEvent(new Event(DISMISSED_EVENT))
      }
      
      if (type === "SCHEDULE") {
        const updated = { ...requests, myNotifiedSchedules: requests.myNotifiedSchedules?.filter((s) => s.id !== id) }
        setRequests(updated)
        onRequestsChange?.(updated)
      } else {
        const updated = { ...requests, myNotifiedTimeOff: requests.myNotifiedTimeOff?.filter((s) => s.id !== id) }
        setRequests(updated)
        onRequestsChange?.(updated)
      }
    } catch (e) {
      toast.error(getErrorMessage(e))
    }
  }

  const handleAcknowledgeAppointment = (id: string) => {
    startTransition(async () => {
      try {
        await markAppointmentAsNotified(id, shopId)
        toast.success("Cita reconocida")
        const updated = { ...requests, appointments: requests.appointments.filter(a => a.id !== id) }
        setRequests(updated)
        onRequestsChange?.(updated)
      } catch (e) {
        toast.error(getErrorMessage(e))
      }
    })
  }

  const handleMarkAllAsRead = () => {
    const previousAppointments = requests.appointments
    
    // Optimistic UI update: Clear immediately
    const updated = { ...requests, appointments: [] }
    setRequests(updated)
    onRequestsChange?.(updated)
    
    startTransition(async () => {
      try {
        await markAllAppointmentsAsNotified(shopId)
        toast.success("Todas las citas marcadas como leídas")
      } catch (e) {
        toast.error("Error al marcar citas: " + getErrorMessage(e))
        // Rollback on error
        setRequests(prev => ({ ...prev, appointments: previousAppointments }))
      }
    })
  }

  const hasRequests = requests.schedules.length > 0 || requests.timeOff.length > 0 || requests.appointments.length > 0 || (requests.myNotifiedSchedules && requests.myNotifiedSchedules.length > 0) || (requests.myNotifiedTimeOff && requests.myNotifiedTimeOff.length > 0)

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-md p-0 flex flex-col">
        <SheetHeader className="p-6 border-b">
          <SheetTitle className="flex items-center gap-2">
            <AlertCircle className="h-5 w-5 text-primary" />
            Solicitudes Pendientes
          </SheetTitle>
          <SheetDescription>
            Revisa y aprueba los cambios de horario y ausencias de tu equipo.
          </SheetDescription>
        </SheetHeader>

        <ScrollArea className="flex-1 overflow-y-auto">
          <div className="p-6">
            {!hasRequests ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <div className="h-12 w-12 rounded-full bg-muted flex items-center justify-center mb-4 text-muted-foreground">
                <Check className="h-6 w-6" />
              </div>
              <p className="font-medium text-muted-foreground">No hay solicitudes pendientes</p>
              <p className="text-xs text-muted-foreground/60 mt-1">¡Tu equipo está al día!</p>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Staff Notifications */}
              {requests.myNotifiedSchedules && requests.myNotifiedSchedules.length > 0 && (
                <div className="space-y-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
                    <Check className="h-3 w-3" /> Estado de tus Horarios
                  </h3>
                  {requests.myNotifiedSchedules.map((s) => (
                    <div key={s.id} className="rounded-xl border border-border bg-card p-4 space-y-3 shadow-sm">
                      <div className="flex items-center gap-3">
                        <div className={cn(
                          "h-8 w-8 rounded-full flex items-center justify-center text-xs font-bold",
                          s.status === "REJECTED" ? "bg-destructive/10 text-destructive" : "bg-success/10 text-success"
                        )}>
                          {s.status === "REJECTED" ? <XCircle className="h-4 w-4" /> : <Check className="h-4 w-4" />}
                        </div>
                        <div>
                          <p className="text-sm font-bold">Horario {getDayName(s.dayOfWeek)}</p>
                          <span className={cn(
                            "text-[9px] font-black px-1.5 py-0.5 rounded-full uppercase tracking-tighter",
                            s.status === "REJECTED" ? "bg-destructive text-destructive-foreground" : "bg-success text-success-foreground"
                          )}>
                            {s.status === "REJECTED" ? "Rechazado" : "Aprobado"}
                          </span>
                        </div>
                      </div>
                      <Button 
                        size="sm" 
                        variant="outline"
                        className="w-full h-8"
                        onClick={() => handleAcknowledgePermission("SCHEDULE", s.id)}
                        disabled={isPending}
                      >
                        Entendido
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              {(requests.myNotifiedSchedules?.length ? true : false) && (requests.myNotifiedTimeOff?.length ? true : false) && <Separator />}

              {requests.myNotifiedTimeOff && requests.myNotifiedTimeOff.length > 0 && (
                <div className="space-y-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
                    <Check className="h-3 w-3" /> Estado de tus Permisos
                  </h3>
                  {requests.myNotifiedTimeOff.map((to) => (
                    <div key={to.id} className="rounded-xl border border-border bg-card p-4 space-y-3 shadow-sm">
                      <div className="flex items-center gap-3">
                        <div className={cn(
                          "h-8 w-8 rounded-full flex items-center justify-center text-xs font-bold",
                          to.status === "REJECTED" ? "bg-destructive/10 text-destructive" : "bg-success/10 text-success"
                        )}>
                          {to.status === "REJECTED" ? <XCircle className="h-4 w-4" /> : <Check className="h-4 w-4" />}
                        </div>
                        <div>
                          <p className="text-sm font-bold">{timeOffLabel(to.type)}</p>
                          <span className={cn(
                            "text-[9px] font-black px-1.5 py-0.5 rounded-full uppercase tracking-tighter",
                            to.status === "REJECTED" ? "bg-destructive text-destructive-foreground" : "bg-success text-success-foreground"
                          )}>
                            {to.status === "REJECTED" ? "Rechazado" : "Aprobado"}
                          </span>
                        </div>
                      </div>
                      <div className="text-sm bg-muted/30 rounded-lg p-2 border border-border/50">
                        <p className="font-semibold text-xs flex items-center gap-1.5">
                          <Calendar className="h-3 w-3 text-primary" />
                          {formatDateCR(to.startDate)} al {formatDateCR(to.endDate)}
                        </p>
                      </div>
                      <Button 
                        size="sm" 
                        variant="outline"
                        className="w-full h-8"
                        onClick={() => handleAcknowledgePermission("TIMEOFF", to.id)}
                        disabled={isPending}
                      >
                        Entendido
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              {((requests.myNotifiedSchedules?.length || requests.myNotifiedTimeOff?.length) && (requests.schedules.length > 0 || requests.timeOff.length > 0 || requests.appointments.length > 0)) ? <Separator /> : null}

              {/* Schedules */}
              {requests.schedules.length > 0 && (
                <div className="space-y-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
                    <Clock className="h-3 w-3" /> Horarios Semanales
                  </h3>
                  {requests.schedules.map((s) => (
                    <div key={s.id} className="rounded-xl border border-border bg-card p-4 space-y-3 shadow-sm">
                      <div className="flex items-center gap-3">
                        <div className="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center text-primary text-xs font-bold">
                          {s.staff.name?.charAt(0) || "U"}
                        </div>
                        <div>
                          <p className="text-sm font-bold">{s.staff.name}</p>
                          <p className="text-[10px] text-muted-foreground font-medium uppercase">{getDayName(s.dayOfWeek)}</p>
                        </div>
                      </div>
                      <div className="text-sm bg-muted/30 rounded-lg p-2 border border-border/50">
                        <p className="flex items-center justify-between">
                          <span className="text-muted-foreground">Horario:</span>
                          <span className="font-semibold">{s.isOpen ? `${s.openTime} - ${s.closeTime}` : "Cerrado"}</span>
                        </p>
                        {s.breaks.length > 0 && (
                          <div className="mt-1 pt-1 border-t border-border/30">
                            <p className="text-[10px] text-muted-foreground mb-1 font-bold">Descansos:</p>
                            {s.breaks.map((b, bi) => (
                              <p key={bi} className="text-[11px] font-medium flex items-center gap-1">
                                • {b.startTime} - {b.endTime}
                              </p>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="flex gap-2">
                        <Button 
                          size="sm" 
                          className="flex-1 h-8 bg-success hover:bg-success/90 text-white font-bold" 
                          onClick={() => handleAction("SCHEDULE", s.id, "APPROVE")}
                          disabled={isPending}
                        >
                          Aprobar
                        </Button>
                        <Button 
                          size="sm" 
                          variant="outline" 
                          className="flex-1 h-8 text-destructive border-destructive/20 hover:bg-destructive/10" 
                          onClick={() => handleAction("SCHEDULE", s.id, "REJECT")}
                          disabled={isPending}
                        >
                          Rechazar
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {requests.schedules.length > 0 && requests.timeOff.length > 0 && <Separator />}

              {/* Time Off */}
              {requests.timeOff.length > 0 && (
                <div className="space-y-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
                    <Calendar className="h-3 w-3" /> Ausencias y Vacaciones
                  </h3>
                  {requests.timeOff.map((to) => (
                    <div key={to.id} className="rounded-xl border border-border bg-card p-4 space-y-3 shadow-sm">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <div className="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center text-primary text-xs font-bold">
                            {to.staff.name?.charAt(0) || "U"}
                          </div>
                          <div>
                            <p className="text-sm font-bold">{to.staff.name}</p>
                            <p className="text-[10px] text-muted-foreground font-medium uppercase">{timeOffLabel(to.type)}</p>
                          </div>
                        </div>
                      </div>
                      <div className="text-sm bg-muted/30 rounded-lg p-2 border border-border/50">
                        <p className="font-semibold text-xs flex items-center gap-1.5">
                          <Calendar className="h-3 w-3 text-primary" />
                          {formatDateCR(to.startDate)} al {formatDateCR(to.endDate)}
                        </p>
                        {to.note && (
                          <p className="text-[11px] text-muted-foreground mt-1 italic flex items-center gap-1">
                            <Info className="h-2.5 w-2.5" /> “{to.note}”
                          </p>
                        )}
                      </div>
                      <div className="flex gap-2">
                        <Button 
                          size="sm" 
                          className="flex-1 h-8 bg-success hover:bg-success/90 text-white font-bold" 
                          onClick={() => handleAction("TIMEOFF", to.id, "APPROVE")}
                          disabled={isPending}
                        >
                          Aprobar
                        </Button>
                        <Button 
                          size="sm" 
                          variant="outline" 
                          className="flex-1 h-8 text-destructive border-destructive/20 hover:bg-destructive/10" 
                          onClick={() => handleAction("TIMEOFF", to.id, "REJECT")}
                          disabled={isPending}
                        >
                          Rechazar
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {((requests.schedules.length > 0 || requests.timeOff.length > 0) && requests.appointments.length > 0) && <Separator />}

              {/* Appointments */}
              {requests.appointments.length > 0 && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
                      <Calendar className="h-3 w-3" /> Notificaciones de Citas
                    </h3>
                    <Button 
                      variant="ghost" 
                      size="sm" 
                      className="h-8 px-3 text-xs text-primary hover:text-primary/80 hover:bg-primary/5 font-bold"
                      onClick={handleMarkAllAsRead}
                      disabled={isPending}
                    >
                      Marcar todo como leído
                    </Button>
                  </div>
                  {requests.appointments.map((app) => (
                    <div key={app.id} className="rounded-xl border border-border bg-card p-4 space-y-3 shadow-sm">
                      <div className="flex items-center gap-3">
                        <div className={cn(
                          "h-8 w-8 rounded-full flex items-center justify-center text-xs font-bold",
                          app.status === "CANCELLED" 
                            ? "bg-destructive/10 text-destructive" 
                            : "bg-primary/10 text-primary"
                        )}>
                          {app.status === "CANCELLED" ? <XCircle className="h-4 w-4" /> : <User className="h-4 w-4" />}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-bold">{app.customerName}</p>
                            {app.status === "CANCELLED" && (
                              <span className="text-[9px] font-black bg-destructive text-destructive-foreground px-1.5 py-0.5 rounded-full uppercase tracking-tighter">
                                Cancelada
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] text-muted-foreground font-medium uppercase">
                            {app.services?.map((s) => s.name).join(", ") || "Servicio"}
                          </p>
                        </div>
                      </div>
                      <div className="text-sm bg-muted/30 rounded-lg p-2 border border-border/50">
                        <p className="flex items-center justify-between">
                          <span className="text-muted-foreground">Fecha:</span>
                          <span className="font-semibold">{formatDateCR(app.startTime)}</span>
                        </p>
                        <p className="flex items-center justify-between mt-1">
                          <span className="text-muted-foreground">Hora:</span>
                          <span className="font-semibold">
                            {new Date(app.startTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })}
                          </span>
                        </p>
                      </div>
                      <Button 
                        size="sm" 
                        className={cn(
                          "w-full h-8",
                          app.status === "CANCELLED"
                            ? "bg-muted hover:bg-muted/80 text-muted-foreground"
                            : "bg-primary hover:bg-primary/90 text-primary-foreground"
                        )}
                        onClick={() => handleAcknowledgeAppointment(app.id)}
                        disabled={isPending}
                      >
                        {app.status === "CANCELLED" ? "Entendido (Cita Cancelada)" : "Entendido (Nueva Cita)"}
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </ScrollArea>
      </SheetContent>
    </Sheet>
  )
}

function getDayName(day: number) {
  const days = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"]
  return days[day]
}
