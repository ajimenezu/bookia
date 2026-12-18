"use client"

import { useCallback, useEffect, useRef, useState, useTransition } from "react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogDescription,
  DialogFooter
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Plus, Trash2, Clock, CalendarDays, Loader2, Calendar as CalendarIcon, ChevronDown, AlertTriangle } from "lucide-react"
import { updateStaffSchedule, addStaffTimeOff, deleteStaffTimeOff, getStaffTimeOffPage } from "@/app/[slug]/admin/staff/actions"
import { TIME_OFF_PAGE_SIZE, timeOffLabel } from "@/lib/time-off"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { cn, getErrorMessage } from "@/lib/utils"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Calendar } from "@/components/ui/calendar"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { format } from "date-fns"
import { es } from "date-fns/locale"
import { TimeSelect } from "@/components/ui/time-select"
import type { StaffTimeOff } from "@prisma/client"


function DatePicker({
  date,
  onSelect,
  minDate,
  label
}: {
  date: Date | undefined,
  onSelect: (date: Date | undefined) => void,
  minDate?: Date,
  label?: string
}) {
  return (
    <div className="space-y-2 w-full">
      {label && <Label className="text-xs font-semibold">{label}</Label>}
      <Popover>
        <PopoverTrigger asChild>
          <Button
            variant={"outline"}
            className={cn(
              "w-full justify-start text-left font-normal bg-background/50 backdrop-blur-sm border-border shadow-sm hover:bg-accent/50 transition-colors",
              !date && "text-muted-foreground"
            )}
          >
            <CalendarIcon className="mr-2 h-4 w-4 shrink-0 text-primary" />
            <span className="flex-1 min-w-0 truncate">
              {date ? format(date, "dd MMM yyyy", { locale: es }) : "Seleccionar fecha"}
            </span>
            <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0 border-border bg-popover/95 backdrop-blur-md shadow-2xl" align="start">
          <Calendar
            mode="single"
            selected={date}
            onSelect={onSelect}
            disabled={(d) => (minDate ? d < minDate : false)}
            autoFocus
            locale={es}
          />
        </PopoverContent>
      </Popover>
    </div>
  )
}

interface Break {
  startTime: string
  endTime: string
}

interface DaySchedule {
  dayOfWeek: number
  openTime: string | null
  closeTime: string | null
  isOpen: boolean
  breaks: Break[]
  status?: string
}

/** The shop's business hours for one weekday (Configuración > Horario del Negocio). */
export interface ShopDayHours {
  dayOfWeek: number
  openTime: string
  closeTime: string
  isOpen: boolean
}

interface StaffScheduleDialogProps {
  shopId: string
  staffId: string
  staffName: string
  initialSchedules: DaySchedule[]
  /** Used for days with no saved staff schedule (availability falls back to these). */
  shopSchedules: ShopDayHours[]
  /** First page of the time-off history, newest first; up to `TIME_OFF_PAGE_SIZE + 1` rows. */
  initialTimeOff: StaffTimeOff[]
  isOwner: boolean
}

const SCROLL_AREA = "flex-1 min-h-0 overflow-y-auto space-y-6 pt-4 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:bg-muted-foreground/20 [&::-webkit-scrollbar-thumb]:rounded-full"

const DAYS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"]

