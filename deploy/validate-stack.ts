/**
 * Validates a running local stack through its proxy, as a browser reaches it. Run it with
 * `deploy/local-stack.sh validate`, which supplies the stack's project and env file.
 *
 * Each check prints one line; the first failure exits non-zero. It creates one Admin per run
 * (`stack-check-…@example.test`) through the image's `admin bootstrap` command.
 *
 * The real-time checks queue outbox rows in the database, restart the API, start a second API
 * runner and a stand-in push provider beside the stack, and stop Redis for a moment, so run them
 * against a local stack only. They take about two minutes.
 */
import { createECDH, randomBytes } from "node:crypto"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

const here = fileURLToPath(new URL(".", import.meta.url))
const envFile = process.env.STACK_ENV ?? `${here}local.env`
const project = process.env.COMPOSE_PROJECT_NAME
const stackEnv = Object.fromEntries(
  readFileSync(envFile, "utf8")
    .split("\n")
    .filter((line) => /^[A-Z_]+=/.test(line))
    .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)])
)
const origin = new URL(stackEnv.APP_ORIGIN ?? "https://localhost:8443").origin

class CheckFailed extends Error {}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new CheckFailed(message)
}

/** fetch against the proxy; Caddy's local certificate is not in the system trust store. */
function request(path: string, init: RequestInit & { cookie?: string } = {}) {
  const headers = new Headers(init.headers)
  if (init.cookie) headers.set("cookie", init.cookie)
  return fetch(`${origin}${path}`, { ...init, headers, redirect: "manual", tls: { rejectUnauthorized: false } })
}

function cookiesFrom(response: Response) {
  return response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ")
}

/** Runs a docker compose command against the stack. */
function compose(args: string[]) {
  check(project, "COMPOSE_PROJECT_NAME is not set: run this through deploy/local-stack.sh validate")
  const result = Bun.spawnSync([
    "docker",
    "compose",
    "--project-name",
    project,
    "--file",
    `${here}compose.yml`,
    "--file",
    `${here}compose.local.yml`,
    "--env-file",
    envFile,
    ...args
  ])
  const stdout = result.stdout.toString()
  return { code: result.exitCode, stdout, output: `${stdout}${result.stderr}` }
}

/** Runs a command in a running service's container. */
function composeExec(args: string[]) {
  return compose(["exec", "-T", ...args])
}

/** Runs SQL in the stack's database as the schema owner and returns its unaligned output. */
function sql(query: string) {
  const database = stackEnv.POSTGRES_DB || "csk_hub"
  const result = composeExec(["postgres", "psql", "-U", "csk_hub", "-d", database, "-tAqc", query])
  check(result.code === 0, `SQL failed: ${query}\n${result.output}`)
  return result.stdout.trim()
}

async function eventually(condition: () => boolean, timeoutMs: number, message: string) {
  const deadline = Date.now() + timeoutMs
  while (!condition()) {
    check(Date.now() < deadline, `${message} within ${timeoutMs / 1000} seconds`)
    await Bun.sleep(250)
  }
}

function json(path: string, method: string, body: unknown, cookie: string, withOrigin = true) {
  return request(path, {
    method,
    cookie,
    headers: { "content-type": "application/json", ...(withOrigin ? { origin } : {}) },
    body: JSON.stringify(body)
  })
}

/** The checking Admin, signed in by the first checks and used by the real-time checks. */
let cookie = ""
let userId = ""
/** A stream position from before the later checks, to replay from. */
let earlierCursor = ""

/**
 * Queues outbox records for the checking Admin directly in the database, as a committed write on
 * any runner would, without a request that could wake delivery. A `body` makes each a notification
 * whose push is due after `pushInSeconds`; `leasedForSeconds` leaves it claimed by a runner that
 * has gone away.
 */
