import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "mysql",
  schema: "./server/src/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    // drizzle-kit migrate is NOT used by default; scripts/db-migrate.ts runs
    // the SQL in ./drizzle directly via mysql2. These credentials are only
    // for `drizzle-kit generate` / introspection.
    host: process.env.DB_HOST ?? "127.0.0.1",
    port: Number(process.env.DB_PORT ?? 3306),
    user: process.env.DB_USER ?? "root",
    password: process.env.DB_PASSWORD ?? "",
    database: process.env.DB_NAME ?? "celebrations_stuff",
  },
});
