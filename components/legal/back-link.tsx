"use client"

import Link from "next/link"
import { ArrowLeft } from "lucide-react"

/**
 * "Volver" for the legal pages. Goes back to the page the user came from on this
 * site (e.g. the booking step). The booking form opens these pages in a new tab,
 * where there's no history, so it falls back to the same-origin referrer, then "/".
 */
export function BackLink({ className }: { className?: string }) {
  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    let referrer: URL | null = null
    try {
      referrer = document.referrer ? new URL(document.referrer) : null
    } catch {
      referrer = null
    }
    if (!referrer || referrer.origin !== window.location.origin) return // follow href="/"

    e.preventDefault()
    if (window.history.length > 1) window.history.back()
    else window.location.assign(referrer.href)
  }

  return (
    <Link href="/" onClick={handleClick} className={className}>
      <ArrowLeft className="h-4 w-4" />
      Volver
    </Link>
  )
}
