import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { $ } from "bun"

const root = resolve(import.meta.dir, "../..")
const contract = "apps/api/openapi.json"
const client = "packages/api-client/src/generated"
const check = process.argv.includes("--check")
const output = check ? await mkdtemp(join(tmpdir(), "csk-openapi-")) : root

try {
  const contractPath = join(output, contract)
  await mkdir(dirname(contractPath), { recursive: true })
  await run($`bun run --cwd apps/api contract ${contractPath}`.cwd(root))
  await run($`bun install --frozen-lockfile`.cwd(import.meta.dir))
  await run($`bun run generate --input ${contractPath} --output ${join(output, client)}`.cwd(import.meta.dir))

  if (check) {
    const existing = await outputFiles(root)
    const regenerated = await outputFiles(output)
    const changes: string[] = []
    for (const path of new Set([...existing, ...regenerated])) {
      if (!existing.has(path) || !regenerated.has(path)) {
        changes.push(path)
        continue
      }
      const [current, expected] = await Promise.all([readFile(join(root, path)), readFile(join(output, path))])
      if (!current.equals(expected)) changes.push(path)
    }

    if (changes.length) {
      console.error(`Regeneration would change:\n${changes.sort().join("\n")}\n\nRun \`bun run api:generate\`.`)
      process.exitCode = 1
    } else {
      console.log("The API contract and client are up to date.")
    }
  }
} finally {
  if (check) await rm(output, { recursive: true, force: true })
}

/** A check prints a step's output only when the step fails. */
async function run(command: $.ShellPromise) {
  if (!check) return command
  const { exitCode, stdout, stderr } = await command.quiet().nothrow()
  if (exitCode === 0) return
  process.stderr.write(stdout)
  process.stderr.write(stderr)
  throw new Error("Regenerating the API contract and client failed.")
}

async function outputFiles(directory: string): Promise<Set<string>> {
  const files = new Set<string>()
  if (await Bun.file(join(directory, contract)).exists()) files.add(contract)
  for await (const file of new Bun.Glob(`${client}/**/*`).scan({ cwd: directory, dot: true })) {
    files.add(file)
  }
  return files
}
