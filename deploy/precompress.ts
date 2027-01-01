import { promisify } from "node:util"
import { brotliCompress, constants, gzip } from "node:zlib"

// Writes a .br and a .gz beside each text file of a built web app, for Caddy's `precompressed`. The web server
// then sends finished files instead of compressing each one for every visitor.
//   bun deploy/precompress.ts <directory>

const [directory] = process.argv.slice(2)
if (!directory) throw new Error("Name the directory to compress.")

const MIN_BYTES = 1024
const brotli = promisify(brotliCompress)
const gzipped = promisify(gzip)

async function compress(path: string) {
  const content = Buffer.from(await Bun.file(path).arrayBuffer())
  if (content.length < MIN_BYTES) return
  const [br, gz] = await Promise.all([
    brotli(content, { params: { [constants.BROTLI_PARAM_SIZE_HINT]: content.length } }),
    gzipped(content, { level: 9 })
  ])
  await Promise.all([Bun.write(`${path}.br`, br), Bun.write(`${path}.gz`, gz)])
}

const files = await Array.fromAsync(new Bun.Glob("**/*.{css,html,js,json,svg,webmanifest}").scan(directory))
await Promise.all(files.map((file) => compress(`${directory}/${file}`)))
