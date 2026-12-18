# BookIA

A professional web application for online booking and scheduling management, built with Next.js, Prisma, and Supabase.

This project has evolved from a front-end demo into a functional full-stack application featuring:
- **Public Landing Page:** Feature highlights and live dashboard preview.
- **Multitenant Architecture:** Shops can manage their own services, staff, and appointments.
- **Real-time Data:** Integrated with Prisma ORM and Supabase PostgreSQL.
- **Authentication & RBAC:** Multi-level per-shop access control using Supabase Auth combined with a Prisma `ShopMember` model (Super Admin, Owner, Staff, Customer).
- **Admin Panel:** Comprehensive management of appointments, clients, services, and staff.

## 🚀 Main Features

- **Guided Booking Flow:** 5-step wizard for customers featuring multiple-service selection and dynamic sub-totals (Service -> Staff -> Date -> Time -> Confirmation).
- **Admin Dashboard:** Real-time stats (citas hoy, ingreso estimado) fetched directly from the database.
- **Calendar Management:** Weekly and list views for appointment tracking.
- **Performance Analytics:** Staff performance metrics (ratings, revenue, booking volume).
- **Responsive Design:** Optimized for both desktop and mobile workflows.

## 🛠 Tech Stack

- **Framework:** Next.js 16 (App Router, React 19)
- **Language:** TypeScript 6 (type-checked on every `next build`)
- **Database & Auth:** [Supabase](https://supabase.com/) (Postgres + Auth)
- **ORM:** [Prisma 7](https://www.prisma.io/) with the `@prisma/adapter-pg` driver adapter (no native query engine)
- **Validation:** Zod 4
- **Email:** Resend
- **Styling:** Tailwind CSS 4 & shadcn/ui
- **Icons:** Lucide React (brand icons live in `components/icons/`)
- **Date Handling:** date-fns
- **Linting:** ESLint 9 + `eslint-config-next`

## 📁 Project Structure

```text
├── app/                  # Next.js App Router routes
│   ├── [slug]/           # Shop portal (served from <slug>.mibookia.com)
│   │   ├── admin/        # Shop admin: dashboard, citas, clientes, servicios, staff, configuración
│   │   └── schedule/     # Customer booking flow
│   ├── auth/             # Auth server actions + OAuth callback
│   ├── api/              # Route handlers (bug reports)
│   └── page.tsx          # BookIA marketing landing (apex domain)
├── components/           # React components
│   ├── admin/            # Admin-specific components
│   ├── landing/          # Landing page sections
│   └── ui/               # Reusable primitives (shadcn)
├── lib/                  # Shared utilities and clients
│   ├── prisma.ts         # Prisma client (pg adapter, server-only)
│   ├── supabase/         # Supabase clients + subdomain routing proxy
│   ├── domain.ts         # Subdomain / multi-tenant URL helpers
│   ├── appointments.ts   # DB queries for appointments (server-only)
│   ├── appointment-pricing.ts # Price/name resolution from snapshots (client-safe)
│   └── availability.ts   # Staff conflicts and slot calculation
├── prisma/               # Database schema and migrations
├── prisma.config.ts      # Prisma CLI config (migration connection URL)
└── public/               # Static assets
```

## 📖 Documentation

For detailed guides, please refer to:
- [Architectural Overview](docs/ARCHITECTURAL_OVERVIEW.md) - Understanding the data flow and RBAC.
- [Setup Guide](docs/SETUP_GUIDE.md) - Getting started with Supabase and Prisma.

## ⚡ Getting Started

### 1. Prerequisites
- Node.js 20.19+, 22.12+ or 24+
- A Supabase project

### 2. Configure Environment
Create a `.env` file in the root:
```env
# Database — the app connects with DATABASE_URL at runtime; the Prisma CLI
# (migrations) uses DIRECT_URL. On Vercel, point DATABASE_URL at the Supabase
# transaction pooler (port 6543) and DIRECT_URL at the session pooler / direct
# connection (port 5432).
DATABASE_URL="postgresql://...:6543/postgres?sslmode=require"
DIRECT_URL="postgresql://...:5432/postgres?sslmode=require"

# Supabase
NEXT_PUBLIC_SUPABASE_URL="https://<project>.supabase.co"
NEXT_PUBLIC_SUPABASE_ANON_KEY="..."
SUPABASE_SERVICE_ROLE_KEY="..."        # server-only: staff/client invitations

# Domains — apex the app is served from (see "Subdomains" below)
NEXT_PUBLIC_ROOT_DOMAIN="localhost:3000"   # prod: mibookia.com
NEXT_PUBLIC_SITE_URL="http://localhost:3000"

# Integrations (optional locally)
RESEND_API_KEY="..."                   # booking emails
EMAIL_FROM_DOMAIN="..."                # sender domain for Resend
GITHUB_PAT="..."                       # in-app bug reports → GitHub issues
GITHUB_ISSUES_REPO="owner/repo"        # optional; default excalitech/booking-demo
NEXT_PUBLIC_GOOGLE_MAPS_API_KEY="..."  # shop location picker
```

### 3. Installation & Setup
```bash
npm install        # also runs `prisma generate` (postinstall)
npm run dev
```

### 4. Subdomains in local development
Each shop is served from its own subdomain: `<slug>.mibookia.com` in production and
`<slug>.localhost:3000` locally (browsers resolve `*.localhost` automatically). For
example, open `http://barberia-demo.localhost:3000`. Apex paths such as
`localhost:3000/barberia-demo` redirect to the subdomain. Sessions are per-subdomain
locally (cookies can't be shared across `localhost` subdomains); in production they
are shared across `.mibookia.com`.

After login, OWNER/STAFF members of the current shop go to `/admin` and everyone else
goes to the shop home `/`.

### 5. Scripts
| Command | Description |
| :--- | :--- |
| `npm run dev` | Start the dev server |
| `npm run build` | Generate the Prisma client and build (fails on type errors) |
| `npm run lint` | Run ESLint |

### 6. Database migrations
> [!WARNING]
> The migration history in `prisma/migrations/` does **not** fully describe the
> database: several tables were created with `prisma db push`. Do not run
> `prisma migrate dev` against a shared database until the history is baselined —
> see "Database baseline" in `TODO.md`.

## 📜 Standards & Design Patterns

To maintain a premium, multi-tenant experience, all developers MUST adhere to the following:

- **Timezone Management:** The canonical timezone for this project is `America/Costa_Rica`. Use `@/lib/date-utils` (`toCRDate`, `combineDateAndTime`) for all date transformations.
- **Security & Validation:** EVERY Server Action MUST use a **Zod schema** for input validation and the `requireAdmin(shopId)` guard for administrative routes to ensure multi-tenant isolation.
- **UI Stability:** To prevent layout shifts (jumping UI) during `Suspense` resolution, keep high-level layout elements (headers, "Create" buttons) at the **Page level (Server Component)** rather than inside suspended Client Components.
- **Data Integrity:** Historical pricing and service names are preserved via JSON snapshots in the `serviceDetails` field. Always use `@/lib/appointment-pricing.ts` (`calculateAppointmentPrice`, `getAppointmentServicesName`) to resolve prices and names.
- **Aesthetics:** Strictly follow the **Glassmorphism** design system (`.glass-card`) using `oklch` tokens. Never use hardcoded hex/rgb colors.
- **I18n & Terminology:** Use `@/lib/dictionaries` (`getTerminology`) to fetch dynamic labels (e.g., "Staff" vs "Barbero") based on the shop's `businessType`.
