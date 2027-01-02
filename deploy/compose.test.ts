import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"

type Service = {
  image?: string
  command?: string[]
  restart?: string
  depends_on?: Record<string, { condition: string }>
  environment?: Record<string, string>
  ports?: string[]
  stop_grace_period?: string
  healthcheck?: { disable?: boolean }
}

function read(name: string) {
  return readFileSync(new URL(name, import.meta.url), "utf8")
}

const stack = Bun.YAML.parse(read("compose.yml")) as { services: Record<string, Service> }
const { api, web, migrate, postgres, redis, garage } = stack.services as Record<string, Service>
const caddyfile = read("Caddyfile")

describe("Compose stack", () => {
  test("the API does not start unless migrate has completed successfully", () => {
    expect(api?.depends_on?.migrate).toEqual({ condition: "service_completed_successfully" })
  })

  test("migrate runs once, unattended, after the database is healthy, and is never restarted", () => {
    // The image's db:migrate script is `bun cli.js migrate --yes` (deploy/Dockerfile).
    expect(migrate?.command).toEqual(["bun", "run", "db:migrate"])
    expect(read("Dockerfile")).toContain(`"db:migrate": "bun cli.js migrate --yes"`)
    expect(migrate?.restart).toBe("no")
    expect(migrate?.depends_on?.postgres).toEqual({ condition: "service_healthy" })
  })

  test("the local stack selects its environment without baking it into the runtime image", () => {
    expect(read("Dockerfile")).toContain("ENV NODE_ENV=production")
    expect(read("Dockerfile")).not.toMatch(/\bENVIRONMENT=/)
    expect(api?.environment?.ENVIRONMENT).toBe("test")
    expect(api?.environment?.CSK_RUNTIME_DISPOSABLE).toBe("true")
    expect(migrate?.environment?.CSK_RUNTIME_DISPOSABLE).toBeUndefined()
    expect(migrate?.environment?.ENVIRONMENT).toBe("test")
  })

  test("migrate has no health check: it is a job, not the API server its image also runs", () => {
    expect(migrate?.healthcheck).toEqual({ disable: true })
  })

  test("the API image runs migrate and the API; the web image is built and versioned apart", () => {
    expect(migrate?.image).toBeDefined()
    expect(api?.image).toBe(migrate?.image as string)
    expect(api?.command).toEqual(["bun", "api.js"])
    expect(web?.image).toBeDefined()
    expect(web?.image).not.toBe(api?.image as string)
  })

  test("only the web server publishes a port; everything else stays on the private network", () => {
    for (const service of [postgres, redis, garage, migrate, api]) expect(service?.ports).toBeUndefined()
    expect(web?.ports).toHaveLength(1)
    expect(Object.keys(stack.services).sort()).toEqual(["api", "garage", "migrate", "postgres", "redis", "web"])
  })

  test("only the API needs the private Garage bucket", () => {
    expect(api?.depends_on?.garage).toEqual({ condition: "service_healthy" })
    expect(api?.environment?.S3_ENDPOINT).toBe("http://garage:3900")
    expect(api?.environment?.S3_BUCKET).toBe("csk-hub-local")
    expect(migrate?.environment?.S3_ENDPOINT).toBeUndefined()
  })

  test("migrate owns the schema while the API connects as the data-only runtime role", () => {
    const owner = migrate?.environment?.DATABASE_URL as string
    const runtime = migrate?.environment?.POSTGRES_RUNTIME_URL as string
    // Unexpanded `${...}` passwords make these invalid URLs, so read the user name directly.
    const user = (url: string) => url.match(/^postgresql:\/\/([^:]+):/)?.[1]
    expect(user(runtime)).toBeDefined()
    expect(user(runtime)).not.toBe(user(owner))
    expect(api?.environment?.DATABASE_URL).toBe(runtime)
    expect(api?.environment?.POSTGRES_RUNTIME_URL).toBeUndefined()
  })

  test("the optional Service Client pair reaches only the API runtime", () => {
    for (const key of ["API_CLIENT_ID", "API_CLIENT_SECRET"]) {
      expect(api?.environment?.[key]).toBeDefined()
      expect(migrate?.environment?.[key]).toBeUndefined()
      expect(web?.environment?.[key]).toBeUndefined()
    }
  })

  test("the web server holds no application secrets", () => {
    expect(Object.keys(web?.environment ?? {})).toEqual(["SITE_ADDRESS", "TRUSTED_PROXIES"])
  })

  test("services reach each other by service name", () => {
    expect(api?.environment?.REDIS_URL).toBe("redis://redis:6379")
    expect(api?.environment?.DATABASE_URL).toContain("@postgres:5432/")
    expect(caddyfile).toMatch(/reverse_proxy api:3000/)
  })

  test("the API has time to finish its work before it is killed", () => {
    expect(Number.parseInt(String(api?.stop_grace_period), 10)).toBeGreaterThanOrEqual(30)
  })

  test("local development keeps the Mailpit inbox and SMTP listener on loopback", () => {
    const dev = Bun.YAML.parse(read("compose.dev.yml")) as { services: Record<string, Service> }
    expect(Object.keys(dev.services).sort()).toEqual(["mailpit", "postgres", "redis"])
    expect(dev.services.mailpit?.ports).toEqual(["127.0.0.1:1025:1025", "127.0.0.1:8025:8025"])
  })
})

