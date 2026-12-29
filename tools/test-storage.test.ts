import { expect, test } from "bun:test"
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  test(`Garage fixture forwards ${signal} and removes its container and configuration`, async () => {
    const dir = await mkdtemp(join(tmpdir(), "fixture-test-"))
    try {
      await writeFile(
        join(dir, "docker"),
        `#!/bin/sh
case "$1" in
  exec) echo "node@localhost" ;;
  port) echo "127.0.0.1:12345" ;;
  rm) touch "$TMPDIR/removed" ;;
esac
`,
        { mode: 0o700 }
      )
      const fixture = Bun.spawn(
        [
          process.execPath,
          "tools/test-storage.ts",
          process.execPath,
          "-e",
          `
        process.on("${signal}", () => {
          require("node:fs").writeFileSync(process.env.TMPDIR + "/forwarded", "")
          process.exit(0)
        })
        console.log("ready")
        setTimeout(() => process.exit(1), 3000)
      `
        ],
        {
          env: { ...process.env, TMPDIR: dir, PATH: `${dir}:${process.env.PATH}` },
          stdout: "pipe"
        }
      )
      const reader = fixture.stdout.getReader()
      const { value } = await reader.read()
      expect(new TextDecoder().decode(value).trim()).toBe("ready")
      fixture.kill(signal)
      expect(await fixture.exited).toBe(signal === "SIGINT" ? 130 : 143)
      expect((await readdir(dir)).sort()).toEqual(["docker", "forwarded", "removed"])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
}
