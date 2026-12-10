"use client";

import { organizationClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

// No baseURL: the client talks to /api/auth on whatever origin served the
// page, which is what makes one build work on localhost, every Vercel Preview
// hostname and production.
export const authClient = createAuthClient({
  plugins: [organizationClient()],
});
