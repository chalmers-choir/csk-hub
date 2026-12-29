import { randomBytes } from "node:crypto"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

const command = process.argv.slice(2)
if (!command.length) throw new Error("Supply a test command")

// Stack mode already uses a configured, local Garage.
if (command.includes("--stack"))
  process.exit(await Bun.spawn(command, { stdin: "inherit", stdout: "inherit", stderr: "inherit" }).exited)

const image = "dxflrs/garage:v2.6.0@sha256:4b5a318fc9fe2fbec5d3af590eeafe05d83492e6411266fa0b9e215c20264013"
const name = `hub-test-garage-${randomBytes(8).toString("hex")}`
let child: Bun.Subprocess | undefined
let interrupted = 0
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    interrupted = signal === "SIGINT" ? 130 : 143
    child?.kill(signal)
  })
}

const directory = await mkdtemp(join(tmpdir(), "hub-garage-"))

async function docker(...args: string[]) {
  if (interrupted && args[0] !== "rm") throw new Error("Garage setup interrupted")
  const result = Bun.spawn(["docker", ...args], { stdout: "pipe", stderr: "pipe" })
  const [output, status] = await Promise.all([
    new Response(result.stdout).text(),
    result.exited,
    new Response(result.stderr).text()
  ])
  if (status !== 0) throw new Error(`Garage fixture failed during docker ${args[0]}`)
  return output.trim()
}

const garage = (...args: string[]) => docker("exec", name, "/garage", ...args)
let exit = 1
try {
  const config = join(directory, "garage.toml")
  await writeFile(
    config,
    `metadata_dir = "/var/lib/garage/meta"
data_dir = "/var/lib/garage/data"
db_engine = "lmdb"
replication_factor = 1
rpc_bind_addr = "127.0.0.1:3901"
rpc_public_addr = "127.0.0.1:3901"
rpc_secret = "${randomBytes(32).toString("hex")}"

[s3_api]
s3_region = "garage"
api_bind_addr = "0.0.0.0:3900"
`
  )
  await docker(
    "run",
    "--rm",
    "--detach",
    "--name",
    name,
    "--publish",
    "127.0.0.1::3900",
    "--mount",
    `type=bind,source=${config},target=/etc/garage.toml,readonly`,
    "--tmpfs",
    "/var/lib/garage",
    "--env",
    "RUST_LOG=error",
    image
  )
  let node: string | undefined
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      const id = (await garage("node", "id")).split("@")[0]
      await garage("status")
      if (id) {
        node = id
        break
      }
    } catch {
      if (interrupted) break
    }
    await Bun.sleep(200)
  }
  if (!node) throw new Error("Garage fixture startup timed out")
  await garage("layout", "assign", "-z", "test", "-c", "1G", node)
  await garage("layout", "apply", "--version", "1")
  const port = (await docker("port", name, "3900/tcp")).split(":").at(-1)
  if (!port || !/^\d+$/.test(port)) throw new Error("Garage fixture did not publish a loopback port")
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !/^(AWS_|S3_|OTHER_S3_|GARAGE_)/.test(key))
  )
  Object.assign(env, { S3_ENDPOINT: `http://127.0.0.1:${port}`, S3_REGION: "garage", TEST_GARAGE: "1" })
  for (const prefix of ["S3_", "OTHER_S3_"]) {
    const bucket = `fixture-${randomBytes(8).toString("hex")}`
    const key = `GK${randomBytes(12).toString("hex")}`
    const secret = randomBytes(32).toString("hex")
    await garage("bucket", "create", bucket)
    await garage("key", "import", "--yes", "-n", bucket, key, secret)
    await garage("bucket", "allow", "--read", "--write", "--key", key, bucket)
    Object.assign(env, {
      [`${prefix}BUCKET`]: bucket,
      [`${prefix}ACCESS_KEY_ID`]: key,
      [`${prefix}SECRET_ACCESS_KEY`]: secret
    })
  }
  if (!interrupted) {
    child = Bun.spawn(command, { env, stdin: "inherit", stdout: "inherit", stderr: "inherit" })
    exit = await child.exited
    child = undefined
  }
} catch (error) {
  if (!interrupted) throw error
} finally {
  await docker("rm", "-f", name).catch(() => {})
  await rm(directory, { recursive: true, force: true })
}
process.exit(interrupted || exit)