export function StaffScheduleDialog({
  shopId,
  staffId,
  staffName,
  initialSchedules,
  shopSchedules,
  initialTimeOff,
  isOwner
}: StaffScheduleDialogProps) {
  const defaultSchedules = DAYS.map((_, i) => {
    const existing = initialSchedules.find(s => s.dayOfWeek === i)
    if (existing) return existing
    // Nothing saved for this day: show what availability actually uses (the shop's hours),
    // not made-up defaults.
    const shopDay = shopSchedules.find(s => s.dayOfWeek === i)
    return shopDay
      ? { dayOfWeek: i, openTime: shopDay.openTime, closeTime: shopDay.closeTime, isOpen: shopDay.isOpen, breaks: [] }
      : { dayOfWeek: i, openTime: "08:00", closeTime: "17:00", isOpen: false, breaks: [] }
  })
  const hasUnsavedDays = DAYS.some((_, i) => !initialSchedules.some(s => s.dayOfWeek === i))
  const hasPendingDays = initialSchedules.some(s => s.status === "PENDING")

  const [schedules, setSchedules] = useState<DaySchedule[]>(defaultSchedules)
  const [isPending, startTransition] = useTransition()
  const [activeTab, setActiveTab] = useState("weekly")

  const isScheduleDirty = JSON.stringify(schedules) !== JSON.stringify(defaultSchedules)

  // Time Off State
  // History, newest first. Pages beyond the first load as the list scrolls.
  const [timeOffList, setTimeOffList] = useState<StaffTimeOff[]>(initialTimeOff.slice(0, TIME_OFF_PAGE_SIZE))
  const [hasMoreTimeOff, setHasMoreTimeOff] = useState(initialTimeOff.length > TIME_OFF_PAGE_SIZE)
  const [isLoadingTimeOff, setIsLoadingTimeOff] = useState(false)
  // Callback refs (state), not useRef: the list only exists while the dialog is open on the
  // "Ausencias" tab, so the observer must be (re)attached whenever these elements mount.
  const [historyEl, setHistoryEl] = useState<HTMLDivElement | null>(null)
  const [historyEndEl, setHistoryEndEl] = useState<HTMLDivElement | null>(null)
  const loadingTimeOffRef = useRef(false)

  const loadMoreTimeOff = useCallback(async () => {
    const last = timeOffList[timeOffList.length - 1]
    if (!last || !hasMoreTimeOff || loadingTimeOffRef.current) return
    loadingTimeOffRef.current = true
    setIsLoadingTimeOff(true)
    try {
      const page = await getStaffTimeOffPage(shopId, staffId, {
        startDate: new Date(last.startDate).toISOString(),
        id: last.id
      })
      setTimeOffList(prev => [...prev, ...page.items.filter(t => !prev.some(p => p.id === t.id))])
      setHasMoreTimeOff(page.hasMore)
    } catch (e) {
      toast.error(getErrorMessage(e, "Error al cargar el historial"))
      setHasMoreTimeOff(false)
    } finally {
      loadingTimeOffRef.current = false
      setIsLoadingTimeOff(false)
    }
  }, [timeOffList, hasMoreTimeOff, shopId, staffId])

  useEffect(() => {
    if (!historyEl || !historyEndEl || !hasMoreTimeOff || isLoadingTimeOff) return
    // Re-created after each page loads, so it fires again if the spinner is still in view.
    const observer = new IntersectionObserver(
      entries => { if (entries[0].isIntersecting) loadMoreTimeOff() },
      { root: historyEl, rootMargin: "80px" }
    )
    observer.observe(historyEndEl)
    return () => observer.disconnect()
  }, [historyEl, historyEndEl, loadMoreTimeOff, hasMoreTimeOff, isLoadingTimeOff])
  const [timeOffData, setTimeOffData] = useState({
    startDate: new Date(),
    endDate: new Date(),
    startTime: "",
    endTime: "",
    isFullDay: true,
    type: "VACATION",
    note: ""
  })
  const [isTimeOffDirty, setIsTimeOffDirty] = useState(false)

  const isValidDate = (d: unknown): d is Date => d instanceof Date && !isNaN(d.getTime())
  const isTimeOffValid =
    isValidDate(timeOffData.startDate) &&
    isValidDate(timeOffData.endDate) &&
    timeOffData.startDate <= timeOffData.endDate &&
    (timeOffData.isFullDay || (timeOffData.startTime.trim() !== "" && timeOffData.endTime.trim() !== ""))

  const handleSaveWeekly = () => {
    startTransition(async () => {
      try {
        await updateStaffSchedule(shopId, staffId, schedules)
        toast.success(isOwner ? "Horario actualizado y aprobado" : "Horario enviado para aprobación")
      } catch (e) {
        toast.error(getErrorMessage(e))
      }
    })
  }

  const handleAddTimeOff = () => {
    startTransition(async () => {
      try {
        const res = await addStaffTimeOff(shopId, staffId, {
          ...timeOffData,
          startDate: timeOffData.startDate.toISOString(),
          endDate: timeOffData.endDate.toISOString(),
          startTime: timeOffData.isFullDay ? null : (timeOffData.startTime || null),
          endTime: timeOffData.isFullDay ? null : (timeOffData.endTime || null)
        })
        if (res?.timeOff) {
          const added = res.timeOff
          setTimeOffList(prev => {
            // Keep newest-first order. If it sorts after everything loaded while older pages
            // remain, leave it out: it arrives with the page it belongs to.
            const isAfter = (a: StaffTimeOff, b: StaffTimeOff) =>
              new Date(a.startDate).getTime() < new Date(b.startDate).getTime() ||
              (new Date(a.startDate).getTime() === new Date(b.startDate).getTime() && a.id < b.id)
            const index = prev.findIndex(t => isAfter(t, added))
            if (index === -1) return hasMoreTimeOff ? prev : [...prev, added]
            return [...prev.slice(0, index), added, ...prev.slice(index)]
          })
        }
        toast.success(isOwner ? "Tiempo libre registrado" : "Solicitud de tiempo libre enviada")
        setIsTimeOffDirty(false)
      } catch (e) {
        toast.error(getErrorMessage(e))
      }
    })
  }

  const handleDeleteTimeOff = (timeOffId: string) => {
    startTransition(async () => {
      try {
        await deleteStaffTimeOff(shopId, timeOffId)
        const deleted = timeOffList.find(t => t.id === timeOffId)
        const remaining = timeOffList.filter(t => t.id !== timeOffId)
        setTimeOffList(remaining)
        // Emptied the loaded rows while older ones remain: fetch the next page right away.
        if (remaining.length === 0 && hasMoreTimeOff && deleted) {
          const page = await getStaffTimeOffPage(shopId, staffId, {
            startDate: new Date(deleted.startDate).toISOString(),
            id: deleted.id
          })
          setTimeOffList(page.items)
          setHasMoreTimeOff(page.hasMore)
        }
        toast.success("Ausencia eliminada y día desbloqueado")
      } catch (e) {
        toast.error(getErrorMessage(e, "Error al eliminar la ausencia"))
      }
    })
  }

  const updateTimeOff = (updates: Partial<typeof timeOffData>) => {
    setTimeOffData(prev => ({ ...prev, ...updates }))
    setIsTimeOffDirty(true)
  }

  const updateDay = (dayIndex: number, data: Partial<DaySchedule>) => {
    setSchedules(prev => prev.map((s, i) => i === dayIndex ? { ...s, ...data } : s))
  }

  const addBreak = (dayIndex: number) => {
    setSchedules(prev => prev.map((s, i) =>
      i === dayIndex
        ? { ...s, breaks: [...s.breaks, { startTime: "12:00", endTime: "13:00" }] }
        : s
    ))
  }

  const removeBreak = (dayIndex: number, breakIndex: number) => {
    setSchedules(prev => prev.map((s, i) =>
      i === dayIndex
        ? { ...s, breaks: s.breaks.filter((_, bi) => bi !== breakIndex) }
        : s
    ))
  }

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-2">
          <Clock className="h-4 w-4" />
          Configurar Horario
        </Button>
      </DialogTrigger>
      <DialogContent 
        onInteractOutside={(e) => e.preventDefault()}
        className="max-w-2xl max-h-[90vh] flex flex-col overflow-hidden p-0 gap-0 border-border bg-background shadow-2xl"
      >
        <div className="shrink-0 p-6 sm:p-10 pb-0">
          <DialogHeader>
            <DialogTitle>Horario de {staffName}</DialogTitle>
            <DialogDescription>
              Configura tus horas de trabajo, descansos y vacaciones.
              {!isOwner && " Los cambios requieren la aprobación del propietario."}
            </DialogDescription>
          </DialogHeader>
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="mt-4 flex-1 flex flex-col min-h-0">
          <div className="px-6 sm:px-10">
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="weekly">Horario Semanal</TabsTrigger>
              <TabsTrigger value="timeoff">Ausencias / Vacaciones</TabsTrigger>
            </TabsList>
          </div>

          {/* Only the day list scrolls; the save button stays visible below it. */}
          <TabsContent value="weekly" className="flex-1 min-h-0 flex flex-col">
            <div className={SCROLL_AREA}>
            <div className="px-6 sm:px-10">
              <div className="p-3.5 rounded-xl border border-primary/20 bg-primary/5 text-xs text-muted-foreground flex items-center gap-2.5">
                <Clock className="h-4 w-4 text-primary shrink-0" />
                <span>Para que un día esté disponible para reservas, asegúrate de que también esté habilitado en <strong>Configuración &gt; Horario del Negocio</strong>.</span>
              </div>
              {hasUnsavedDays && (
                <div className="mt-3 p-3.5 rounded-xl border border-amber-500/20 bg-amber-500/10 text-xs text-foreground flex items-center gap-2.5">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                  <span>
                    {initialSchedules.length === 0
                      ? <><strong>{staffName}</strong> aún no tiene un horario guardado.</>
                      : <>Algunos días aún no tienen horario guardado.</>}
                    {" "}Mientras tanto se usa el horario del negocio, que es el que ves aquí. Ajústalo y guárdalo.
                  </span>
                </div>
              )}
              {hasPendingDays && (
                <div className="mt-3 p-3.5 rounded-xl border border-amber-500/20 bg-amber-500/10 text-xs text-foreground flex items-center gap-2.5">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                  <span>Hay cambios pendientes de aprobación. Hasta que se aprueben, esos días usan el horario del negocio.</span>
                </div>
              )}
            </div>
            <div className="space-y-4 px-6 sm:px-10 pb-20">
              {schedules.map((day, idx) => (
                <div key={idx} className={cn(
                  "rounded-2xl border transition-all duration-300 p-5 shadow-sm",
                  day.isOpen 
                    ? "border-primary/20 bg-primary/5 shadow-md shadow-primary/5" 
                    : "border-border bg-muted/30 opacity-60"
                )}>
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-3">
                      <div className={cn(
                        "flex h-10 w-10 items-center justify-center rounded-xl font-black text-sm shadow-inner transition-colors",
                        day.isOpen ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                      )}>
                        {DAYS[idx].slice(0, 2).toUpperCase()}
                      </div>
                      <span className={cn("font-bold text-lg tracking-tight", !day.isOpen && "text-muted-foreground")}>{DAYS[idx]}</span>
                    </div>
                    <Switch
                      checked={day.isOpen}
                      onCheckedChange={(checked) => updateDay(idx, { isOpen: checked })}
                      className="data-[state=checked]:bg-primary"
                    />
                  </div>

                  {day.isOpen && (
                    <div className="space-y-5 animate-in fade-in slide-in-from-top-2 duration-300">
                      <div className="grid grid-cols-2 gap-4">
                        <TimeSelect
                          label="Entrada"
                          value={day.openTime}
                          onChange={(val) => updateDay(idx, { openTime: val })}
                        />
                        <TimeSelect
                          label="Salida"
                          value={day.closeTime}
                          onChange={(val) => updateDay(idx, { closeTime: val })}
                        />
                      </div>

                      <div className="space-y-3 pt-3 border-t border-primary/10">
                        <div className="flex items-center justify-between">
                          <Label className="text-[10px] uppercase font-black text-primary/60 tracking-widest">Descansos / Almuerzo</Label>
                          <Button 
                            variant="outline" 
                            size="sm" 
                            onClick={() => addBreak(idx)} 
                            className="h-8 text-[10px] uppercase font-bold gap-1.5 rounded-lg border-primary/20 text-primary hover:bg-primary/5 active:scale-95 transition-all"
                          >
                            <Plus className="h-3.5 w-3.5" /> Añadir
                          </Button>
                        </div>
                        
                        {day.breaks.length === 0 && (
                          <p className="text-[10px] text-muted-foreground italic">No hay descansos programados</p>
                        )}

                        <div className="grid gap-3">
                          {day.breaks.map((brk, bIdx) => (
                            <div key={bIdx} className="flex items-center gap-3 bg-background/40 p-2.5 rounded-xl border border-primary/5 shadow-sm">
                              <TimeSelect
                                className="flex-1"
                                value={brk.startTime}
                                onChange={(val) => {
                                  const newBreaks = [...day.breaks]
                                  newBreaks[bIdx].startTime = val
                                  updateDay(idx, { breaks: newBreaks })
                                }}
                              />
                              <div className="h-px w-3 bg-muted-foreground/30 shrink-0" />
                              <TimeSelect
                                className="flex-1"
                                value={brk.endTime}
                                onChange={(val) => {
                                  const newBreaks = [...day.breaks]
                                  newBreaks[bIdx].endTime = val
                                  updateDay(idx, { breaks: newBreaks })
                                }}
                              />
                              <Button 
                                variant="ghost" 
                                size="icon" 
                                className="h-10 w-10 shrink-0 text-destructive hover:bg-destructive/10 rounded-xl active:scale-90 transition-all" 
                                onClick={() => removeBreak(idx, bIdx)}
                              >
                                <Trash2 className="h-4.5 w-4.5" />
                              </Button>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
            </div>
            <DialogFooter className="shrink-0 bg-background px-6 py-5 sm:px-10 border-t border-border">
              <Button 
                onClick={handleSaveWeekly} 
                disabled={isPending || (!isScheduleDirty && !hasUnsavedDays)} 
                className="w-full font-black uppercase tracking-widest text-xs h-12 shadow-lg shadow-primary/20 active:scale-[0.98] transition-all rounded-xl"
              >
                {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {isPending ? "Guardando..." : "Guardar Horario Semanal"}
              </Button>
            </DialogFooter>
          </TabsContent>

          <TabsContent value="timeoff" className={cn(SCROLL_AREA, "px-6 sm:px-10 pb-10")}>
            <div className="rounded-xl border border-border p-5 space-y-5 bg-muted/20 backdrop-blur-sm shadow-sm">
              <h3 className="font-bold text-sm flex items-center gap-2 text-primary">
                <CalendarDays className="h-4 w-4" /> Solicitar Nueva Ausencia
              </h3>

              <div className="grid gap-5">
                <div className="grid grid-cols-2 gap-4">
                  <DatePicker
                    label="Desde"
                    date={timeOffData.startDate}
                    minDate={new Date()}
                    onSelect={(date) => {
                      if (!date) return
                      const newStartDate = date
                      if (isValidDate(timeOffData.endDate) && newStartDate > timeOffData.endDate) {
                        updateTimeOff({ startDate: newStartDate, endDate: newStartDate })
                      } else {
                        updateTimeOff({ startDate: newStartDate })
                      }
                    }}
                  />
                  <DatePicker
                    label="Hasta"
                    date={timeOffData.endDate}
                    minDate={timeOffData.startDate || new Date()}
                    onSelect={(date) => {
                      if (!date) return
                      updateTimeOff({ endDate: date })
                    }}
                  />
                </div>

                <div className="grid grid-cols-2 gap-6 items-end">
                  <div className="space-y-2">
                    <Label className="text-xs font-semibold">Motivo</Label>
                    <Select
                      value={timeOffData.type}
                      onValueChange={(val) => updateTimeOff({ type: val })}
                    >
                      <SelectTrigger className="bg-background/50 backdrop-blur-sm">
                        <SelectValue placeholder="Motivo" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="VACATION">Vacaciones</SelectItem>
                        <SelectItem value="PERSONAL">Motivo Personal</SelectItem>
                        <SelectItem value="SICK">Enfermedad</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex items-center justify-between space-x-2 h-10 px-3 rounded-lg border border-border/60 bg-background/40 backdrop-blur-sm">
                    <Label htmlFor="full-day" className="text-xs font-medium cursor-pointer">Todo el día</Label>
                    <Switch
                      id="full-day"
                      checked={timeOffData.isFullDay}
                      onCheckedChange={(checked) => updateTimeOff({ isFullDay: checked })}
                    />
                  </div>
                </div>

                {!timeOffData.isFullDay && (
                  <div className="grid grid-cols-2 gap-4 animate-in slide-in-from-top-2 duration-300">
                    <TimeSelect
                      label="Hora Inicio"
                      value={timeOffData.startTime}
                      onChange={(val) => updateTimeOff({ startTime: val })}
                    />
                    <TimeSelect
                      label="Hora Fin"
                      value={timeOffData.endTime}
                      onChange={(val) => updateTimeOff({ endTime: val })}
                    />
                  </div>
                )}

                <div className="space-y-2">
                  <Label className="text-xs font-semibold">Nota adicional (Opcional)</Label>
                  <Input
                    placeholder="Ej: Trámite dental por la mañana"
                    className="bg-background/50 backdrop-blur-sm"
                    value={timeOffData.note}
                    onChange={(e) => updateTimeOff({ note: e.target.value })}
                  />
                </div>
              </div>

              <Button onClick={handleTimeOffSubmit} disabled={isPending || !isTimeOffDirty || !isTimeOffValid} className="w-full font-bold shadow-md active:scale-[0.98] transition-all">
                {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {isOwner ? "Registrar Ausencia" : "Enviar Solicitud"}
              </Button>
            </div>

            <div className="space-y-3">
              <h3 className="font-semibold text-sm">Historial de Ausencias / Bloqueos</h3>
              {timeOffList.length === 0 ? (
                <p className="text-center py-8 text-sm text-muted-foreground bg-muted/10 rounded-lg border border-dashed border-border/60 backdrop-blur-[2px]">
                  No hay ausencias registradas
                </p>
              ) : (
                <div
                  ref={setHistoryEl}
                  className="max-h-80 overflow-y-auto overscroll-contain space-y-2 pr-1 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:bg-muted-foreground/20 [&::-webkit-scrollbar-thumb]:rounded-full"
                >
                  {timeOffList.map((to, i) => (
                    <div key={to.id || i} className="flex items-center justify-between p-3 rounded-lg border border-border/50 bg-background/30 backdrop-blur-sm text-xs shadow-sm hover:border-primary/30 transition-colors">
                      <div className="space-y-0.5">
                        <p className="font-bold">{format(new Date(to.startDate), "dd MMM yyyy", { locale: es })} — {format(new Date(to.endDate), "dd MMM yyyy", { locale: es })}</p>
                        <p className="text-muted-foreground">
                          {timeOffLabel(to.type)} {to.startTime && to.endTime ? `(${to.startTime} - ${to.endTime})` : "(Todo el día)"} {to.note && `• ${to.note}`}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant={to.status === 'APPROVED' ? 'default' : to.status === 'REJECTED' ? 'destructive' : 'outline'} className="shadow-xs">
                          {to.status === 'APPROVED' ? 'Aprobada' : to.status === 'REJECTED' ? 'Rechazada' : 'Pendiente'}
                        </Badge>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-destructive hover:bg-destructive/10 rounded-lg shrink-0 transition-colors"
                          disabled={isPending}
                          onClick={() => handleDeleteTimeOff(to.id)}
                          title="Eliminar ausencia y reabrir día"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                  {hasMoreTimeOff && (
                    <div ref={setHistoryEndEl} className="flex justify-center py-2">
                      <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                    </div>
                  )}
                </div>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  )

  function handleTimeOffSubmit() {
    handleAddTimeOff()
  }
}
