#!/usr/bin/env bun
import { runCli } from "@/cli/cli"
import { developmentCommands } from "./commands"

// `bun run ops`: the maintenance console from a checkout, with its development commands.
process.exit(await runCli(process.argv.slice(2), developmentCommands))
