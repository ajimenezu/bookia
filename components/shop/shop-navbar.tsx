"use client"
import { useState, useTransition } from "react"

import Link from "next/link"
import Image from "next/image"
import {
  ChevronDown,
  LogOut,
  User,
  LayoutDashboard,
  CalendarPlus,
  Bug,
} from "lucide-react"
import { 
  DropdownMenu, 
  DropdownMenuContent, 
  DropdownMenuItem, 
  DropdownMenuLabel, 
  DropdownMenuSeparator, 
  DropdownMenuTrigger 
} from "@/components/ui/dropdown-menu"
import { signOut } from "@/app/auth/actions"
import { BusinessType, getTerminology } from "@/lib/dictionaries"
import { cn } from "@/lib/utils"
import { ReportBugModal } from "@/components/admin/report-bug-modal"
import { BusinessTypeIcon } from "@/components/icons/business-type-icon"

interface ShopNavbarProps {
  shop: {
    id: string
    name: string
    slug: string
    businessType: BusinessType
    logoUrl?: string | null
  }
  user?: {
    name?: string | null
    email?: string | null
  } | null
  role?: string | null
  showScheduleButton?: boolean
}

export function ShopNavbar({ shop, user, role, showScheduleButton = true }: ShopNavbarProps) {
  const [isPending, startTransition] = useTransition()
  const [bugReportOpen, setBugReportOpen] = useState(false)
  const t = getTerminology(shop.businessType)
  return (
    <header className="sticky top-0 z-50 border-b border-border bg-card/80 backdrop-blur-lg">
      <div className="mx-auto flex min-h-[4rem] py-2 max-w-5xl items-center justify-between px-4 sm:px-6 gap-3 sm:gap-4">
        <Link href={`/`} className="flex items-center gap-2.5 hover:opacity-90 transition-all active:scale-95">
          {shop.logoUrl ? (
            <Image
              src={shop.logoUrl}
              alt={shop.name}
              width={38}
              height={38}
              className="rounded-xl object-cover shadow-sm bg-muted shrink-0"
            />
          ) : (
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-lg shadow-primary/20">
              <BusinessTypeIcon businessType={shop.businessType} className="h-5 w-5" />
            </div>
          )}
          <span className="text-sm sm:text-lg md:text-xl font-black text-foreground tracking-tight line-clamp-2 leading-tight">
            {shop.name}
          </span>
        </Link>
        <div className="flex items-center gap-2 sm:gap-6 shrink-0">
          {!user && (
            <Link
              href={`/login`}
              id="nav-login-btn"
              className="px-2 sm:px-3 py-2 text-[10px] sm:text-sm font-bold text-muted-foreground transition-colors hover:text-primary uppercase tracking-widest flex items-center justify-center"
              title="Iniciar sesión"
            >
              <span>Iniciar sesión</span>
            </Link>
          )}

          {showScheduleButton && (
            <Link
              href={`/schedule`}
              id="nav-book-btn"
              className="rounded-xl bg-primary p-2.5 sm:px-5 sm:py-2.5 text-xs font-black uppercase tracking-widest text-primary-foreground shadow-lg shadow-primary/20 transition-all hover:scale-105 active:scale-95 flex items-center justify-center"
              title={t.bookVerb}
            >
              <span className="hidden sm:inline">{t.bookVerb}</span>
              <CalendarPlus className="h-4 w-4 sm:hidden" />
            </Link>
          )}

          {user && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                  <button className="flex items-center gap-2 rounded-full p-1.5 transition-all hover:bg-muted/10 outline-hidden group border border-transparent hover:border-border/50 cursor-pointer">
                    <div className="h-8 w-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center font-bold text-xs shadow-xs transition-transform group-active:scale-95">
                      {user.name?.charAt(0) || <User className="h-4 w-4" />}
                    </div>
                    <ChevronDown className="h-3.5 w-3.5 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
                  </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64 p-2 rounded-2xl shadow-2xl border-sidebar-border bg-sidebar">
                <DropdownMenuLabel className="font-normal px-3 py-3">
                  <div className="flex flex-col space-y-1">
                    <p className="text-sm font-bold text-foreground">{user.name}</p>
                    <p className="text-[10px] font-medium text-muted-foreground truncate max-w-[200px]">{user.email}</p>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator className="bg-sidebar-border mx-1" />
                <DropdownMenuItem asChild>
                  <Link href={`/profile`} className="cursor-pointer rounded-lg py-2.5 font-medium text-sm hover:bg-sidebar-accent">
                    <User className="mr-3 h-4 w-4 text-primary" />
                    <span>Mi perfil</span>
                  </Link>
                </DropdownMenuItem>
                {(role === "SUPER_ADMIN" || role === "OWNER" || role === "STAFF") && (
                  <>
                    <DropdownMenuItem asChild>
                      <Link href={`/admin`} className="cursor-pointer rounded-lg py-2.5 font-medium text-sm hover:bg-sidebar-accent">
                        <LayoutDashboard className="mr-3 h-4 w-4 text-primary" />
                        <span>Panel administrativo</span>
                      </Link>
                    </DropdownMenuItem>
                    {/* The modal is rendered outside the menu (below): inside it, it would be
                        unmounted with the menu, e.g. when the file picker takes focus. */}
                    <DropdownMenuItem
                      onSelect={() => setBugReportOpen(true)}
                      className="cursor-pointer rounded-lg py-2.5 font-medium text-sm hover:bg-sidebar-accent"
                    >
                      <Bug className="mr-3 h-4 w-4 text-primary" />
                      <span>Reportar Problema</span>
                    </DropdownMenuItem>
                  </>
                )}
                <DropdownMenuSeparator className="bg-sidebar-border mx-1" />
                <DropdownMenuItem 
                  className={cn(
                    "text-destructive focus:text-destructive focus:bg-destructive/10 cursor-pointer rounded-lg py-2.5 font-medium text-sm",
                    isPending && "opacity-50 pointer-events-none"
                  )}
                  onClick={() => {
                    startTransition(async () => {
                      await signOut(`/`)
                    })
                  }}
                >
                  <LogOut className={cn("mr-3 h-4 w-4", isPending && "animate-spin")} />
                  <span>{isPending ? "Saliendo..." : "Salir"}</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {user && (role === "SUPER_ADMIN" || role === "OWNER" || role === "STAFF") && (
            <ReportBugModal open={bugReportOpen} onOpenChange={setBugReportOpen} />
          )}
        </div>
      </div>
    </header>
  )
}
