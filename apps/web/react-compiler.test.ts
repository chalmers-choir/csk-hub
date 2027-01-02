import { transformAsync } from "@babel/core"
import { expect, test } from "bun:test"

// The compiler skips what it can't handle without a word. With Babel 8 that is every component with a default parameter.
test("React Compiler handles components with default parameters", async () => {
  const source = "export function Names({ names = [] }) { return <p>{names.join()}</p> }"
  const compiled = await transformAsync(source, {
    filename: "Names.jsx",
    babelrc: false,
    configFile: false,
    parserOpts: { plugins: ["jsx"] },
    plugins: ["babel-plugin-react-compiler"]
  })
  expect(compiled?.code).toContain("react/compiler-runtime")
})
