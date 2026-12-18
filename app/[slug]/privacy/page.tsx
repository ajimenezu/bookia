import { notFound } from "next/navigation"
import type { Metadata } from "next"
import { getShopBySlug } from "@/lib/shop"
import { ShopLegalLayout } from "@/components/legal/shop-legal-layout"
import { PrivacyContent } from "@/components/legal/privacy-content"

interface PageProps {
  params: Promise<{ slug: string }>
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  const shop = await getShopBySlug(slug)
  return { title: shop ? `Política de Privacidad — ${shop.name}` : "Política de Privacidad" }
}

export default async function ShopLegalPage({ params }: PageProps) {
  const { slug } = await params
  const shop = await getShopBySlug(slug)
  if (!shop) notFound()

  return (
    <ShopLegalLayout shop={shop}>
      <PrivacyContent />
    </ShopLegalLayout>
  )
}
