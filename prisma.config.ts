import { defineConfig } from "prisma/config"

// Prisma 7 no longer auto-loads `.env`. Load it locally when present; on Vercel
// the variables come from the project settings and there is no file.
try {
  process.loadEnvFile()
} catch {
  // no .env file — rely on the process environment
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  // Used by the Prisma CLI only (migrate, db pull, studio). Migrations must use
  // the direct (non-transaction-pooled) connection. The runtime client connects
  // through the driver adapter in `lib/prisma.ts` using DATABASE_URL.
  datasource: {
    url: process.env.DIRECT_URL ?? "",
  },
})