function enqueue({
  count = 1,
  body,
  pushInSeconds = 0,
  leasedForSeconds
}: {
  count?: number
  body?: string
  pushInSeconds?: number
  leasedForSeconds?: number
} = {}) {
  const kind = body ? "notification.created" : "unread.changed"
  const push = body ? `'${body}', now() + interval '${pushInSeconds} seconds'` : "null, null"
  const lease = leasedForSeconds ? `gen_random_uuid(), now() + interval '${leasedForSeconds} seconds'` : "null, null"
  return sql(
    `insert into activity_delivery (user_id, change, body, push_after, lease_token, lease_until)
     select '${userId}', '{"kind":"${kind}"}'::jsonb, ${push}, ${lease} from generate_series(1, ${count})
     returning id`
  ).split("\n")
}

function isPublished(ids: string[]) {
  const list = ids.map((id) => `'${id}'`).join(",")
  return (
    sql(`select count(*) from activity_delivery where id in (${list}) and published_at is not null`) === `${ids.length}`
  )
}

/** The checking Admin's event stream through the proxy, read frame by frame. */
async function openStream(lastEventId?: string) {
  const controller = new AbortController()
  const response = await request("/api/realtime/events", {
    cookie,
    headers: { "accept-encoding": "gzip, br, zstd", ...(lastEventId ? { "last-event-id": lastEventId } : {}) },
    signal: controller.signal
  })
  check(response.status === 200, `the event stream answered ${response.status}`)
  check(response.body, "the event stream has no body")
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  /** Waits for the next text matching `pattern` and consumes the stream up to it. */
  async function next(pattern: RegExp, timeoutMs: number, what: string) {
    const deadline = Date.now() + timeoutMs
    for (;;) {
      const match = buffer.match(pattern)
      if (match) {
        buffer = buffer.slice((match.index ?? 0) + match[0].length)
        return match
      }
      const remaining = deadline - Date.now()
      check(remaining > 0, `no ${what} within ${timeoutMs / 1000} seconds`)
      const chunk = await Promise.race([reader.read(), Bun.sleep(remaining).then(() => null)])
      if (!chunk) continue
      check(!chunk.done, `the stream closed before ${what}`)
      buffer += decoder.decode(chunk.value, { stream: true })
    }
  }
  return { response, next, close: () => controller.abort() }
}

function activityFrame(id: string) {
  return new RegExp(`id: (\\d+-\\d+)\\nevent: activity\\ndata: (\\{[^\\n]*"id":"${id}"[^\\n]*\\})\\n\\n`)
}

/** An allowed push service host name that only the stack's push sink answers to. */
const pushSinkHost = "stack-check-sink.push.services.mozilla.com"

