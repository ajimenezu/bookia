import { NextResponse } from "next/server"
import { getAdminUser } from "@/lib/auth-utils"
import { z } from "zod"

const bugReportSchema = z.object({
  url: z.string().trim().min(1, "URL requerida").max(2000),
  title: z.string().trim().min(3, "El título debe tener al menos 3 caracteres").max(200),
  description: z.string().trim().min(10, "La descripción debe tener al menos 10 caracteres").max(10000),
  metadata: z.object({
    userAgent: z.string().optional(),
    timestamp: z.string().optional(),
  }).optional(),
  imageUrls: z.array(z.string()).optional(),
})

export async function POST(req: Request) {
  try {
    const adminUser = await getAdminUser()

    if (!adminUser || !adminUser.user) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 })
    }

    const hasPermission = ["SUPER_ADMIN", "OWNER", "STAFF"].includes(adminUser.role) || 
      (adminUser.memberships && adminUser.memberships.some(m => ["SUPER_ADMIN", "OWNER", "STAFF"].includes(m.role)))

    if (!hasPermission) {
      return NextResponse.json({ error: "No tienes permisos para realizar esta acción" }, { status: 403 })
    }

    const rawBody = await req.json()
    const parsed = bugReportSchema.safeParse(rawBody)

    if (!parsed.success) {
      // { fieldName: ["message", ...] } — consumed by components/admin/report-bug-modal.tsx
      const { fieldErrors } = z.flattenError(parsed.error)
      console.error("Bug report validation failed:", fieldErrors)
      return NextResponse.json({ error: "Datos de formulario inválidos", details: fieldErrors }, { status: 400 })
    }

    const { url, title, description, metadata, imageUrls } = parsed.data

    const githubPat = process.env.GITHUB_PAT
    if (!githubPat) {
      console.error("[report-bug] GITHUB_PAT is not set; cannot create the GitHub issue")
      return NextResponse.json(
        { error: "El envío de reportes no está configurado en este servidor (falta GITHUB_PAT)." },
        { status: 500 },
      )
    }

    // Prepare Markdown body
    let issueBody = `**URL:** ${url}\n\n**Descripción:**\n${description}\n\n`
    
    if (imageUrls && imageUrls.length > 0) {
      issueBody += `**Archivos Adjuntos:**\n`
      imageUrls.forEach((imgUrl: string) => {
        issueBody += `![Imagen Adjunta](${imgUrl})\n`
      })
      issueBody += `\n`
    }

    issueBody += `---\n**Metadata del Sistema:**\n`
    issueBody += `- **Usuario:** ${adminUser.user.email} (${adminUser.role})\n`
    issueBody += `- **Fecha:** ${new Date(metadata?.timestamp || Date.now()).toLocaleString("es-CR", { timeZone: "America/Costa_Rica" })}\n`
    issueBody += `- **User Agent:** ${metadata?.userAgent || "Desconocido"}\n`

    // "owner/repo" that receives the issues.
    const issuesRepo = process.env.GITHUB_ISSUES_REPO || "excalitech/booking-demo"

    const response = await fetch(`https://api.github.com/repos/${issuesRepo}/issues`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${githubPat}`,
        "Accept": "application/vnd.github.v3+json",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        title: `[Bug Report] ${title}`,
        body: issueBody,
        labels: ["beta-feedback"]
      })
    })

    if (!response.ok) {
      const errorText = await response.text()
      console.error(`[report-bug] GitHub API ${response.status} creating issue in ${issuesRepo}:`, errorText)
      return NextResponse.json(
        { error: `No se pudo crear el reporte en GitHub (error ${response.status}).` },
        { status: 502 },
      )
    }

    const responseData = await response.json()

    return NextResponse.json({ success: true, issueUrl: responseData.html_url })

  } catch (error) {
    console.error("Error in report-bug route:", error)
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 })
  }
}
