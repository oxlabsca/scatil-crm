import "./load-env";

import { mkdirSync, writeFileSync } from "node:fs";

// Writes docs/API.md from the same registry that drives the routes, the
// OpenAPI document and the /docs/api page. Run with `pnpm docs:api` after
// changing an endpoint. API_DOCS_ORIGIN sets the host used in the examples.
async function main() {
  const { renderMarkdown } = await import("@/server/api/docs");
  const origin = process.env.API_DOCS_ORIGIN ?? "https://crm.example.com";
  mkdirSync("docs", { recursive: true });
  writeFileSync("docs/API.md", renderMarkdown(origin));
  console.log(`docs/API.md written with ${origin} as the example host`);
}

void main();
