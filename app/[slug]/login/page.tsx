import { ShopLoginForm } from "@/components/shop/shop-login-form"
import { notFound } from "next/navigation"
import type { Metadata } from "next"

interface PageProps {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ error?: string | string[]; next?: string | string[] }>
}

import { getShopBySlug } from "@/lib/shop"

/** Known `?error=` values → message. Unknown values get a generic message (never echo URL text). */
function loginErrorMessage(code: string): string {
  switch (code) {
    case "google":
    case "Autenticación con Google fallida":
      return "No se pudo iniciar sesión con Google. Intenta de nuevo."
    case "invalid-link":
      return "El enlace no es válido. Solicita uno nuevo."
    case "expired-link":
      return "El enlace expiró. Solicita uno nuevo."
    default:
      return "No se pudo iniciar sesión. Intenta de nuevo."
  }
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  const shop = await getShopBySlug(slug)
  if (!shop) return {}
  return { title: `Iniciar Sesión — ${shop.name}` }
}

export default async function ShopLoginPage({ params, searchParams }: PageProps) {
  const { slug } = await params
  const { error, next } = await searchParams

  const shop = await getShopBySlug(slug)
  if (!shop) notFound()

  return (
    <ShopLoginForm
      slug={slug}
      shopName={shop.name}
      businessType={shop.businessType}
      logoUrl={shop.logoUrl ?? null}
      initialError={typeof error === "string" ? loginErrorMessage(error) : null}
      next={typeof next === "string" ? next : null}
    />
  )
}
