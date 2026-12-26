#!/usr/bin/env node
import http from "node:http";

const args = process.argv.slice(2);
function getArg(name, fallback) {
  const idx = args.indexOf(name);
  if (idx !== -1 && idx + 1 < args.length) return args[idx + 1];
  return fallback;
}

const bind = getArg("--bind", "127.0.0.1");
const port = Number(getArg("--port", "0"));
const profile = getArg("--profile", "standard");
const behavior = process.env.FAKE_RUSTXNG_BEHAVIOR || "ok";

if (behavior === "exit-early") {
  process.stderr.write("simulated early crash\n");
  process.exit(1);
}

if (behavior === "bind-conflict-once") {
  const marker = process.env.FAKE_RUSTXNG_MARKER;
  const fs = await import("node:fs");
  if (marker && !fs.existsSync(marker)) {
    fs.writeFileSync(marker, "used");
    process.stderr.write("Error: Address already in use (os error 98)\n");
    process.exit(1);
  }
}

if (behavior === "spam-stderr") {
  // Emit > 100 KiB of stderr to verify pipe draining never deadlocks.
  for (let i = 0; i < 120; i++) {
    process.stderr.write("x".repeat(1024) + "\n");
  }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || "/", `http://${bind}:${port}`);
  if (url.pathname === "/healthz") {
    res.writeHead(200, { "content-type": "text/plain" });
    res.end("OK");
    return;
  }
  if (url.pathname === "/readyz") {
    if (behavior === "not-ready") {
      res.writeHead(503, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          ready: false,
          engines: 0,
          local_index: false,
          reasons: ["no local index for clean profile"],
        }),
      );
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        ready: true,
        engines: 3,
        local_index: false,
        reasons: [],
      }),
    );
    return;
  }
  if (url.pathname === "/search") {
    if (url.searchParams.get("format") !== "json") {
      res.writeHead(200, { "content-type": "text/html" });
      res.end("<html><body>HTML mode</body></html>");
      return;
    }
    const q = url.searchParams.get("q") || "";
    const maxResults = Number(url.searchParams.get("max_results") || "5");
    if (behavior === "crash-on-search") {
      res.destroy();
      process.exit(2);
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        query: q,
        results: [
          {
            title: `Fake result for ${q}`,
            url: "https://example.com/result-1",
            content: `Snippet for ${q} using profile ${profile} (max=${maxResults})`,
            engine: "fake-engine",
            engines: ["fake-engine"],
            score: 1.0,
          },
        ],
        number_of_results: 1,
        suggestions: [`${q} docs`],
        unresponsive_engines: [],
        search_mode: "external_only",
        fallback_used: false,
      }),
    );
    return;
  }
  res.writeHead(404);
  res.end("not found");
});

if (behavior === "ignore-sigterm") {
  process.on("SIGTERM", () => {
    process.stderr.write("ignoring SIGTERM\n");
  });
} else {
  process.on("SIGTERM", () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 200).unref();
  });
}

server.listen(port, bind, () => {
  process.stderr.write(`fake-rustxng listening on ${bind}:${port} (${profile})\n`);
});
