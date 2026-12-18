import { notFound } from "next/navigation"
import type { Metadata } from "next"
import { getShopBySlug } from "@/lib/shop"
import { ShopLegalLayout } from "@/components/legal/shop-legal-layout"
import { TermsContent } from "@/components/legal/terms-content"

interface PageProps {
  params: Promise<{ slug: string }>
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  const shop = await getShopBySlug(slug)
  return { title: shop ? `Términos del Servicio — ${shop.name}` : "Términos del Servicio" }
}

export default async function ShopLegalPage({ params }: PageProps) {
  const { slug } = await params
  const shop = await getShopBySlug(slug)
  if (!shop) notFound()

  return (
    <ShopLegalLayout shop={shop}>
      <TermsContent />
    </ShopLegalLayout>
  )
}
