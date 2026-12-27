import type { AddressInfo } from "node:net";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import express from "express";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createBackend } from "../src/backend.js";
import { mount } from "../src/http.js";
import { createMcpServer } from "../src/mcp.js";

const config = { backendAddress: "http://backend.test", backendKey: "bk", mcpKey: "mk" };
const ID = "11111111-1111-4111-8111-111111111111";

async function connect(respond: (url: URL, init: RequestInit) => Response) {
  const calls: { url: URL; init: RequestInit }[] = [];
  vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
    calls.push({ url, init });
    return respond(url, init);
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createMcpServer(createBackend(config)).connect(serverSide);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(clientSide);
  return { client, calls };
}

afterEach(() => vi.unstubAllGlobals());

describe("tools", () => {
  it("exposes the planned CRUD surface", async () => {
    const { client } = await connect(() => Response.json([]));
    const names = (await client.listTools()).tools.map((t) => t.name);
    for (const name of [
      "list_decks", "get_deck", "create_deck", "update_deck", "delete_deck", "move_deck",
      "search_cards", "get_card", "create_card", "create_cards_bulk", "update_card",
      "delete_card", "move_card", "suspend_card", "unsuspend_card", "reset_card",
      "list_comments", "add_comment", "update_comment", "delete_comment",
      "upload_media", "get_media", "delete_media", "get_due_summary", "get_deck_stats",
    ]) {
      expect(names).toContain(name);
    }
  });

  it("forwards the API key and marks agent comments", async () => {
    const { client, calls } = await connect(() =>
      Response.json({ id: ID, card_id: ID, body_html: "<p>x</p>", body_text: "x" }),
    );
    await client.callTool({ name: "add_comment", arguments: { card_id: ID, body: "x" } });
    expect(calls[0].url.href).toBe(`http://backend.test/api/v1/cards/${ID}/comments`);
    expect(calls[0].init.headers).toMatchObject({ "X-API-Key": "bk" });
    expect(JSON.parse(String(calls[0].init.body))).toMatchObject({
      author: "agent",
      format: "markdown",
    });
  });

  it("requires confirmation to delete a deck", async () => {
    const { client, calls } = await connect(() => new Response(null, { status: 204 }));
    const refused = await client.callTool({ name: "delete_deck", arguments: { deck_id: ID } });
    expect(refused.isError).toBe(true);
    expect(calls).toHaveLength(0);
    await client.callTool({ name: "delete_deck", arguments: { deck_id: ID, confirm: true } });
    expect(calls[0].url.searchParams.get("cascade")).toBe("true");
  });

  it("reports backend errors and returns images as image content", async () => {
    const { client } = await connect((url) =>
      url.pathname.includes("/media/")
        ? new Response(new Uint8Array([1, 2]), { headers: { "content-type": "image/png" } })
        : Response.json({ detail: "Card not found" }, { status: 404 }),
    );
    const failed = await client.callTool({ name: "get_card", arguments: { card_id: ID } });
    expect(failed.isError).toBe(true);
    expect(JSON.stringify(failed.content)).toContain("Card not found");
    const image = await client.callTool({ name: "get_media", arguments: { media_id: ID } });
    expect(image.content).toEqual([{ type: "image", data: "AQI=", mimeType: "image/png" }]);
  });
});

describe("http", () => {
  it("rejects requests without the bearer token", async () => {
    const server = mount(express(), config).listen(0);
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
    const init = {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    };
    expect((await fetch(url, init)).status).toBe(401);
    const ok = await fetch(url, {
      ...init,
      headers: { ...init.headers, authorization: "Bearer mk" },
    });
    expect(ok.status).toBe(200);
    server.close();
  });

  it("refuses hosts that are not on the allow list", async () => {
    const server = mount(express(), { ...config, allowedHosts: ["example.test"] }).listen(0);
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/health`;
    expect((await fetch(url)).status).toBe(421);
    server.close();
  });
});
