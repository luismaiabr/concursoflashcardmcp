import { createHash, timingSafeEqual } from "node:crypto";

import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import express, { type Express, type RequestHandler } from "express";

import { createBackend } from "./backend.js";
import { allowedHosts, type Config } from "./config.js";
import { createMcpServer } from "./mcp.js";

const digest = (value: string) => createHash("sha256").update(value).digest();

export function mount(app: Express, config: Config): Express {
  const backend = createBackend(config);
  const expected = digest(`Bearer ${config.mcpKey}`);
  const auth: RequestHandler = (req, res, next) => {
    if (timingSafeEqual(digest(req.headers.authorization ?? ""), expected)) return next();
    res.status(401).set("WWW-Authenticate", "Bearer").json({ error: "Unauthorized" });
  };

  app.disable("x-powered-by");
  const hosts = new Set(config.allowedHosts ?? allowedHosts());
  app.use((req, res, next) => {
    if (hosts.has((req.hostname ?? "").toLowerCase())) return next();
    res.status(421).json({ error: "Host not allowed" });
  });
  app.get("/health", (_req, res) => void res.json({ status: "ok" }));

  // Stateless: a fresh server per request, so any serverless instance can answer.
  app.post("/mcp", auth, express.json({ limit: "4.5mb" }), async (req, res) => {
    const server = createMcpServer(backend);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on("close", () => void server.close());
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      console.error(error);
      if (!res.headersSent) res.status(500).json({ error: "Internal server error" });
    }
  });
  app.all("/mcp", auth, (_req, res) => void res.status(405).set("Allow", "POST").end());
  return app;
}
