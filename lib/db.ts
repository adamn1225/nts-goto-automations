import { DatabaseSync } from "node:sqlite";
import { mkdirSync, chmodSync } from "node:fs";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { config } from "./config";
import type { Audit, Schedule } from "./types";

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
export function bucket(name: string) { const c = config(); return ["oauth","token-refresh"].includes(name) ? `${c.mode}:connection:${process.env.GOTO_CLIENT_ID||""}:${name}` : `${c.mode}:${c.account}:${name}`; }
export function get<T>(name: string, id: string): T | undefined {
  const row = db().prepare("SELECT value FROM records WHERE bucket=? AND id=?").get(bucket(name), id) as { value: string } | undefined;
  return row ? JSON.parse(row.value) as T : undefined;
}
export function put(name: string, id: string, value: unknown) {
  db().prepare("INSERT INTO records VALUES (?,?,?) ON CONFLICT(bucket,id) DO UPDATE SET value=excluded.value").run(bucket(name), id, JSON.stringify(value));
}
export function remove(name: string, id: string) { db().prepare("DELETE FROM records WHERE bucket=? AND id=?").run(bucket(name), id); }
export function list<T>(name: string): T[] {
  return (db().prepare("SELECT value FROM records WHERE bucket=? ORDER BY rowid DESC LIMIT 500").all(bucket(name)) as { value: string }[]).map(r => JSON.parse(r.value) as T);
}
export function audit(action: string, detail: string) {
  db().prepare("INSERT INTO audit(at,mode,action,detail,account) VALUES(?,?,?,?,?)").run(new Date().toISOString(), config().mode, action, detail, config().account);
}
export function audits(): Audit[] { return db().prepare("SELECT * FROM audit WHERE mode=? AND account=? ORDER BY id DESC LIMIT 100").all(config().mode,config().account) as Audit[]; }
export function lease(id: string, ttl = 180_000): string | undefined {
  const owner = randomUUID();
  const result = db().prepare(`INSERT INTO leases VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET owner=excluded.owner,expires=excluded.expires WHERE leases.expires < ?`).run(bucket(id), owner, Date.now() + ttl, Date.now());
  return result.changes ? owner : undefined;
}
export function release(id: string, owner: string) { db().prepare("DELETE FROM leases WHERE id=? AND owner=?").run(bucket(id), owner); }
export function claimOccurrence(id: string) {
  return !!db().prepare("INSERT OR IGNORE INTO occurrences VALUES(?,?)").run(bucket(id), new Date().toISOString()).changes;
}
export function schedules(): Schedule[] {
  if (!get("meta", "initialized")) {
    for (const [id, label, time] of [["close", "End of day reset", "17:00"], ["late", "Late shift reset", "20:00"]]) {
      put("schedules", id, { id, label, time, days: [1,2,3,4,5], queueIds: config().mode === "demo" ? ["demo-test-180"] : [], enabled: false });
    }
    put("meta", "initialized", true);
  }
  return list<Schedule>("schedules").sort((a,b) => a.time.localeCompare(b.time));
}
