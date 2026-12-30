import { afterAll, expect, setDefaultTimeout, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { createServer, type Server, type Socket } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createSecureContext, TLSSocket } from "node:tls"
import * as webpush from "web-push"
import { createTestDatabase, describeWithDatabase } from "../../test/database"
import { conversation, message } from "../core/db/schema/messaging"
import { encrypt, parseKeys } from "../core/encryption"
import { cliEnvironment, runCli } from "./test-support"

setDefaultTimeout(30_000)

const vapid = webpush.generateVAPIDKeys()
const secrets = ["hunter2", vapid.privateKey]
const closers: (() => void)[] = []
afterAll(() => {
  for (const close of closers) close()
})

/** Runs the shipped entrypoint against services that nothing listens on unless `environment` names one. */
async function diagnose(environment: Record<string, string>) {
  const { code, output } = await runCli(
    ["diagnostics"],
    {
      ...cliEnvironment.auth,
      APP_ORIGIN: "http://localhost:3000",
      DATABASE_URL: "postgresql://hub:hunter2@127.0.0.1:1/hub",
      REDIS_URL: "",
      ...environment
    },
    { entry: ["src/cli/index.ts"] }
  )
  for (const secret of secrets) expect(output).not.toContain(secret)
  return { code, output }
}

async function listen(onConnection: (socket: Socket) => void) {
  const sockets = new Set<Socket>()
  const server: Server = createServer((socket) => {
    sockets.add(socket)
    socket.on("close", () => sockets.delete(socket))
    socket.on("error", () => {})
    onConnection(socket)
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  closers.push(() => {
    for (const socket of sockets) socket.destroy()
    server.close()
  })
  return { port: (server.address() as { port: number }).port, sockets }
}

/** An SMTP server that offers STARTTLS, accepts one password and records every command. */
async function smtpServer(password: string) {
  const folder = mkdtempSync(join(tmpdir(), "csk-smtp-"))
  closers.push(() => rmSync(folder, { recursive: true, force: true }))
  const [key, cert] = [join(folder, "key.pem"), join(folder, "cert.pem")]
  const generated = Bun.spawnSync([
    ...["openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes"],
    ...["-days", "2", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost", "-keyout", key, "-out", cert]
  ])
  expect(generated.exitCode).toBe(0)
  const secureContext = createSecureContext({ key: await Bun.file(key).text(), cert: await Bun.file(cert).text() })

  const commands: string[] = []
  function serve(socket: Socket, secure: boolean) {
    socket.on("error", () => {})
    socket.on("data", (data) => {
      const line = data.toString().trim()
      commands.push(line.split(" ")[0]?.toUpperCase() ?? "")
      if (line.startsWith("EHLO")) socket.write(`250-localhost\r\n250 ${secure ? "AUTH PLAIN" : "STARTTLS"}\r\n`)
      else if (line === "STARTTLS") {
        socket.removeAllListeners("data")
        socket.write("220 ready\r\n")
        serve(new TLSSocket(socket, { isServer: true, secureContext }), true)
      } else if (line.startsWith("AUTH PLAIN")) {
        const given = Buffer.from(line.slice("AUTH PLAIN ".length), "base64").toString().split("\0")[2]
        socket.write(given === password ? "235 ok\r\n" : "535 bad credentials for hunter2\r\n")
      } else socket.end("221 bye\r\n")
    })
  }
  const { port } = await listen((socket) => {
    socket.write("220 localhost\r\n")
    serve(socket, false)
  })
  return {
    commands,
    environment: {
      NODE_EXTRA_CA_CERTS: cert,
      EMAIL_MODE: "smtp",
      SMTP_HOST: "localhost",
      SMTP_PORT: String(port),
      SMTP_USERNAME: "hub@example.test",
      SMTP_FROM: "hub@example.test"
    }
  }
}

test("features that are off are disabled, and a failed check does not hide the others", async () => {
  const { code, output } = await diagnose({})
  expect(output).toContain("database 127.0.0.1:1/hub")
  expect(output).toContain("✓ Settings")
  expect(output).toMatch(/✗ Database: connection refused\. Check DATABASE_URL\. \(\d+ ms\)/)
  expect(output).toContain("– Email: log mode")
  expect(output).toContain("– Push notifications: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY not set")
  expect(output).toContain("– Live updates: REDIS_URL not set")
  expect(output).toContain("1 passed, 2 failed, 3 disabled")
  expect(code).toBe(1)
})

test("missing and invalid settings fail by name", async () => {
  const { code, output } = await diagnose({
    BETTER_AUTH_SECRET: "a-secret",
    MESSAGE_ENCRYPTION_KEYS: "hunter2",
    REDIS_URL: "http://hunter2",
    EMAIL_MODE: "smtp",
    SMTP_USERNAME: "hub@example.test",
    VAPID_PUBLIC_KEY: vapid.publicKey
  })
  expect(output).toContain("✗ Settings: missing or invalid REDIS_URL, MESSAGE_ENCRYPTION_KEYS")
  expect(output).toContain("✗ Live updates: missing or invalid settings. Check REDIS_URL.")
  expect(output).toContain("✗ Email: SMTP_HOST must be a hostname or IP address")
  expect(output).toContain("✗ Push notifications: missing settings. Check VAPID_PRIVATE_KEY.")
  expect(code).toBe(1)
})

test("diagnostics reports an unknown deployment environment rather than a default in a production image", async () => {
  const { code, output } = await diagnose({ NODE_ENV: "production", ENVIRONMENT: "" })
  expect(output).toContain("Environment unknown")
  expect(output).toContain("✗ Settings: missing or invalid ENVIRONMENT")
  expect(code).toBe(1)
})

test("push keys must be a pair", async () => {
  const pair = { VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey }
  expect((await diagnose(pair)).output).toContain("✓ Push notifications")
  const other = webpush.generateVAPIDKeys().publicKey
  expect((await diagnose({ ...pair, VAPID_PUBLIC_KEY: other })).output).toContain(
    "✗ Push notifications: the public and private keys are not a pair"
  )
})

test("services that accept a connection and never answer time out", async () => {
  const silent = await listen(() => {})
  const { code, output } = await diagnose({
    DATABASE_URL: `postgresql://hub:hunter2@127.0.0.1:${silent.port}/hub`,
    REDIS_URL: `redis://:hunter2@127.0.0.1:${silent.port}`,
    EMAIL_MODE: "smtp",
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: String(silent.port),
    SMTP_USERNAME: "hub@example.test",
    SMTP_PASSWORD: "hunter2",
    SMTP_FROM: "hub@example.test"
  })
  for (const name of ["Database", "Live updates", "Email"]) {
    expect(output).toMatch(new RegExp(`✗ ${name}: no answer`))
  }
  expect(code).toBe(1)
})

test("Redis must accept the sign-in and answer PING", async () => {
  const redis = async (greeting: string) => {
    const { port } = await listen((socket) =>
      socket.on("data", (data) => {
        // One reply per command in the batch; every command is an array of bulk strings.
        for (const command of data.toString().split(/(?=\*\d+\r\n)/)) {
          socket.write(/PING/i.test(command) ? "+PONG\r\n" : /HELLO|AUTH/i.test(command) ? greeting : "+OK\r\n")
        }
      })
    )
    return (await diagnose({ REDIS_URL: `redis://:hunter2@127.0.0.1:${port}` })).output
  }
  expect(await redis("+OK\r\n")).toContain("✓ Live updates")
  expect(await redis("-WRONGPASS invalid password hunter2\r\n")).toContain("✗ Live updates: sign-in refused")
})

test("email is checked by signing in, and nothing is sent", async () => {
  const { commands, environment } = await smtpServer("hunter2")
  expect((await diagnose({ ...environment, SMTP_PASSWORD: "hunter2" })).output).toContain("✓ Email")
  expect(commands).toContain("AUTH")
  expect((await diagnose({ ...environment, SMTP_PASSWORD: "wrong" })).output).toContain("✗ Email: sign-in refused")
  expect(commands).not.toContain("MAIL")
})

test("an unauthenticated relay must negotiate TLS", async () => {
  const commands: string[] = []
  const { port } = await listen((socket) => {
    socket.write("220 localhost\r\n")
    socket.on("data", (data) => {
      commands.push(data.toString().trim().split(" ")[0]?.toUpperCase() ?? "")
      socket.write(commands.at(-1) === "STARTTLS" ? "500 unsupported\r\n" : "250 localhost\r\n")
    })
  })
  const settings = {
    EMAIL_MODE: "smtp",
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: String(port),
    SMTP_FROM: "hub@example.test"
  }
  expect((await diagnose(settings)).output).toContain("✗ Email: connection failed")
  expect(commands).toContain("STARTTLS")
  expect(commands).not.toContain("AUTH")
})

const database = await createTestDatabase()

describeWithDatabase("with PostgreSQL", database, ({ db, url, drop }) => {
  afterAll(() => drop())

  test("a working database passes, and a refused sign-in fails", async () => {
    const passed = await diagnose({ DATABASE_URL: url })
    expect(passed.output).toContain("✓ Database")
    expect(passed.output).toContain("3 passed, 0 failed, 3 disabled")
    expect(passed.code).toBe(0)

    const refused = new URL(url)
    refused.password = "hunter2"
    expect((await diagnose({ DATABASE_URL: refused.toString() })).output).toContain("✗ Database: sign-in refused")
  })

  test("a key that Messages still need must be there", async () => {
    const [created] = await db.insert(conversation).values({ kind: "direct" }).returning({ id: conversation.id })
    const [oldKey, newKey] = ["11".repeat(32), "22".repeat(32)]
    await db.insert(message).values({
      conversationId: created?.id as string,
      sequence: 1,
      text: encrypt("Hej!", "a-message", parseKeys(oldKey)),
      idempotencyKey: "a-key"
    })
    const check = async (keys: string) => (await diagnose({ DATABASE_URL: url, MESSAGE_ENCRYPTION_KEYS: keys })).output
    expect(await check(`${newKey},${oldKey}`)).toContain("✓ Messages")
    expect(await check(newKey)).toContain("✗ Messages: some Messages were encrypted with a key that is missing here")
  })
})
