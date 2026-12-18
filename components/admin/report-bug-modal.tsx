"use client"

import { useEffect, useState } from "react"
import { usePathname } from "next/navigation"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { Bug, Loader2, UploadCloud, X } from "lucide-react"
import { toast } from "sonner"
import { createClient } from "@/lib/supabase/client"

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { getErrorMessage } from "@/lib/utils"

const bugReportSchema = z.object({
  url: z.string().trim().min(1, "La URL es requerida"),
  title: z.string().min(3, "El título debe tener al menos 3 caracteres"),
  description: z.string().min(10, "La descripción debe tener al menos 10 caracteres"),
})

type BugReportValues = z.infer<typeof bugReportSchema>

interface ReportBugModalProps {
  /** Trigger element. Omit when the modal is opened from outside via `open`. */
  children?: React.ReactNode
  /**
   * Controlled mode. Use it when the trigger lives inside a menu or popover: if the
   * dialog is rendered inside the menu, it is unmounted together with the menu as soon
   * as the menu closes (e.g. when the OS file picker takes focus).
   */
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

export function ReportBugModal({ children, open: controlledOpen, onOpenChange }: ReportBugModalProps) {
  const pathname = usePathname()
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false)
  const open = controlledOpen ?? uncontrolledOpen
  const setOpen = (value: boolean) => {
    if (controlledOpen === undefined) setUncontrolledOpen(value)
    onOpenChange?.(value)
  }
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [files, setFiles] = useState<File[]>([])
  const [submitError, setSubmitError] = useState<string | null>(null)
  
  const form = useForm<BugReportValues>({
    resolver: zodResolver(bugReportSchema),
    defaultValues: {
      url: typeof window !== "undefined" ? window.location.href : pathname,
      title: "",
      description: "",
    },
  })

  // Whenever the modal opens (from its trigger or from outside), make sure the URL is fresh.
  useEffect(() => {
    if (open) form.setValue("url", window.location.href)
  }, [open, form])

