import { DatabaseSync } from "node:sqlite";
import { mkdirSync, chmodSync } from "node:fs";
import { resolve } from "node:path";


let connection: DatabaseSync | undefined;
export function db() {
  if (connection) return connection;
  const directory = resolve(/* turbopackIgnore: true */ process.env.DATA_DIR || "data");
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const path = resolve(directory, "queue-ops.sqlite");
  connection = new DatabaseSync(path);
  chmodSync(path, 0o600);
  connection.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS records (bucket TEXT NOT NULL, id TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(bucket,id));
    CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, mode TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL, account TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS leases (id TEXT PRIMARY KEY, owner TEXT NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS occurrences (id TEXT PRIMARY KEY, at TEXT NOT NULL);`);
  if (!(connection.prepare("PRAGMA table_info(audit)").all() as {name:string}[]).some(c=>c.name==="account")) connection.exec("ALTER TABLE audit ADD COLUMN account TEXT NOT NULL DEFAULT ''");
  return connection;
}