const checks: Array<[string, () => Promise<void>]> = [
  [
    "the API reports itself healthy through the web server",
    async () => {
      const response = await request("/api/health")
      check(response.status === 200, `/api/health answered ${response.status}`)
      check((await response.json()).status === "ok", "/api/health did not report ok")
    }
  ],
  [
    "unknown API paths get the API's error, not the web app",
    async () => {
      for (const path of ["/api", "/api/does-not-exist", "/api/v1/does-not-exist"]) {
        const response = await request(path)
        check(response.status === 404, `${path} answered ${response.status}`)
        check((await response.json()).code === "NOT_FOUND", `${path} did not answer NOT_FOUND`)
      }
    }
  ],
  [
    "web paths, bookmarks and deep links get the SPA; missing files do not",
    async () => {
      const index = await (await request("/")).text()
      check(index.includes('<div id="root"'), "/ is not the SPA's index.html")
      for (const path of ["/login", "/events", `/events/${crypto.randomUUID()}`, "/admin/users?x=1", "/api-guide"]) {
        const response = await request(path)
        check(response.status === 200, `${path} answered ${response.status}`)
        check(response.headers.get("content-type")?.includes("text/html"), `${path} is not HTML`)
        check((await response.text()) === index, `${path} is not the SPA's index.html`)
      }
      const script = index.match(/src="(\/assets\/[^"]+\.js)"/)?.[1]
      check(script, "index.html names no script")
      const asset = await request(script)
      check(asset.status === 200, `${script} answered ${asset.status}`)
      check(asset.headers.get("cache-control")?.includes("immutable"), `${script} is not cached as immutable`)
      for (const path of ["/assets/missing.js", "/missing.png"]) {
        const response = await request(path)
        check(response.status === 404, `${path} answered ${response.status}, not 404`)
      }
    }
  ],
  [
    "pages and scripts are sent compressed, and sign-in answers are not",
    async () => {
      const encoding = async (path: string) =>
        (await request(path, { headers: { "accept-encoding": "br, gzip" } })).headers.get("content-encoding")
      const page = await request("/")
      const script = (await page.text()).match(/src="(\/assets\/[^"]+\.js)"/)?.[1]
      check(script, "index.html names no script")
      for (const path of ["/", script]) {
        const actual = await encoding(path)
        check(actual === "br", `${path} has content-encoding: ${actual}`)
      }
      const signIn = await encoding("/api/auth/.well-known/openid-configuration")
      check(!signIn, `the sign-in API has content-encoding: ${signIn}`)
    }
  ],
  [
    "pages, API responses and the service worker carry their security headers",
    async () => {
      for (const path of ["/", "/api/auth/ok", "/service-worker.js"]) {
        const { headers } = await request(path)
        for (const [name, value] of [
          ["x-content-type-options", "nosniff"],
          ["x-frame-options", "DENY"],
          ["referrer-policy", "strict-origin-when-cross-origin"]
        ] as const) {
          check(headers.get(name) === value, `${path} has ${name}: ${headers.get(name)}`)
        }
      }
      const policy = (await request("/")).headers.get("content-security-policy")
      check(policy?.includes("script-src 'self' 'sha256-"), `/ has content-security-policy: ${policy}`)
      const worker = await request("/service-worker.js")
      check(worker.status === 200, `/service-worker.js answered ${worker.status}`)
      for (const [name, value] of [
        ["content-type", "application/javascript; charset=utf-8"],
        ["cache-control", "no-cache, no-store, must-revalidate"],
        ["content-security-policy", "default-src 'self'; script-src 'self'"]
      ] as const) {
        check(worker.headers.get(name) === value, `/service-worker.js has ${name}: ${worker.headers.get(name)}`)
      }
    }
  ],
  [
    "OIDC discovery answers at both paths with the public origin as issuer",
    async () => {
      for (const path of [
        "/api/auth/.well-known/openid-configuration",
        "/.well-known/oauth-authorization-server/api/auth"
      ]) {
        const response = await request(path)
        check(response.status === 200, `${path} answered ${response.status}`)
        const metadata = await response.json()
        check(metadata.issuer === `${origin}/api/auth`, `${path} names the issuer ${metadata.issuer}`)
        check(metadata.token_endpoint?.startsWith(origin), `${path} names ${metadata.token_endpoint}`)
      }
    }
  ],
  [
    "an invited Admin signs in through Better Auth",
    async () => {
      const ok = await request("/api/auth/ok")
      check(ok.status === 200, `/api/auth/ok answered ${ok.status}`)
      const anonymous = await request("/api/v1/me")
      check(anonymous.status === 401, `/api/v1/me answered ${anonymous.status} without a session`)

      const email = `stack-check-${crypto.randomUUID().slice(0, 8)}@example.test`
      const invited = composeExec([
        "api",
        "bun",
        "cli.js",
        "admin",
        "bootstrap",
        "--email",
        email,
        "--name",
        "Stack Check",
        "--yes"
      ])
      check(invited.code === 0, `admin bootstrap failed:\n${invited.output}`)
      check(!invited.output.includes("/api/auth/reset-password/"), "the CLI printed an invitation token")
      const inbox = compose(["port", "mailpit", "8025"]).stdout.trim()
      check(/^127\.0\.0\.1:\d+$/.test(inbox), "expected a local Mailpit inbox")
      const api = `http://${inbox}/api/v1`
      const search = await fetch(`${api}/search?query=${encodeURIComponent(`to:${email}`)}`)
      const { messages } = await search.json()
      check(messages.length === 1, "expected one invitation in Mailpit")
      const captured = await fetch(`${api}/message/${messages[0].ID}`)
      const { Text } = await captured.json()
      const link = Text.match(/https?:\/\/[^\s"'\\]+\/api\/auth\/reset-password\/[^\s"'\\]+/)?.[0]
      check(link, "no password link in the captured invitation")
      check(new URL(link).origin === origin, `the invitation links to ${new URL(link).origin}, not ${origin}`)
      const opened = await request(new URL(link).pathname + new URL(link).search)
      check(opened.status === 302, `the password link answered ${opened.status}`)
      check(!cookiesFrom(opened), "the password link unexpectedly signed in the recipient")
      const token = new URL(opened.headers.get("location") ?? "", origin).searchParams.get("token")
      check(token, "password link did not supply a token")
      const password = randomBytes(24).toString("hex")
      const set = await json("/api/auth/reset-password", "POST", { token, newPassword: password }, "")
      check(set.status === 200, `setting the first password answered ${set.status}`)
      const signedIn = await json("/api/auth/sign-in/email", "POST", { email, password }, "")
      check(signedIn.status === 200, `password sign-in answered ${signedIn.status}`)
      cookie = cookiesFrom(signedIn)
      check(cookie, "password sign-in set no session cookie")
      const session = await request("/api/auth/get-session", { cookie })
      check((await session.json()).user.emailVerified === true, "the password link did not verify the address")
      const me = await request("/api/v1/me", { cookie })
      check(me.status === 200, `/api/v1/me answered ${me.status}`)
      const actor = await me.json()
      check(actor.isAdmin === true, "the signed-in User is not an Admin")
      userId = actor.userId
    }
  ],
  [
    "sign-in is rate-limited per client address, which only a trusted proxy may pass on",
    async () => {
      check(
        stackEnv.TRUSTED_PROXIES?.includes("127.0.0.1/32"),
        `${envFile} sets no TRUSTED_PROXIES with 127.0.0.1/32: run deploy/local-stack.sh up`
      )
      const body = JSON.stringify({ email: `nobody-${randomBytes(4).toString("hex")}@example.test`, password: "x" })
      // Better Auth allows three sign-in attempts per address in ten seconds.
      const fromHost = async (forwardedFor: string) =>
        (
          await request("/api/auth/sign-in/email", {
            method: "POST",
            headers: { "content-type": "application/json", origin, "x-forwarded-for": forwardedFor },
            body
          })
        ).status
      // Inside the web container the peer is loopback, which the local stack trusts as a proxy.
      const fromProxy = (forwardedFor: string) => {
        const result = composeExec([
          "web",
          "wget",
          "-S",
          "-O",
          "/dev/null",
          "--no-check-certificate",
          "--header",
          "Content-Type: application/json",
          "--header",
          `Origin: ${origin}`,
          "--header",
          `X-Forwarded-For: ${forwardedFor}`,
          "--post-data",
          body,
          "https://localhost:8443/api/auth/sign-in/email"
        ])
        return Number([...result.output.matchAll(/HTTP\/[\d.]+ (\d{3})/g)].at(-1)?.[1])
      }

      const spoofed = []
      for (const address of ["203.0.113.1", "203.0.113.2", "203.0.113.3", "203.0.113.4"]) {
        spoofed.push(await fromHost(address))
      }
      check(
        spoofed.slice(0, 3).every((status) => status !== 429) && spoofed[3] === 429,
        `a direct client claiming four addresses got ${spoofed.join(", ")}, not one shared limit`
      )

      const forwarded = ["198.51.100.1", "198.51.100.2", "198.51.100.3", "198.51.100.4"].map((address) =>
        fromProxy(`203.0.113.9, ${address}`)
      )
      check(
        forwarded.every((status) => status > 0 && status !== 429),
        `four clients forwarded by a trusted proxy got ${forwarded.join(", ")}, not a limit each`
      )
      const repeated = [1, 2, 3, 4].map(() => fromProxy("198.51.100.5"))
      check(repeated[3] === 429, `one client forwarded four times got ${repeated.join(", ")}`)

      // Let the host's window pass, so later sign-ins are not refused.
      await Bun.sleep(10_000)
    }
  ],
  [
    "event streams pass the proxy unbuffered and uncompressed, and outlive the heartbeat interval",
    async () => {
      const stream = await openStream()
      try {
        check(
          stream.response.headers.get("content-type") === "text/event-stream",
          "the stream is not text/event-stream"
        )
        check(!stream.response.headers.get("content-encoding"), "the proxy compressed the event stream")
        await stream.next(/event: ready\ndata: \{"reset":(true|false)\}\n\n/, 3_000, "ready event")
        // Nothing wakes the worker: it finds the record on its own poll and the frame arrives at once.
        const [id] = enqueue()
        const frame = await stream.next(activityFrame(id as string), 15_000, "activity for the queued record")
        earlierCursor = frame[1] as string
        await stream.next(/: heartbeat\n\n/, 1_000, "heartbeat after the batch")
        // An idle stream: the next heartbeat comes after Redis blocks for 15 seconds.
        await stream.next(/: heartbeat\n\n/, 20_000, "heartbeat on an idle stream")
      } finally {
        stream.close()
      }
    }
  ],
  [
    "an acknowledgement suppresses the push fallback, and a failed push is retried",
    async () => {
      // A controlled push provider: a container on the stack's network answers to a push service
      // host name (resolved by Docker, never on the internet) and refuses connections, so every push
      // to the subscription below fails in transport and is recorded on the subscription.
      const sink = `${project}-push-sink`
      const started = Bun.spawnSync([
        "docker",
        "run",
        "--detach",
        "--rm",
        "--name",
        sink,
        "--network",
        `${project}_default`,
        "--network-alias",
        pushSinkHost,
        "redis:7-alpine",
        "sleep",
        "300"
      ])
      check(started.exitCode === 0, `starting the push sink failed:\n${started.stderr}`)
      const ecdh = createECDH("prime256v1")
      ecdh.generateKeys()
      const subscription = sql(
        `insert into push_subscription (id, user_id, endpoint, p256dh, auth)
         values (gen_random_uuid()::text, '${userId}', 'https://${pushSinkHost}/stack-check',
           '${ecdh.getPublicKey().toString("base64url")}', '${randomBytes(16).toString("base64url")}')
         returning id`
      )
      const failures = () => Number(sql(`select failure_count from push_subscription where id = '${subscription}'`))
      const row = (id: string, column: string) => sql(`select ${column} from activity_delivery where id = '${id}'`)
      try {
        const [acknowledged] = enqueue({ body: "Stack check", pushInSeconds: 3 }) as [string]
        const foreign = await json("/api/realtime/ack", "POST", { id: acknowledged }, cookie, false)
        check(foreign.status === 403, `an acknowledgement without Origin answered ${foreign.status}`)
        const accepted = await json("/api/realtime/ack", "POST", { id: acknowledged }, cookie)
        check(accepted.status === 204, `the acknowledgement answered ${accepted.status}`)
        // Unacknowledged, the worker would wake at the push deadline and try the provider at once.
        await eventually(
          () => row(acknowledged, "published_at is not null and push_after < now() - interval '3 seconds'") === "t",
          20_000,
          "the acknowledged notification was not published, or its push deadline did not pass,"
        )
        check(failures() === 0, "the acknowledged notification still went to Web Push")

        const [unacknowledged] = enqueue({ body: "Stack check" }) as [string]
        await eventually(
          () => failures() >= 2 && row(unacknowledged, "push_completed_at is null") === "t",
          30_000,
          "the failed push was not retried"
        )
        check(row(unacknowledged, "push_after > now()") === "t", "the retry is not scheduled after a backoff")
      } finally {
        // Without a subscription the next retry settles the fallback (no active subscriptions).
        sql(`delete from push_subscription where id = '${subscription}'`)
        Bun.spawnSync(["docker", "rm", "--force", sink])
      }
    }
  ],
  [
    "a restarted API resumes pending work and takes over an abandoned lease, with no request",
    async () => {
      const stopped = compose(["stop", "api"])
      check(stopped.code === 0, `stopping the API failed:\n${stopped.output}`)
      const exit = Bun.spawnSync(["docker", "inspect", "--format", "{{.State.ExitCode}}", `${project}-api-1`])
      check(exit.stdout.toString().trim() === "0", `the API exited with ${exit.stdout} on SIGTERM`)
      check(compose(["logs", "api"]).output.includes("realtime.worker.stopped"), "the worker did not stop cleanly")
      const pending = enqueue()
      const abandoned = enqueue({ leasedForSeconds: 5 })
      const started = compose(["start", "api"])
      check(started.code === 0, `starting the API failed:\n${started.output}`)
      await eventually(() => isPublished(pending), 20_000, "the restarted API did not resume pending work")
      await eventually(() => isPublished(abandoned), 20_000, "the abandoned lease was not taken over")
      const healthy = compose(["up", "--detach", "--wait", "api"])
      check(healthy.code === 0, `the API did not become healthy again:\n${healthy.output}`)
    }
  ],
  [
    "two API runners deliver every record exactly once",
    async () => {
      const name = `${project}-api-second-runner`
      const second = compose(["run", "--detach", "--no-deps", "--name", name, "api"])
      check(second.code === 0, `starting a second runner failed:\n${second.output}`)
      try {
        const ids = enqueue({ count: 40 })
        await eventually(() => isPublished(ids), 30_000, "the runners did not publish every record")
        const identity = new Bun.CryptoHasher("sha256").update(userId).digest("hex")
        const key = `${stackEnv.REDIS_KEY_PREFIX || "csk-hub"}:activity:${identity}`
        const entries = composeExec(["redis", "redis-cli", "XRANGE", key, "-", "+"]).stdout.split("\n")
        for (const id of ids) {
          const copies = entries.filter((line) => line.trim() === id).length
          check(copies === 1, `record ${id} was published ${copies} times`)
        }
        const logs = Bun.spawnSync(["docker", "logs", name])
        check(`${logs.stdout}`.includes("realtime.worker.started"), "the second runner's worker did not start")
      } finally {
        Bun.spawnSync(["docker", "rm", "--force", name])
      }
    }
  ],
  [
    "publication retries while Redis is down, and a reconnecting stream replays it",
    async () => {
      const stopped = compose(["stop", "redis"])
      check(stopped.code === 0, `stopping Redis failed:\n${stopped.output}`)
      let id = ""
      try {
        id = enqueue()[0] as string
        await eventually(
          () => sql(`select attempts > 0 and published_at is null from activity_delivery where id = '${id}'`) === "t",
          15_000,
          "the worker did not attempt publication"
        )
      } finally {
        const started = compose(["up", "--detach", "--wait", "redis"])
        check(started.code === 0, `restarting Redis failed:\n${started.output}`)
      }
      await eventually(() => isPublished([id]), 30_000, "publication was not retried after Redis came back")
      const stream = await openStream(earlierCursor)
      try {
        await stream.next(/event: ready\ndata: \{"reset":false\}\n\n/, 3_000, "a ready event resuming the cursor")
        await stream.next(activityFrame(id), 3_000, "the replayed activity")
      } finally {
        stream.close()
      }
    }
  ],
  [
    "signing out needs Hub's Origin",
    async () => {
      const signOut = (from: string) =>
        request("/api/auth/sign-out", {
          method: "POST",
          cookie,
          headers: { "content-type": "application/json", origin: from },
          body: "{}"
        })
      const foreign = await signOut("https://attacker.invalid")
      check(foreign.status === 403, `a sign-out from another origin answered ${foreign.status}`)
      const own = await signOut(origin)
      check(own.status === 200, `sign-out answered ${own.status}: ${await own.text()}`)
      const after = await request("/api/v1/me", { cookie })
      check(after.status === 401, `/api/v1/me answered ${after.status} after signing out`)
    }
  ]
]

for (const [name, run] of checks) {
  try {
    await run()
    console.log(`✓ ${name}`)
  } catch (error) {
    console.error(`✖ ${name}\n  ${error instanceof Error ? error.message : error}`)
    process.exit(1)
  }
}
console.log(`The stack at ${origin} passed every check.`)
