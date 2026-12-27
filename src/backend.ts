import type { Config } from "./config.js";

export class BackendError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

type Query = Record<string, string | number | boolean | string[] | undefined>;

export function createBackend(config: Pick<Config, "backendAddress" | "backendKey">) {
  async function send(method: string, path: string, body?: unknown, query?: Query) {
    const url = new URL(`${config.backendAddress}/api/v1${path}`);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value === undefined) continue;
      for (const item of [value].flat()) url.searchParams.append(key, String(item));
    }
    const res = await fetch(url, {
      method,
      headers: {
        "X-API-Key": config.backendKey,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(55_000),
    });
    if (!res.ok) {
      const text = await res.text();
      let detail: unknown = text;
      try {
        detail = JSON.parse(text).detail ?? text;
      } catch {
        // not JSON; keep the raw text
      }
      const message = typeof detail === "string" ? detail : JSON.stringify(detail);
      throw new BackendError(res.status, `Backend ${res.status}: ${message.slice(0, 1000)}`);
    }
    return res;
  }

  return {
    async json<T = unknown>(method: string, path: string, body?: unknown, query?: Query) {
      const res = await send(method, path, body, query);
      return (res.status === 204 ? undefined : await res.json()) as T;
    },
    async bytes(path: string) {
      const res = await send("GET", path);
      return {
        data: Buffer.from(await res.arrayBuffer()),
        contentType: res.headers.get("content-type") ?? "application/octet-stream",
      };
    },
  };
}

export type Backend = ReturnType<typeof createBackend>;
