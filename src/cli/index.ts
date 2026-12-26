import { runCli } from "./commands.js";

const code = await runCli();
process.exitCode = code;
