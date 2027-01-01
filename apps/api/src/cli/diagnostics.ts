import { checkFeatures, type FailureReason, type FeatureResult } from "@/core/feature-checks"
import { configuredDatabase } from "./database"

const reasons: Record<FailureReason, string> = {
  "invalid-settings": "missing or invalid settings",
  "missing-settings": "missing settings",
  connection: "connection failed",
  refused: "connection refused",
  closed: "connection closed",
  "host-not-found": "host not found",
  timeout: "no answer",
  tls: "TLS could not be negotiated",
  "sign-in-refused": "sign-in refused",
  "database-not-found": "the database does not exist",
  "unexpected-answer": "unexpected answer",
  "invalid-key": "the private key is not valid",
  "key-mismatch": "the public and private keys are not a pair",
  "key-missing": "some Messages were encrypted with a key that is missing here",
  unknown: "failed"
}

/** Checks this runtime's settings and services, and prints a line for each. */
export async function diagnostics(): Promise<number> {
  const { env, invalid, results } = await checkFeatures()
  const host = configuredDatabase()?.host ?? "not set"
  console.log(`Environment ${env.ENVIRONMENT ?? "unknown"} · Hub ${env.APP_VERSION ?? "unknown"} · database ${host}`)

  console.log(invalid.length > 0 ? `✗ Settings: missing or invalid ${invalid.join(", ")}` : "✓ Settings")
  for (const result of results) console.log(describe(result))

  const count = (state: FeatureResult["state"]) => results.filter((result) => result.state === state).length
  const passed = count("ok") + (invalid.length > 0 ? 0 : 1)
  const failed = count("failed") + (invalid.length > 0 ? 1 : 0)
  console.log(`${passed} passed, ${failed} failed, ${count("off")} disabled`)
  return failed > 0 ? 1 : 0
}

function describe(result: FeatureResult): string {
  const time = result.durationMs === undefined ? "" : ` (${result.durationMs} ms)`
  switch (result.state) {
    case "ok":
      return `✓ ${result.feature}${time}`
    case "off":
      return `– ${result.feature}: ${result.missing.length > 0 ? `${result.missing.join(", ")} not set` : "log mode"}`
    case "failed":
      if (result.detail) return `✗ ${result.feature}: ${result.detail}`
      return `✗ ${result.feature}: ${reasons[result.reason]}. Check ${result.settings.join(", ")}.${time}`
  }
}
