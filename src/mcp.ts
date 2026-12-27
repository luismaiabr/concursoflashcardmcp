import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult, ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

import type { Backend } from "./backend.js";
import { type Card, type Comment, compactCard, compactComment } from "./format.js";

const id = z.uuid();
const format = z
  .enum(["markdown", "html"])
  .default("markdown")
  .describe("Format of the text fields. Embed uploaded images as ![alt](media:<media_id>)");
const includeHtml = z.boolean().default(false).describe("Also return the stored HTML");

const cardFields = {
  front: z.string().min(1).describe("Front, or the cloze text with {{c1::answer::hint}}"),
  back: z.string().default("").describe("Back, or extra notes for cloze cards"),
  card_type: z.enum(["basic", "cloze"]).default("basic"),
  tags: z.array(z.string()).default([]),
  also_reverse: z.boolean().default(false).describe("Basic only: also create back -> front"),
};

const deckSettings = {
  description: z.string().optional(),
  new_per_day: z.number().int().min(0).max(9999).optional(),
  reviews_per_day: z.number().int().min(0).max(99999).optional(),
  desired_retention: z
    .number()
    .min(0.7)
    .max(0.99)
    .optional()
    .describe("Target recall probability used by FSRS"),
};

const READ: ToolAnnotations = { readOnlyHint: true, openWorldHint: false };
const WRITE: ToolAnnotations = { destructiveHint: false, openWorldHint: false };
const DESTRUCTIVE: ToolAnnotations = { destructiveHint: true, openWorldHint: false };

const text = (value: unknown): CallToolResult => ({
  content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value) }],
});

