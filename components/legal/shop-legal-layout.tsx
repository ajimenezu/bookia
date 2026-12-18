import Link from "next/link"
import type { BusinessType } from "@/lib/dictionaries"
import { getPlatformUrl } from "@/lib/domain"
import { BusinessTypeIcon } from "@/components/icons/business-type-icon"
import { BackLink } from "@/components/legal/back-link"

interface ShopLegalLayoutProps {
  shop: { name: string; businessType: BusinessType; logoUrl: string | null }
  children: React.ReactNode
}

/**
 * Shop-branded frame for the legal pages on a shop subdomain, so customers
 * don't leave the shop's look in the middle of a booking. The legal text itself
 * is the platform's (see components/legal/*-content.tsx).
 */
export function ShopLegalLayout({ shop, children }: ShopLegalLayoutProps) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-50 border-b border-border/80 bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-6 py-4">
          <Link href="/" className="flex min-w-0 items-center gap-2.5 transition-opacity hover:opacity-90">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-primary text-primary-foreground shadow-md shadow-primary/20">
              {shop.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={shop.logoUrl} alt={shop.name} className="h-full w-full object-cover" />
              ) : (
                <BusinessTypeIcon businessType={shop.businessType} className="h-5 w-5" />
              )}
            </span>
            <span className="truncate text-lg font-extrabold tracking-tight">{shop.name}</span>
          </Link>
          <BackLink className="flex shrink-0 items-center gap-2 text-sm font-semibold text-muted-foreground transition-colors hover:text-primary" />
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-6 py-12 md:py-16">{children}</main>

      <footer className="border-t border-border/80 bg-card py-8 text-center text-xs text-muted-foreground">
        <p>
          &copy; {new Date().getFullYear()} {shop.name} · Powered by{" "}
          <a href={getPlatformUrl()} className="font-bold text-foreground hover:text-primary">
            Bookia
          </a>
        </p>
      </footer>
    </div>
  )
}
