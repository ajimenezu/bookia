import "server-only"
import { PrismaClient } from "@prisma/client"
import { PrismaPg } from "@prisma/adapter-pg"
import type { PoolConfig } from "pg"

/**
 * Builds the `pg` pool config from DATABASE_URL (the pooled connection).
 *
 * Supabase connection strings use `sslmode=require`, which the old Prisma Rust
 * engine treated as "encrypt, don't verify the certificate". node-postgres
 * instead treats `require` as `verify-full`, which fails against Supabase's
 * pooler certificate chain. To keep the previous behavior, `require`/`prefer`
 * are translated into an explicit encrypted-but-unverified TLS config.
 * `verify-full` / `verify-ca` / `disable` are passed through unchanged.
 *
 * To verify the server certificate, set DATABASE_CA_CERT to Supabase's root CA
 * (Dashboard → Database settings → SSL configuration → Download certificate),
 * as PEM text. With it, `require`/`prefer` connections verify the certificate
 * chain and the hostname.
 */
/**
 * Pool behavior shared by every connection mode. node-postgres closes idle
 * connections after 10 s by default, and reopening one costs several round trips
 * (TCP + TLS + pooler auth, ~0.2 s each to Supabase), which made the first slot
 * lookup after a pause take 2+ s. Keep idle connections for a few minutes instead;
 * if the pooler drops one, the adapter's pool error handler discards it.
 */
const POOL_TUNING: PoolConfig = {
  idleTimeoutMillis: 5 * 60_000,
  keepAlive: true,
}

function getPoolConfig(): PoolConfig {
  const raw = process.env.DATABASE_URL ?? process.env.DIRECT_URL
  if (!raw) {
    throw new Error("DATABASE_URL is not set")
  }

  const url = new URL(raw)
  const sslmode = url.searchParams.get("sslmode")
  // `pgbouncer=true` is a Prisma-engine-only flag; node-postgres doesn't need it.
  url.searchParams.delete("pgbouncer")

  if (sslmode === "require" || sslmode === "prefer") {
    url.searchParams.delete("sslmode")
    // Env vars can't always hold newlines (e.g. a one-line .env value); accept "\n" escapes.
    const ca = process.env.DATABASE_CA_CERT?.replace(/\\n/g, "\n").trim()
    return {
      ...POOL_TUNING,
      connectionString: url.toString(),
      ssl: ca ? { ca, rejectUnauthorized: true } : { rejectUnauthorized: false },
    }
  }

  return { ...POOL_TUNING, connectionString: url.toString() }
}

const prismaClientSingleton = () => {
  const adapter = new PrismaPg(getPoolConfig())
  return new PrismaClient({ adapter })
}

declare const globalThis: {
  prismaGlobal: ReturnType<typeof prismaClientSingleton>
} & typeof global

const prisma = globalThis.prismaGlobal ?? prismaClientSingleton()

export default prisma

if (process.env.NODE_ENV !== "production") globalThis.prismaGlobal = prisma
