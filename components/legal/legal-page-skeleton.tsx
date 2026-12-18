/** Loading skeleton for the shop-branded legal pages. */
export function LegalPageSkeleton() {
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border/80">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 animate-pulse rounded-xl bg-secondary/60" />
            <div className="h-5 w-36 animate-pulse rounded bg-secondary/60" />
          </div>
          <div className="h-4 w-16 animate-pulse rounded bg-secondary/50" />
        </div>
      </header>
      <main className="mx-auto max-w-4xl space-y-6 px-6 py-12 md:py-16">
        <div className="h-7 w-40 animate-pulse rounded-full bg-secondary/50" />
        <div className="h-12 w-3/4 animate-pulse rounded-lg bg-secondary/60" />
        <div className="h-4 w-56 animate-pulse rounded bg-secondary/40" />
        <div className="mt-10 h-40 animate-pulse rounded-3xl bg-secondary/40" />
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="space-y-3 pt-4">
            <div className="h-6 w-1/2 animate-pulse rounded bg-secondary/60" />
            <div className="h-4 w-full animate-pulse rounded bg-secondary/40" />
            <div className="h-4 w-5/6 animate-pulse rounded bg-secondary/40" />
          </div>
        ))}
      </main>
    </div>
  )
}
