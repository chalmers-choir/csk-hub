import { type GetHealthResponse, getHealth } from "@csk-hub/api-client"
import { queryOptions, useQuery } from "@tanstack/react-query"
import { read } from "./result"

export type Environment = GetHealthResponse["environment"]

const environmentQuery = queryOptions({
  queryKey: ["runtime", "environment"],
  queryFn: async () => (await read(getHealth({ cache: "no-store" }))).environment,
  staleTime: Infinity
})

/** Where the API runs, or undefined until it has answered. */
export function useEnvironment(): Environment | undefined {
  return useQuery(environmentQuery).data
}
