import { applicationOrigin, type DeploymentTier } from "@chalmers-choir/runtime"
import { type GetHealthResponse, getHealth } from "@csk-hub/api-client"
import { queryOptions, useQuery } from "@tanstack/react-query"
import { read } from "./result"

export type Environment = GetHealthResponse["environment"]

const environmentQuery = queryOptions({
  queryKey: ["runtime", "environment"],
  queryFn: async () => (await read(getHealth({ cache: "no-store" }))).environment,
  staleTime: Infinity
})

const deployedTiers = ["development", "staging", "production"] as const satisfies readonly DeploymentTier[]

export function environmentForOrigin(origin: string): DeploymentTier | undefined {
  return deployedTiers.find((tier) => origin === applicationOrigin("csk-hub", tier))
}

/** Runtime validates deployed origins against their environment. Only local and other origins need the API. */
export function useEnvironment(): Environment | undefined {
  const deployed = environmentForOrigin(window.location.origin)
  const reported = useQuery({ ...environmentQuery, enabled: deployed === undefined }).data
  return deployed ?? reported
}
