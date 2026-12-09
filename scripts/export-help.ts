import { mkdirSync,writeFileSync,copyFileSync } from "node:fs";
import { resolve,join } from "node:path";
import { helpMarkdown } from "../lib/help";
if(!process.argv[2])throw new Error("Usage: node --import tsx scripts/export-help.ts OUTPUT_DIRECTORY");
const directory=resolve(process.argv[2]);mkdirSync(directory,{recursive:true});
writeFileSync(join(directory,"NTS-Queue-Operations-User-Guide.md"),helpMarkdown());
copyFileSync("docs/SUPABASE-SETUP.md",join(directory,"Supabase-Setup.md"));
copyFileSync("supabase/migrations/202612080001_operator_access.sql",join(directory,"Supabase-Operator-Access.sql"));
console.log("Exported user guide, Supabase setup guide, and operator access migration.");
