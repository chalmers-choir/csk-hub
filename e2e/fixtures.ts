import { availableParallelism } from "node:os"

/**
 * Where the journeys run in dev mode: the web app on E2E_PORT, the API beside it on E2E_API_PORT. They
 * default to ports of their own, so the journeys run beside `bun run dev` (3000 and 3101).
 */
export const E2E_PORT = Number(process.env.E2E_PORT ?? 3200)
export const E2E_API_PORT = Number(process.env.E2E_API_PORT ?? E2E_PORT + 1)
export const E2E_PASSWORD = "journey-test-password"

/** The origin the journeys open: the local Compose stack with `--stack`, otherwise the web app that `run.ts` built. */
export const E2E_ORIGIN = process.env.E2E_BASE_URL ?? `http://localhost:${E2E_PORT}`

/** Where the journeys' OIDC client receives its answer. The browser never reaches it: journeys intercept it. */
export const E2E_OIDC_REDIRECT_URI = "https://oidc-client.example.test/callback"

export type E2EUser = { id: string; email: string; name: string; username: string }

/**
 * How many Playwright workers run the journeys: `bun run test:e2e --workers=N` (or `-j N`) overrides
 * it. The stack keeps one, because its sign-in rate limits count every worker's sign-ins together.
 */
export function e2eWorkers(args: string[], stack: boolean) {
  for (const [index, arg] of args.entries()) {
    const value =
      arg.match(/^(?:--workers|-j)=(.+)$/)?.[1] ?? (["--workers", "-j"].includes(arg) ? args[index + 1] : undefined)
    if (value) {
      const workers = Number(value)
      if (!Number.isInteger(workers) || workers < 1) throw new Error(`Give --workers a whole number, not ${value}.`)
      return workers
    }
  }
  // Six is where the long serial journeys start to set the pace.
  return stack ? 1 : Math.min(6, availableParallelism())
}

/**
 * Users and clients the runner seeds into the journey database, one set per worker: journeys in
 * different workers never sign in as the same User, so unread counts and feeds stay their own.
 */
export type E2EFixtures = {
  /** An ordinary member. */
  alto: E2EUser
  /** Another ordinary member. */
  tenor: E2EUser
  /** An Admin. */
  admin: E2EUser
  /** A member who sends in the messaging journeys, so only they change these two members' unread counts. */
  writer: E2EUser
  /** The member who reads and answers `writer`. */
  reader: E2EUser
  /** A member who writes Posts in the News journeys, as themself and as a Group they lead. */
  author: E2EUser
  /** A member of the Posts journeys' audience, so only those journeys change their News badge. */
  listener: E2EUser
  /** A member who organises Events for a gig group in the Events journeys. */
  organiser: E2EUser
  /** A member of the Events journeys' audience, who answers their Events. */
  singer: E2EUser
  /** A conductor appointed only by the Events journeys. */
  conductor: E2EUser
  /** A Hub OIDC client for the authorization-code flow, registered by `admin`. */
  oidcClient: { clientId: string; name: string }
}
