import { env } from "@/env";
import { API_BASE_PATH, API_VERSION } from "@/server/api/spec";

/** The API's front door: where the reference and the machine-readable contract live. */
export function GET(): Response {
  return Response.json(
    {
      object: "api",
      version: API_VERSION,
      documentation_url: `${env.BETTER_AUTH_URL}/docs/api`,
      openapi_url: `${env.BETTER_AUTH_URL}${API_BASE_PATH}/openapi.json`,
    },
    { headers: { "Cache-Control": "public, max-age=300" } },
  );
}
