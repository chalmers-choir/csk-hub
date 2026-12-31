import type { OidcClient } from "@csk-hub/api-client"
import { useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { ApiRegistry } from "./api-registry/ApiRegistry"
import { ClientList } from "./clients/ClientList"
import type { ApiResource } from "./queries"

type Tab = "applications" | "registry"

/** The applications that use Hub to sign in or to reach its APIs, and the APIs they can be given access to. */
export function OidcClients({ clients, resources }: { clients: OidcClient[]; resources: ApiResource[] }) {
  const t = useTranslations("OidcClients")
  const [tab, setTab] = useState<Tab>("applications")
  const tabs = [
    { id: "applications", count: clients.length },
    { id: "registry", count: resources.length }
  ] as const

  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-1 border-b pb-3">
        {tabs.map(({ id, count }) => (
          <Button
            key={id}
            variant={tab === id ? "default" : "ghost"}
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
          >
            {t(id)} <span className="tabular-nums">{count}</span>
          </Button>
        ))}
      </div>
      {/* Both stay mounted, so a search or a half-filled form is still there after a look at the other tab. */}
      <div hidden={tab !== "applications"}>
        <ClientList clients={clients} resources={resources} />
      </div>
      <div hidden={tab !== "registry"}>
        <ApiRegistry clients={clients} resources={resources} />
      </div>
    </div>
  )
}
