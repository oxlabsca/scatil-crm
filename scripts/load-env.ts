import { existsSync } from "node:fs";

// Scripts run outside Next.js, which is what normally loads .env files. This
// module is imported first so the variables exist before src/env.ts validates
// them. Values already present in the environment are never overridden.
for (const file of [".env.local", ".env"]) {
  if (existsSync(file)) {
    process.loadEnvFile(file);
  }
}