describe("web server routes", () => {
  test("API and discovery paths go to the API; only other paths fall back to the SPA", () => {
    expect(caddyfile).toContain("@api path /api /api/* /.well-known/*")
    expect(caddyfile).toMatch(/handle @api \{\s*reverse_proxy api:3000/)
    expect(caddyfile.indexOf("try_files {path} /index.html")).toBeGreaterThan(caddyfile.indexOf("handle @api"))
    // A missing asset or file answers 404 rather than the page.
    expect(caddyfile).toMatch(/@file path_regexp [^\n]*\\\.\[/)
  })

  test("the API learns the client's address only from configured proxies, none by default", () => {
    expect(caddyfile).toMatch(/servers \{\s*trusted_proxies static \{\$TRUSTED_PROXIES\}\s*trusted_proxies_strict/)
    expect(web?.environment?.TRUSTED_PROXIES).toMatch(/^\$\{TRUSTED_PROXIES:-\}$/)
    expect(caddyfile.match(/reverse_proxy api:3000/g)?.length).toBe(2)
    expect(caddyfile.match(/header_up X-Forwarded-For \{client_ip\}/g)?.length).toBe(2)
  })

  test("the content security policy allows the page's own inline script", () => {
    const page = read("../apps/web/index.html")
    const scripts = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(([, script = ""]) => script)
    expect(scripts).toHaveLength(1)
    for (const script of scripts) {
      const hash = new Bun.CryptoHasher("sha256").update(script).digest("base64")
      expect(caddyfile).toContain(`script-src 'self' 'sha256-${hash}'`)
    }
  })

  test("static files and the data API are compressed; sign-in answers and event streams are not", () => {
    expect(read("Dockerfile")).toContain("bun deploy/precompress.ts apps/web/dist")
    expect(caddyfile.match(/file_server \{\s*precompressed br gzip/g)).toHaveLength(2)
    expect(caddyfile.match(/^\s*encode\b.*$/gm)?.map((line) => line.trim())).toEqual(["encode @data gzip"])
    expect(caddyfile).toContain("@data path /api/v1/*")
  })

  test("event streams reach the API unbuffered, with a read timeout above the 15-second keep-alive", () => {
    const realtime = caddyfile.match(/handle \/api\/realtime\/\* \{([\s\S]*?)\n\t\}/)?.[1] ?? ""
    expect(realtime).toMatch(/reverse_proxy api:3000/)
    expect(realtime).toMatch(/flush_interval -1/)
    expect(realtime).not.toMatch(/\bencode\b/)
    expect(Number(realtime.match(/read_timeout (\d+)s/)?.[1])).toBeGreaterThan(15)
  })
})
