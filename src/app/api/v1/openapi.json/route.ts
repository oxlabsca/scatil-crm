import { env } from "@/env";
import { buildOpenApiDocument } from "@/server/api/spec";

// Public on purpose: the document describes the contract and contains no data.
export function GET(): Response {
  return new Response(JSON.stringify(buildOpenApiDocument(env.BETTER_AUTH_URL), null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
