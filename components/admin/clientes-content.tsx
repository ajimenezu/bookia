import { ClientesInfiniteList } from "./clientes-infinite-list"
import { getTerminology, BusinessType } from "@/lib/dictionaries"
import { countClients, fetchClientRows } from "@/lib/clients"

interface ClientesContentProps {
  shopId: string
  businessType: BusinessType
  q?: string
}

export async function ClientesContent({ shopId, businessType, q }: ClientesContentProps) {
  const t = getTerminology(businessType)

  const [clients, totalCount] = await Promise.all([
    fetchClientRows(shopId, { q, take: 10, unnamedLabel: `${t.client} sin nombre` }),
    countClients(shopId, q)
  ])

  return (
    <>
      <div className="mb-4">
        <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/60">
          {q ? `${totalCount} resultados encontrados` : `${totalCount} ${t.clientPlural.toLowerCase()} registrados`}
        </p>
      </div>

      <ClientesInfiniteList 
        initialClients={clients}
        shopId={shopId}
        businessType={businessType}
        q={q}
        terminology={t}
      />
    </>
  )
}
