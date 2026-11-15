/**
 * Root production entry point for Hostinger Node.js Web App hosting.
 * Loads the TypeScript-compiled Express application from dist/server/src/server.js.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Auto-load environment files if present on the server filesystem
if (typeof process.loadEnvFile === "function") {
  for (const envFile of [".env", ".env.local", ".env.production"]) {
    const envPath = path.join(__dirname, envFile);
    if (fs.existsSync(envPath)) {
      try {
        process.loadEnvFile(envPath);
      } catch {
        // Ignore parse errors on optional env files
      }
    }
  }
}

const compiledEntry = path.join(__dirname, "dist", "server", "src", "server.js");

async function boot() {
  if (!fs.existsSync(compiledEntry)) {
    console.error(
      `Compiled server entry not found at ${compiledEntry}. Run "npm run build" before starting the server.`,
    );
    process.exit(1);
  }

  const { startServer } = await import(pathToFileURL(compiledEntry).href);
  await startServer();
}

boot().catch((err) => {
  console.error(
    JSON.stringify({
      ts: new Date().toISOString(),
      level: "error",
      msg: "startup failed",
      error: String(err),
    }),
  );
  process.exit(1);
});