export function createMcpServer(backend: Backend): McpServer {
  const server = new McpServer({ name: "concurso-flashcards", version: "0.1.0" });

  function tool<S extends z.ZodRawShape>(
    name: string,
    description: string,
    inputSchema: S,
    annotations: ToolAnnotations,
    run: (args: z.output<z.ZodObject<S>>) => Promise<CallToolResult>,
  ) {
    const handler = async (args: unknown): Promise<CallToolResult> => {
      try {
        return await run(args as z.output<z.ZodObject<S>>);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { ...text(message), isError: true };
      }
    };
    server.registerTool(name, { description, inputSchema, annotations }, handler as never);
  }

  // ---------- Decks ----------
  tool("list_decks", "List all decks with their path and due counts.", {}, READ, async () =>
    text(await backend.json("GET", "/decks")),
  );
  tool("get_deck", "Get one deck with settings and due counts.", { deck_id: id }, READ, async (a) =>
    text(await backend.json("GET", `/decks/${a.deck_id}`)),
  );
  tool(
    "create_deck",
    "Create a deck. A name like 'Parent::Child' creates missing parent decks.",
    { name: z.string().min(1).max(500), parent_id: id.optional(), ...deckSettings },
    WRITE,
    async (a) => text(await backend.json("POST", "/decks", a)),
  );
  tool(
    "update_deck",
    "Rename a deck or change its study settings.",
    { deck_id: id, name: z.string().min(1).max(200).optional(), ...deckSettings },
    WRITE,
    async ({ deck_id, ...body }) => text(await backend.json("PATCH", `/decks/${deck_id}`, body)),
  );
  tool(
    "move_deck",
    "Move a deck under another deck, or to the top level when parent_id is null.",
    { deck_id: id, parent_id: id.nullable() },
    WRITE,
    async (a) =>
      text(
        await backend.json(
          "PATCH",
          `/decks/${a.deck_id}`,
          a.parent_id ? { parent_id: a.parent_id } : { move_to_root: true },
        ),
      ),
  );
  tool(
    "delete_deck",
    "Permanently delete a deck with all its sub-decks, cards, comments and review history.",
    { deck_id: id, confirm: z.literal(true).describe("Must be true; this cannot be undone") },
    DESTRUCTIVE,
    async (a) => {
      await backend.json("DELETE", `/decks/${a.deck_id}`, undefined, { cascade: true });
      return text("Deck deleted");
    },
  );

  // ---------- Cards ----------
  tool(
    "search_cards",
    "Search cards by text (front, back and comments), deck, tags or state.",
    {
      q: z.string().optional(),
      deck_id: id.optional(),
      include_subdecks: z.boolean().default(true),
      tags: z.array(z.string()).optional().describe("Cards must have all of these tags"),
      state: z.enum(["new", "learning", "review", "relearning"]).optional(),
      suspended: z.boolean().optional(),
      flagged: z.boolean().optional(),
      limit: z.number().int().min(1).max(200).default(25),
      offset: z.number().int().min(0).default(0),
    },
    READ,
    async (a) => {
      const res = await backend.json<{ items: Card[]; total: number }>("GET", "/cards", undefined, a);
      return text({ total: res.total, items: res.items.map((c) => compactCard(c)) });
    },
  );
  tool(
    "get_card",
    "Get one card.",
    { card_id: id, include_html: includeHtml },
    READ,
    async (a) =>
      text(compactCard(await backend.json<Card>("GET", `/cards/${a.card_id}`), a.include_html)),
  );
  const created = (res: { cards: Card[] }) => text({ created: res.cards.map((c) => compactCard(c)) });
  tool(
    "create_card",
    "Create a card. Cloze text and also_reverse can produce several cards.",
    { deck_id: id, format, ...cardFields },
    WRITE,
    async (a) => created(await backend.json("POST", "/cards", a)),
  );
  tool(
    "create_cards_bulk",
    "Create up to 200 cards in one deck. All are saved or none.",
    { deck_id: id, format, cards: z.array(z.object(cardFields)).min(1).max(200) },
    WRITE,
    async (a) =>
      created(
        await backend.json("POST", "/cards/bulk", {
          deck_id: a.deck_id,
          cards: a.cards.map((c) => ({ ...c, format: a.format })),
        }),
      ),
  );
  tool(
    "update_card",
    "Edit a card. Content and tags also apply to its sibling cards (cloze / reversed).",
    {
      card_id: id,
      format,
      front: z.string().min(1).optional(),
      back: z.string().optional(),
      tags: z.array(z.string()).optional().describe("Replaces all tags"),
      flagged: z.boolean().optional(),
    },
    WRITE,
    async ({ card_id, ...body }) =>
      text(compactCard(await backend.json<Card>("PATCH", `/cards/${card_id}`, body))),
  );
  tool(
    "delete_card",
    "Permanently delete one card with its comments and review history.",
    { card_id: id },
    DESTRUCTIVE,
    async (a) => {
      await backend.json("DELETE", `/cards/${a.card_id}`);
      return text("Card deleted");
    },
  );
  tool(
    "move_card",
    "Move a card to another deck.",
    { card_id: id, deck_id: id },
    WRITE,
    async (a) =>
      text(
        compactCard(
          await backend.json<Card>("POST", `/cards/${a.card_id}/move`, { deck_id: a.deck_id }),
        ),
      ),
  );
  for (const [name, suspended, description] of [
    ["suspend_card", true, "Hide a card from study without deleting it."],
    ["unsuspend_card", false, "Return a suspended card to study."],
  ] as const) {
    tool(name, description, { card_id: id }, WRITE, async (a) =>
      text(
        compactCard(await backend.json<Card>("POST", `/cards/${a.card_id}/suspend`, { suspended })),
      ),
    );
  }
  tool(
    "reset_card",
    "Forget a card's scheduling progress so it counts as new again.",
    { card_id: id },
    DESTRUCTIVE,
    async (a) =>
      text(compactCard(await backend.json<Card>("POST", `/cards/${a.card_id}/reset`))),
  );

  // ---------- Comments ----------
  tool(
    "list_comments",
    "List a card's comments, pinned first.",
    { card_id: id, include_html: includeHtml },
    READ,
    async (a) => {
      const res = await backend.json<Comment[]>("GET", `/cards/${a.card_id}/comments`);
      return text(res.map((c) => compactComment(c, a.include_html)));
    },
  );
  tool(
    "add_comment",
    "Add a rich-text comment to a card. It is labelled as written by the agent.",
    { card_id: id, body: z.string().min(1), format, pinned: z.boolean().default(false) },
    WRITE,
    async ({ card_id, ...body }) =>
      text(
        compactComment(
          await backend.json<Comment>("POST", `/cards/${card_id}/comments`, {
            ...body,
            author: "agent",
          }),
        ),
      ),
  );
  tool(
    "update_comment",
    "Edit or pin a comment.",
    { comment_id: id, body: z.string().min(1).optional(), format, pinned: z.boolean().optional() },
    WRITE,
    async ({ comment_id, ...body }) =>
      text(compactComment(await backend.json<Comment>("PATCH", `/comments/${comment_id}`, body))),
  );
  tool(
    "delete_comment",
    "Permanently delete a comment.",
    { comment_id: id },
    DESTRUCTIVE,
    async (a) => {
      await backend.json("DELETE", `/comments/${a.comment_id}`);
      return text("Comment deleted");
    },
  );

  // ---------- Media ----------
  tool(
    "upload_media",
    "Upload an image (max about 3 MB as base64, 4 MB by URL). Returns an id to embed as media:<id>.",
    {
      base64: z.string().optional().describe("Base64 data or a data: URL"),
      source_url: z.url().optional().describe("Public URL of the image"),
      filename: z.string().max(255).optional(),
    },
    { destructiveHint: false, openWorldHint: true },
    async (a) => text(await backend.json("POST", "/media", a)),
  );
  tool("get_media", "View an uploaded image.", { media_id: id }, READ, async (a) => {
    const { data, contentType } = await backend.bytes(`/media/${a.media_id}`);
    if (contentType.startsWith("image/svg")) return text(data.toString("utf8"));
    return {
      content: [{ type: "image", data: data.toString("base64"), mimeType: contentType }],
    };
  });
  tool(
    "delete_media",
    "Permanently delete an image. Refused while still in use unless force is true.",
    { media_id: id, force: z.boolean().default(false) },
    DESTRUCTIVE,
    async (a) => {
      await backend.json("DELETE", `/media/${a.media_id}`, undefined, { force: a.force });
      return text("Media deleted");
    },
  );

  // ---------- Study ----------
  tool("get_due_summary", "How much is due today in each deck.", {}, READ, async () => {
    const decks = await backend.json<{ id: string; path: string; counts: object }[]>("GET", "/decks");
    return text(decks.map((d) => ({ deck_id: d.id, path: d.path, ...d.counts })));
  });
  tool(
    "get_deck_stats",
    "Review history, retention and forecast, for one deck or (without deck_id) everything.",
    { deck_id: id.optional() },
    READ,
    async (a) =>
      text(
        await backend.json("GET", a.deck_id ? `/stats/decks/${a.deck_id}` : "/stats/overview"),
      ),
  );
  tool(
    "get_scheduler_status",
    "Show the FSRS parameters in use and whether they are fitted to the user's reviews.",
    {},
    READ,
    async () => text(await backend.json("GET", "/scheduler")),
  );
  tool(
    "optimize_scheduler",
    "Refit FSRS to the user's review history. Kept only if it predicts recall better.",
    {},
    WRITE,
    async () => text(await backend.json("POST", "/scheduler/optimize")),
  );

  // ---------- Resources ----------
  const resource = (scheme: "deck" | "card", load: (id: string) => Promise<unknown>) =>
    server.registerResource(
      scheme,
      new ResourceTemplate(`${scheme}://{id}`, { list: undefined }),
      { description: `A ${scheme} by id`, mimeType: "application/json" },
      async (uri, variables) => {
        const value = await load(id.parse(variables.id));
        return {
          contents: [
            { uri: uri.href, mimeType: "application/json", text: JSON.stringify(value) },
          ],
        };
      },
    );
  resource("deck", (deckId) => backend.json("GET", `/decks/${deckId}`));
  resource("card", async (cardId) => {
    const card = await backend.json<Card>("GET", `/cards/${cardId}`);
    const comments = await backend.json<Comment[]>("GET", `/cards/${cardId}/comments`);
    return { ...compactCard(card), comments: comments.map((c) => compactComment(c)) };
  });

  return server;
}
