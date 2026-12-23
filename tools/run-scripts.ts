/**
 * Runs package scripts one after another and ends with which passed and which failed:
 *
 *   bun tools/run-scripts.ts lint "test:e2e --forbid-only"
 *
 * Every script runs even when an earlier one fails, and the tools print straight to the terminal, so
 * their colours and their GitHub Actions annotations work.
 */
const scripts = process.argv.slice(2)
if (scripts.length === 0) throw new Error("Name at least one package script to run.")

const bold = (text: string) => (Bun.enableANSIColors ? `\x1b[1m${text}\x1b[0m` : text)
const color = (name: "green" | "red", text: string) =>
  Bun.enableANSIColors ? `${Bun.color(name, "ansi")}${text}\x1b[0m` : text

const results: { script: string; passed: boolean; seconds: string }[] = []
for (const script of scripts) {
  console.log(`\n${bold(`=== ${script} ===`)}`)
  const start = performance.now()
  const child = Bun.spawn([process.execPath, "run", "--silent", ...script.split(" ")], {
    stdio: ["inherit", "inherit", "inherit"]
  })
  const passed = (await child.exited) === 0
  results.push({ script, passed, seconds: ((performance.now() - start) / 1000).toFixed(1) })
}

const width = Math.max(...scripts.map((script) => script.length))
console.log(`\n${bold("=== Summary ===")}`)
for (const { script, passed, seconds } of results) {
  console.log(`${passed ? color("green", "pass") : color("red", "FAIL")}  ${script.padEnd(width)}  ${seconds} s`)
}
process.exit(results.every(({ passed }) => passed) ? 0 : 1)

export {}
