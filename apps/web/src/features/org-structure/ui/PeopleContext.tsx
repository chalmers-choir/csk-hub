import type { IsoDate } from "@csk-hub/shared/core/dates"
import type { Person } from "@csk-hub/shared/features/org-structure/model"
import { createContext, type ReactNode, useContext } from "react"

type People = { people: Person[]; today: IsoDate }

const PeopleContext = createContext<People | null>(null)

/** Supplies a screen's dialogs with every active User, sent to the browser once, and the day they were read. */
export function PeopleProvider({ people, today, children }: People & { children: ReactNode }) {
  return <PeopleContext value={{ people, today }}>{children}</PeopleContext>
}

export function usePeople() {
  const people = useContext(PeopleContext)
  if (!people) throw new Error("usePeople needs a PeopleProvider.")
  return people
}
