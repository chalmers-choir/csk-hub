import { beforeAll, describe, expect, test } from "bun:test"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { dirname, join, relative, resolve, sep } from "node:path"
import { projectFiles } from "archunit"

// Paths are relative to this package, wherever the test runner started.
const root = import.meta.dir

function sourceFiles(dir: string): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`
    if (entry.isDirectory()) return sourceFiles(path)
    return /\.tsx?$/.test(entry.name) ? [path] : []
  })
}

/** Every module specifier a file names, including type-only and dynamic imports and module mocks. */
function specifiers(file: string): string[] {
  const source = readFileSync(join(root, file), "utf8")
  return [
    ...source.matchAll(/(?:\bfrom|\bimport|\bimport\(|\brequire\(|mock\.module\()\s*\(?\s*["']([^"'\n]+)["']/g)
  ].map(([, specifier]) => specifier as string)
}

/** The part of the app a source file belongs to, such as `features/events`, `core/auth` or `app`. */
function areaOf(path: string) {
  return path.split("/").slice(0, -1).slice(0, 2).join("/")
}

function isSourceFile(path: string) {
  return statSync(join(root, "src", path), { throwIfNoEntry: false })?.isFile() ?? false
}

/** Imports that name a neighbour by alias, or climb out of their area with `../`. */
function misplacedImports(file: string): string[] {
  const from = relative("src", file)

  return specifiers(file).filter((specifier) => {
    const aliased = specifier.startsWith("@/")
    if (!aliased && !specifier.startsWith(".")) return false

    const target = aliased ? specifier.slice(2) : join(dirname(from), specifier)
    // JSON such as the release notes lives outside the package, where no alias reaches.
    if (target.startsWith("..")) return target.startsWith("../test/")

    const module = ["", ".ts", ".tsx", "/index.ts"].map((ending) => target + ending).find(isSourceFile)
    // A script that a test runs in another process names its modules from there.
    if (!module) return false

    return aliased === (areaOf(from) === areaOf(module))
  })
}

/** The feature a file belongs to, or null when it sits outside `src/features`. */
function featureOwning(file: string): string | null {
  return file.match(/^src\/features\/([\w.-]+)\//)?.[1] ?? null
}

/**
 * Subfeature entrypoints are legitimate targets, so a path counts as public when the
 * directory it names has an `index.ts`. A (sub)feature's `queries` module is public too: route
 * loaders import query options through it, so the screens stay in the chunk the router loads on
 * demand. Anything else is a deep implementation import.
 */
function isEntrypoint(sourceRoot: string, feature: string, subpath: string): boolean {
  if (/(^|\/)queries$/.test(subpath)) return existsSync(join(root, sourceRoot, "features", feature, `${subpath}.ts`))
  return existsSync(join(root, sourceRoot, "features", feature, subpath, "index.ts"))
}

describe("web architecture rules", () => {
  // Archunit parses the project once and caches the graph for every later rule. Pay for
  // that parse here, under a timeout sized for it, rather than in whichever rule runs first.
  beforeAll(async () => {
    await projectFiles().inPath("src/**").shouldNot().dependOnFiles().inPath("node_modules/**").check()
  }, 30_000)

  test("should not have circular dependencies", async () => {
    expect(await projectFiles().inFolder("src/**").should().haveNoCycles().check()).toEqual([])
  })

  test("never imports the API", () => {
    const forbidden = [resolve(root, "../api")]
    const violations = [...sourceFiles("src"), ...sourceFiles("test")].flatMap((file) =>
      specifiers(file)
        .filter((specifier) => {
          if (/^@csk-hub\/api(\/|$)/.test(specifier)) return true
          if (!specifier.startsWith(".")) return false
          const target = resolve(root, dirname(file), specifier)
          return forbidden.some((dir) => target === dir || target.startsWith(dir + sep))
        })
        .map((specifier) => `${file} -> ${specifier}`)
    )

    expect(violations).toEqual([])
  })

  // `ROUTES` lists the URLs the API sends to people. Web pages link with route-tree paths.
  // `route-meta.test.ts` is the exception: it checks that each of those URLs reaches a route.
  test("never imports the server's ROUTES", () => {
    const violations = [...sourceFiles("src"), ...sourceFiles("test")]
      .filter((file) => file !== "src/app/route-meta.test.ts")
      .flatMap((file) =>
        specifiers(file)
          .filter((specifier) => specifier === "@csk-hub/shared/core/navigation/site")
          .map((specifier) => `${file} -> ${specifier}`)
      )

    expect(violations).toEqual([])
  })

  // `@/` must resolve inside the web app: an alias with no web file would name API code.
  test("every aliased import names a web module", () => {
    const violations = [...sourceFiles("src"), ...sourceFiles("test")].flatMap((file) =>
      specifiers(file)
        .filter((specifier) => specifier.startsWith("@/"))
        .filter((specifier) => {
          const target = join(root, "src", specifier.slice(2))
          return !["", ".ts", ".tsx", "/index.ts", "/index.tsx"].some((suffix) => existsSync(target + suffix))
        })
        .map((specifier) => `${file} -> ${specifier}`)
    )

    expect(violations).toEqual([])
  })

  // A relative import says "this is mine", an alias says "this comes from elsewhere", so a feature moves as a whole.
  test("imports are relative inside a feature and aliased outside it", () => {
    const violations = sourceFiles("src")
      // shadcn writes its own components with aliases.
      .filter((file) => !file.startsWith("src/shared/ui/base/") && file !== "src/app/routeTree.gen.ts")
      .flatMap((file) => misplacedImports(file).map((specifier) => `${file} -> ${specifier}`))

    expect(violations).toEqual([])
  })

  test("core does not depend on features", async () => {
    expect(
      await projectFiles().inPath("src/core/**").shouldNot().dependOnFiles().inPath("src/features/**").check()
    ).toEqual([])
  })

  test("shared does not depend on core", async () => {
    expect(
      await projectFiles().inPath("src/shared/**").shouldNot().dependOnFiles().inPath("src/core/**").check()
    ).toEqual([])
  })

  test("shared does not depend on features", async () => {
    expect(
      await projectFiles().inPath("src/shared/**").shouldNot().dependOnFiles().inPath("src/features/**").check()
    ).toEqual([])
  })

  // Keeps the design language in `shared/ui`: a screen names a role such as `text-success`, never a shade of its own.
  test("screens take their colours from the theme", () => {
    const shade = /\b(?:bg|text|border|ring|fill|stroke|from|via|to|shadow)-[a-z]+-(?:50|[1-9]00|950)\b/
    const violations = sourceFiles("src")
      .filter((file) => !file.startsWith("src/shared/ui/"))
      .filter((file) => shade.test(readFileSync(join(root, file), "utf8")))

    expect(violations).toEqual([])
  })

  test("only core i18n imports the i18n library", () => {
    const violations = sourceFiles("src")
      .filter((file) => !file.startsWith("src/core/i18n/"))
      .filter((file) => specifiers(file).some((specifier) => /^use-intl(\/|$)/.test(specifier)))

    expect(violations).toEqual([])
  })

  test("features are reached only through a public entrypoint", () => {
    const violations = sourceFiles("src").flatMap((file) => {
      const owner = featureOwning(file)
      const source = readFileSync(join(root, file), "utf8")
      return [...source.matchAll(/from\s+"(@|@csk-hub\/shared)\/features\/([\w.-]+)\/([^"]+)"/g)]
        .filter(([, alias, feature, subpath]) => {
          const sourceRoot = alias === "@" ? "src" : "../../packages/shared/src"
          return feature !== owner && !isEntrypoint(sourceRoot, feature as string, subpath as string)
        })
        .map(([, alias, feature, subpath]) => `${file} -> ${alias}/features/${feature}/${subpath}`)
    })

    expect(violations).toEqual([])
  })

  test("only the request session helper calls auth.api.getSession", () => {
    const violations = sourceFiles("src")
      .filter((file) => file !== "")
      .filter((file) => /\bauth\s*\.\s*api\s*\.\s*getSession\s*\(/.test(readFileSync(join(root, file), "utf8")))

    expect(violations).toEqual([])
  })
})
