"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Mail, Lock, AlertCircle, ArrowRight, Eye, EyeOff } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { signInToShop } from "@/app/auth/actions"
import { GoogleSignInButton } from "@/components/auth/google-signin-button"
import Link from "next/link"
import { BusinessType, getTerminology } from "@/lib/dictionaries"
import { getPlatformUrl } from "@/lib/domain"
import { BusinessTypeIcon } from "@/components/icons/business-type-icon"
import { safeNextPath, resolvePostLoginPath } from "@/lib/safe-redirect"

interface ShopLoginFormProps {
  slug: string
  shopName: string
  businessType: BusinessType
  logoUrl?: string | null
  /** `?error=` from a failed redirect (e.g. the Google OAuth callback). */
  initialError?: string | null
  /** `?next=`: the page to return to after signing in. */
  next?: string | null
}

export function ShopLoginForm({ slug, shopName, businessType, logoUrl, initialError, next }: ShopLoginFormProps) {
  const t = getTerminology(businessType)
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(initialError ?? null)
  const nextPath = safeNextPath(next)
  const [showPassword, setShowPassword] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({})

  function validateFields(formData: FormData) {
    const email = String(formData.get("email") ?? "").trim()
    const password = String(formData.get("password") ?? "")
    const errors: { email?: string; password?: string } = {}
    if (!email) errors.email = "Ingresa tu correo"
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = "Correo inválido"
    if (!password) errors.password = "Ingresa tu contraseña"
    return errors
  }

  // Clear a field's error as soon as the user fixes it.
  function handleFieldChange(event: React.ChangeEvent<HTMLInputElement>) {
    const field = event.target.name as "email" | "password"
    if (!fieldErrors[field] || !event.target.form) return
    const errors = validateFields(new FormData(event.target.form))
    setFieldErrors(prev => ({ ...prev, [field]: errors[field] }))
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)

    const formData = new FormData(event.currentTarget)
    const errors = validateFields(formData)
    setFieldErrors(errors)
    if (errors.email || errors.password) return

    setLoading(true)

    try {
      const result = await signInToShop(slug, formData)
      if (result?.error) {
        setError(result.error)
        setLoading(false)
        return
      }

      if (result?.success && result?.redirectPath) {
        router.push(resolvePostLoginPath(result.redirectPath, nextPath))
      }
    } catch {
      setError("Ha ocurrido un error inesperado. Intenta de nuevo.")
      setLoading(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-12 bg-[radial-gradient(ellipse_at_top,var(--tw-gradient-stops))] from-primary/5 via-background to-background">
      <div className="w-full max-w-md space-y-8">
        {/* Shop branding */}
        <div className="flex flex-col items-center text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/20">
            {logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={logoUrl} alt={shopName} className="h-full w-full rounded-2xl object-cover" />
            ) : (
              <BusinessTypeIcon businessType={businessType} className="h-8 w-8" />
            )}
          </div>
          <h1 className="mt-6 text-3xl font-extrabold tracking-tight text-foreground">
            {shopName}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Ingresa a tu cuenta para gestionar tus {t.appointmentPlural.toLowerCase()}
          </p>
        </div>

        {/* Login form */}
        <form onSubmit={handleSubmit} noValidate>
          <Card className="border-border bg-card/50 backdrop-blur-sm shadow-xl">
            <CardHeader>
              <CardTitle className="text-xl">Iniciar Sesión</CardTitle>
              <CardDescription>
                Usa tu correo electrónico y contraseña para acceder.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email">Correo Electrónico</Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="email"
                    name="email"
                    type="email"
                    placeholder="tu@email.com"
                    autoComplete="email"
                    required
                    disabled={loading}
                    onChange={handleFieldChange}
                    aria-invalid={Boolean(fieldErrors.email)}
                    aria-describedby={fieldErrors.email ? "email-error" : undefined}
                    className={`pl-10 bg-background/50 ${fieldErrors.email ? "border-destructive focus-visible:ring-destructive" : "border-border"}`}
                  />
                </div>
                {fieldErrors.email && (
                  <p id="email-error" className="text-xs text-destructive">{fieldErrors.email}</p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">Contraseña</Label>
                <div className="relative">
                  <Lock className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    placeholder="Tu contraseña"
                    autoComplete="current-password"
                    required
                    disabled={loading}
                    onChange={handleFieldChange}
                    aria-invalid={Boolean(fieldErrors.password)}
                    aria-describedby={fieldErrors.password ? "password-error" : undefined}
                    className={`pl-10 pr-10 bg-background/50 ${fieldErrors.password ? "border-destructive focus-visible:ring-destructive" : "border-border"}`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-3 h-4 w-4 text-muted-foreground hover:text-foreground transition-colors outline-none cursor-pointer focus:ring-0"
                    aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {fieldErrors.password && (
                  <p id="password-error" className="text-xs text-destructive">{fieldErrors.password}</p>
                )}
              </div>

              {error && (
                <div className="flex items-center gap-2 rounded-lg bg-destructive/10 p-3 text-sm font-medium text-destructive animate-in fade-in zoom-in duration-200">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {error}
                </div>
              )}

              <div className="flex justify-end">
                <Link
                  href={`/forgot-password`}
                  className="text-sm text-primary hover:underline"
                >
                  ¿Olvidaste tu contraseña?
                </Link>
              </div>
            </CardContent>
            <CardFooter className="flex flex-col gap-4">
              <Button type="submit" className="w-full group" disabled={loading}>
                {loading ? (
                  <span className="flex items-center gap-2">
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                    Iniciando sesión...
                  </span>
                ) : (
                  <span className="flex items-center gap-1">
                    Acceder <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                  </span>
                )}
              </Button>

              <div className="relative w-full">
                <div className="absolute inset-0 flex items-center">
                  <span className="w-full border-t border-border" />
                </div>
                <div className="relative flex justify-center text-xs uppercase">
                  <span className="bg-card px-2 text-muted-foreground">O continuar con</span>
                </div>
              </div>

              <GoogleSignInButton 
                redirectTo={nextPath ?? undefined}
                onError={setError} 
                disabled={loading} 
              />

              <p className="text-center text-sm text-muted-foreground">
                ¿No tienes una cuenta?{" "}
                <Link href={`/register`} className="text-primary hover:underline font-semibold">
                  Regístrate
                </Link>
              </p>
            </CardFooter>
          </Card>
        </form>

        {/* Back to shop & legal links */}
        <div className="flex flex-col items-center gap-3 text-center text-sm text-muted-foreground">
          <Link href={`/`} className="text-primary hover:underline">
            ← Volver a {shopName}
          </Link>
          <div className="flex flex-wrap items-center justify-center gap-3 text-xs text-muted-foreground/70">
            <Link href="/terms" target="_blank" className="hover:text-primary transition-colors">
              Términos del Servicio
            </Link>
            <span>•</span>
            <Link href="/privacy" target="_blank" className="hover:text-primary transition-colors">
              Política de Privacidad
            </Link>
            <span>•</span>
            <span>Powered by <a href={getPlatformUrl()} className="font-bold text-foreground hover:text-primary">Bookia</a></span>
          </div>
        </div>
      </div>
    </div>
  )
}
