import { type AdministeredUser, listUsers, findExistingUserEmails as lookupEmails } from "@csk-hub/api-client"
import { queryOptions } from "@tanstack/react-query"
import { read } from "@/core/api-client/result"

export type UserListItem = AdministeredUser

export const usersQuery = queryOptions({
  queryKey: ["users"],
  queryFn: async () => (await read(listUsers())).items
})

/** Which of the emails already belong to a user, for an import's preview. */
export async function findExistingUserEmails(emails: string[]) {
  return (await read(lookupEmails({ body: { emails } }))).emails
}
