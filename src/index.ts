// Vercel detects this file as the Express entry point and serves the default export.
import express from "express";

import { loadConfig } from "./config.js";
import { mount } from "./http.js";

const app = mount(express(), loadConfig());

if (!process.env.VERCEL) {
  const port = Number(process.env.PORT ?? 3001);
  app.listen(port, () => console.log(`MCP server on http://localhost:${port}/mcp`));
}

export default app;
