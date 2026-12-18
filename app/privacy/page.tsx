import type { Metadata } from "next"
import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import { BrandMark } from "@/components/landing/brand-mark"
import { PrivacyContent } from "@/components/legal/privacy-content"

export const metadata: Metadata = {
  title: "Política de Privacidad — BookIA",
  description: "Política de Privacidad y Tratamiento de Datos Personales de la plataforma BookIA.",
}

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-background text-foreground selection:bg-primary selection:text-primary-foreground">
      {/* Header */}
      <header className="sticky top-0 z-50 border-b border-border/80 bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <Link href="/" className="flex items-center gap-2.5 transition-opacity hover:opacity-90">
            <BrandMark className="h-8 w-8 rounded-xl shadow-md shadow-primary/20" />
            <span className="text-xl font-extrabold tracking-tight">BookIA</span>
          </Link>
          <Link
            href="/"
            className="flex items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-primary transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            Volver al inicio
          </Link>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-4xl px-6 py-12 md:py-16">
        <PrivacyContent />
      </main>

      {/* Simple Footer */}
      <footer className="border-t border-border/80 bg-card py-8 text-center text-xs text-muted-foreground">
        <p>&copy; {new Date().getFullYear()} BookIA (ExcaliTech). Todos los derechos reservados.</p>
      </footer>
    </div>
  )
}
