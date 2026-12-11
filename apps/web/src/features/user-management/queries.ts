import {
  type AdministeredUser,
  getDeparturePreview,
  listUsers,
  findExistingUserEmails as lookupEmails
} from "@csk-hub/api-client"
import { queryOptions } from "@tanstack/react-query"
import { read } from "@/core/api-client/result"

export type UserListItem = Omit<AdministeredUser, "createdAt"> & { createdAt: Date }

export const usersQuery = queryOptions({
  queryKey: ["users"],
  queryFn: async (): Promise<UserListItem[]> =>
    (await read(listUsers())).items.map((item) => ({ ...item, createdAt: new Date(item.createdAt) }))
})

/** Which of the emails already belong to a user, for an import's preview. */
export async function findExistingUserEmails(emails: string[]) {
  return (await read(lookupEmails({ body: { emails } }))).emails
}

export const departurePreviewQueryKey = ["users", "departure"] as const

/** What marking the User Former today would end and cancel. */
export function departurePreviewQuery(userId: string) {
  return queryOptions({
    queryKey: [...departurePreviewQueryKey, userId],
    queryFn: () => read(getDeparturePreview({ path: { userId } })),
    staleTime: 0
  })
}
