# concursoflashcardmcp

MCP server that lets an AI agent manage decks, cards, comments and images. It only calls the backend API.

Production endpoint: https://concursoflashcardmcp.vercel.app/mcp

## Run locally

```sh
cp .env.example .env     # BACKEND_ADDRESS, BACKEND_KEY, MCP_KEY
npm install
npm run dev              # Streamable HTTP on http://localhost:3001/mcp
npm run stdio            # or stdio, for local agents
```

Connect Claude Code:

```sh
claude mcp add --transport http flashcards https://concursoflashcardmcp.vercel.app/mcp --header "Authorization: Bearer <MCP_KEY>"
```

## Deploy on Vercel

Import the repository (Express is detected from `src/index.ts`) and set `BACKEND_KEY` and
`MCP_KEY`. `BACKEND_ADDRESS` defaults to https://concursoflashcardback.vercel.app on Vercel.

Custom domains go in `ALLOWED_HOSTS`.
