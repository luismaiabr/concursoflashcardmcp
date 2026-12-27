import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

export interface Config {
  backendAddress: string;
  backendKey: string;
  mcpKey: string;
  allowedHosts?: string[];
}

const DEFAULT_HOSTS = ["localhost", "127.0.0.1", "concursoflashcardmcp.vercel.app"];

/** Host names this server answers to; Vercel's own deployment URLs are always included. */
export function allowedHosts(): string[] {
  const { ALLOWED_HOSTS, VERCEL_URL, VERCEL_BRANCH_URL, VERCEL_PROJECT_PRODUCTION_URL } =
    process.env;
  return [
    ...DEFAULT_HOSTS,
    ...(ALLOWED_HOSTS?.split(",") ?? []),
    VERCEL_URL,
    VERCEL_BRANCH_URL,
    VERCEL_PROJECT_PRODUCTION_URL,
  ].flatMap((host) => (host?.trim() ? [host.trim().toLowerCase()] : []));
}

// Used on Vercel when BACKEND_ADDRESS is not set.
const PRODUCTION_BACKEND = "https://concursoflashcardback.vercel.app";

export function loadConfig(): Config {
  // Local development only; on Vercel the variables come from project settings.
  const envFile = fileURLToPath(new URL("../.env", import.meta.url));
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const need = (name: string) => {
    const value = process.env[name]?.trim();
    if (!value) throw new Error(`Missing environment variable ${name}`);
    return value;
  };
  return {
    backendAddress: (
      (process.env.VERCEL && !process.env.BACKEND_ADDRESS?.trim() ? PRODUCTION_BACKEND : undefined) ??
      need("BACKEND_ADDRESS")
    ).replace(/\/+$/, ""),
    backendKey: need("BACKEND_KEY"),
    mcpKey: need("MCP_KEY"),
    allowedHosts: allowedHosts(),
  };
}
