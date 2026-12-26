import net from "node:net";

/**
 * Probes an ephemeral free loopback port using node:net.
 */
export function findFreePort(host = "127.0.0.1"): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once("error", reject);
    const normalizedHost = host.trim().replace(/^\[|\]$/g, "");
    server.listen(0, normalizedHost, () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        server.close(() => reject(new Error("Failed to determine free port.")));
        return;
      }
      const { port } = addr;
      server.close((closeErr) => {
        if (closeErr) reject(closeErr);
        else resolve(port);
      });
    });
  });
}
