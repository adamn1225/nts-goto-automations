import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());
// Usage: NEW_PASSWORD='at least 12 chars' npm run create-admin -- email@example.com "Display Name"
async function main() {
  const [email, name] = process.argv.slice(2), password = process.env.NEW_PASSWORD;
  if (!email || !name || !password) { console.error("Usage: NEW_PASSWORD='...' npm run create-admin -- <email> \"<name>\""); process.exit(1); }
  const { createOperator } = await import("../lib/supabase");
  console.log("Created administrator", await createOperator(email.toLowerCase(), password, name, "administrator"));
}
main().catch(e => { console.error(e.message); process.exit(1); });
