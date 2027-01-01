import { readdirSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import babel from "@rolldown/plugin-babel"
import tailwindcss from "@tailwindcss/vite"
import { tanstackRouter } from "@tanstack/router-plugin/vite"
import react, { reactCompilerPreset } from "@vitejs/plugin-react"
import { defineConfig, loadEnv, type Plugin } from "vite"

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url))

/** Server code the browser bundle must never reach: the API owns the database and secrets. */
const SERVER_ONLY = new Set(["pg", "redis", "web-push", "nodemailer", "drizzle-orm"])

const webOnly: Plugin = {
  name: "csk-hub:web-only",
  enforce: "pre",
  resolveId(id, importer) {
    if (SERVER_ONLY.has(id)) this.error(`${importer ?? "The web app"} imports server code ("${id}").`)
  }
}

/**
 * The web app: a static SPA in `dist`, served beside the API under one origin. In development Vite
 * proxies the API's paths to the API process (API_DEV_ORIGIN). It reads the repository's `.env`, as
 * the API does; only `VITE_` variables reach the browser.
 */
export default defineConfig(({ mode }) => {
  const envDir = path("../..")
  const env = { ...loadEnv(mode, envDir, ""), ...process.env }
  const sourceVersion = readFileSync(path("../../VERSION"), "utf8").trim()
  // Event streams pass through unbuffered; the API sees the browser's own Origin.
  const proxy = { target: env.API_DEV_ORIGIN || `http://localhost:${env.PORT || 3101}`, xfwd: true }
  return {
    plugins: [
      webOnly,
      // File-based routes (paths in tsr.config.json); it regenerates the committed routeTree.gen.ts.
      // It must come before react(). A page's screen and its skeleton load together, on demand.
      tanstackRouter({
        target: "react",
        autoCodeSplitting: true,
        codeSplittingOptions: {
          defaultBehavior: [["component", "pendingComponent"], ["errorComponent"], ["notFoundComponent"]]
        }
      }),
      tailwindcss(),
      react(),
      babel({ presets: [reactCompilerPreset()] })
    ],
    resolve: {
      alias: [
        { find: /^@\//, replacement: path("./src/") },
        { find: /^@messages\//, replacement: path("./messages/") },
        { find: /^@csk-hub\/shared\//, replacement: path("../../packages/shared/src/") }
      ]
    },
    envDir,
    define: {
      HUB_VERSION: JSON.stringify(env.APP_VERSION || sourceVersion),
      HUB_SOURCE_VERSION: JSON.stringify(sourceVersion),
      HUB_RELEASES: JSON.stringify(
        readdirSync(path("../../releases"))
          .filter((name) => name.endsWith(".json"))
          .map((name) => JSON.parse(readFileSync(path(`../../releases/${name}`), "utf8")))
      )
    },
    build: {
      outDir: "dist",
      emptyOutDir: true,
      sourcemap: true,
      // Without it, the passkey library runs before the polyfill it imports, and the settings page doesn't open.
      rolldownOptions: { output: { strictExecutionOrder: true } }
    },
    server: {
      port: Number(env.WEB_DEV_PORT || 3000),
      strictPort: true,
      proxy: { "/api": proxy, "/.well-known": proxy }
    }
  }
})