  const handleOpenChange = (newOpen: boolean) => {
    if (isSubmitting) return
    setOpen(newOpen)
    setSubmitError(null)
    if (!newOpen) {
      form.reset()
      setFiles([])
    }
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      const selectedFiles = Array.from(e.target.files)
      // Filter out non-images
      const imageFiles = selectedFiles.filter(file => file.type.startsWith("image/"))
      if (imageFiles.length !== selectedFiles.length) {
        toast.error("Solo se permiten archivos de imagen.")
      }
      setFiles(prev => [...prev, ...imageFiles].slice(0, 5)) // Max 5 files
    }
  }

  const removeFile = (index: number) => {
    setFiles(prev => prev.filter((_, i) => i !== index))
  }

  const onSubmit = async (data: BugReportValues) => {
    setIsSubmitting(true)
    setSubmitError(null)
    try {
      const supabase = createClient()
      const imageUrls: string[] = []

      // Upload files
      for (const file of files) {
        const fileExt = file.name.split('.').pop()
        const fileName = `${crypto.randomUUID()}.${fileExt}`
        
        const { error: uploadError } = await supabase.storage
          .from("bug-reports")
          .upload(fileName, file, { cacheControl: "3600", upsert: false })

        if (uploadError) {
          console.error("Upload error:", uploadError)
          throw new Error("Error al subir la imagen")
        }

        const { data: { publicUrl } } = supabase.storage
          .from("bug-reports")
          .getPublicUrl(fileName)

        imageUrls.push(publicUrl)
      }

      // Collect metadata
      const metadata = {
        userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "Desconocido",
        timestamp: new Date().toISOString()
      }

      // Send to API
      const res = await fetch("/api/report-bug", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...data,
          metadata,
          imageUrls
        })
      })

      const responseBody = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (responseBody.details) {
          console.error("Backend validation details:", responseBody.details)
          // Shape: { fieldName: ["message", ...] } (z.flattenError on the server)
          const details = responseBody.details as Record<string, string[] | undefined>
          const fieldErrors = Object.entries(details)
            .filter(([, errors]) => errors && errors.length > 0)
            .map(([key, errors]) => `${key}: ${errors!.join(", ")}`)
            .join("\n")

          if (fieldErrors) {
            throw new Error(`Datos inválidos en: ${fieldErrors}`)
          }
        }
        throw new Error(responseBody.error || "Error al enviar el reporte")
      }

      const issueUrl: string | undefined = responseBody.issueUrl
      toast.success("Reporte enviado. ¡Gracias por tu feedback!", {
        duration: 8000,
        ...(issueUrl ? { action: { label: "Ver reporte", onClick: () => window.open(issueUrl, "_blank", "noopener") } } : {}),
      })
      setOpen(false)
      form.reset()
      setFiles([])
    } catch (error) {
      const message = getErrorMessage(error, "Ocurrió un error inesperado")
      console.error("[report-bug] submit failed:", error)
      setSubmitError(message)
      toast.error(message)
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      {children && (
        <DialogTrigger asChild>
          {children}
        </DialogTrigger>
      )}
      <DialogContent className="sm:max-w-[500px] max-h-[90dvh] overflow-y-auto">
        <form onSubmit={form.handleSubmit(onSubmit)}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Bug className="h-5 w-5 text-primary" />
              Reportar un Problema
            </DialogTitle>
            <DialogDescription>
              Ayúdanos a mejorar. Describe el problema que encontraste en esta página.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-4">
            <div className="grid gap-1">
              <Label htmlFor="url">URL de la página</Label>
              <Input 
                id="url" 
                {...form.register("url")}
              />
              <p className="text-xs text-muted-foreground">
                Si el problema ocurrió en otra página, pega aquí su URL.
              </p>
              <p className="text-sm text-destructive min-h-[20px]">
                {form.formState.errors.url ? form.formState.errors.url.message : ""}
              </p>
            </div>

            <div className="grid gap-1">
              <Label htmlFor="title">Resumen / Título</Label>
              <Input 
                id="title" 
                placeholder="Ej. El botón de guardar no funciona"
                {...form.register("title")} 
              />
              <p className="text-sm text-destructive min-h-[20px]">
                {form.formState.errors.title ? form.formState.errors.title.message : ""}
              </p>
            </div>

            <div className="grid gap-1">
              <Label htmlFor="description">Descripción detallada</Label>
              <Textarea 
                id="description" 
                placeholder="Por favor describe qué estabas intentando hacer y qué ocurrió..."
                rows={4}
                {...form.register("description")} 
                className="resize-none"
              />
              <p className="text-sm text-destructive min-h-[20px]">
                {form.formState.errors.description ? form.formState.errors.description.message : ""}
              </p>
            </div>

            <div className="grid gap-1">
              <Label>Capturas de pantalla (Opcional)</Label>
              <div className="border-2 border-dashed border-border rounded-lg p-4 text-center hover:bg-accent/50 transition-colors relative">
                <input 
                  type="file" 
                  multiple 
                  accept="image/*" 
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  onChange={handleFileChange}
                  disabled={isSubmitting || files.length >= 5}
                />
                <div className="flex flex-col items-center gap-2 pointer-events-none">
                  <UploadCloud className="h-6 w-6 text-muted-foreground" />
                  <span className="text-sm text-muted-foreground">
                    Arrastra imágenes aquí o haz clic para subir (Máx 5)
                  </span>
                </div>
              </div>
              {files.length > 0 && (
                <div className="flex flex-wrap gap-2 mt-2">
                  {files.map((file, i) => (
                    <div key={i} className="flex items-center gap-1 bg-accent px-2 py-1 rounded-md text-xs">
                      <span className="truncate max-w-[100px]">{file.name}</span>
                      <button 
                        type="button" 
                        onClick={() => removeFile(i)}
                        className="text-muted-foreground hover:text-foreground"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {submitError && (
            <div role="alert" className="mb-4 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive whitespace-pre-line">
              No se pudo enviar el reporte: {submitError}
            </div>
          )}

          <DialogFooter>
            <Button 
              type="button" 
              variant="outline" 
              onClick={() => handleOpenChange(false)}
              disabled={isSubmitting}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Enviar Reporte
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
