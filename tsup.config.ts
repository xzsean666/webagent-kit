import { rmSync, readFileSync } from "node:fs";
import { chmod } from "node:fs/promises";
import { defineConfig } from "tsup";

const pkg = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8"),
) as { version: string };

if (!process.argv.includes("--watch") && !process.argv.includes("-w")) {
  rmSync("dist", { recursive: true, force: true });
}

const sharedDefine = {
  __WEBAGENT_VERSION__: JSON.stringify(pkg.version),
};

const sharedExternal = [/^@modelcontextprotocol\/sdk(\/.*)?$/];

export default defineConfig([
  {
    entry: {
      index: "src/index.ts",
      "adapters/agent": "src/adapters/agent/index.ts",
      "adapters/mcp": "src/adapters/mcp/index.ts",
    },
    format: ["esm", "cjs"],
    dts: true,
    clean: false,
    sourcemap: false,
    splitting: false,
    target: "node20",
    platform: "node",
    external: sharedExternal,
    define: sharedDefine,
  },
  {
    entry: {
      cli: "src/cli/index.ts",
    },
    format: ["esm"],
    dts: false,
    clean: false,
    sourcemap: false,
    splitting: false,
    target: "node20",
    platform: "node",
    external: sharedExternal,
    define: sharedDefine,
    banner: {
      js: "#!/usr/bin/env node",
    },
    async onSuccess() {
      await chmod("dist/cli.js", 0o755);
    },
  },
]);
