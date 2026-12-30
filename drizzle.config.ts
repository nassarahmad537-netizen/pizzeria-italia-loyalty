import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: ["./db/schema.ts", "./db/driver-schema.ts"],
  out: "netlify/database/migrations",
});
