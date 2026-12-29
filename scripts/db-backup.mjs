// Sicherung der Bestelldatenbank (Speisekarte, Bestellungen, Rechnungen). Supabase ist nicht enthalten.
//
//   node scripts/db-backup.mjs export  <datei>   Datenbank aus NETLIFY_DB_URL lesen (nur lesend) und speichern
//   node scripts/db-backup.mjs verify  <datei>   Prüfsummen der Datei kontrollieren
//   node scripts/db-backup.mjs compare <datei>   Datei Zeile für Zeile mit der Datenbank aus NETLIFY_DB_URL vergleichen
//   node scripts/db-backup.mjs restore <datei>   in eine leere Datenbank mit denselben Tabellen zurückspielen
//
// Die Datei enthält Kundendaten: nie ins Repository legen. Das Schlüsselpaar für Push-Nachrichten
// (order_config, "vapid") bleibt absichtlich draußen.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import pg from "pg";

const sha = (s) => createHash("sha256").update(s).digest("hex");
const id = (s) => `"${s.replace(/"/g, '""')}"`;
const [cmd, file] = process.argv.slice(2);
if (!["export", "verify", "compare", "restore"].includes(cmd) || !file) { console.error("Aufruf: db-backup.mjs export|verify|compare|restore <datei>"); process.exit(2); }

async function connect() {
  if (!process.env.NETLIFY_DB_URL) throw new Error("NETLIFY_DB_URL fehlt");
  const c = new pg.Client({ connectionString: process.env.NETLIFY_DB_URL });
  await c.connect();
  await c.query("set timezone to 'UTC'");
  return c;
}

// Alle Tabellen in einem einzigen, in sich stimmigen Stand lesen
async function read(c) {
  await c.query("begin isolation level repeatable read read only");
  const { rows: names } = await c.query("select c.oid, c.relname as name from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' order by 2");
  const tables = {};
  for (const { oid, name } of names) {
    const { rows: keys } = await c.query("select a.attname as k from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey) where i.indrelid = $1 and i.indisprimary order by 1", [oid]);
    const skip = name === "order_config" ? "where key <> 'vapid'" : "";
    const { rows } = await c.query(`select row_to_json(t)::text as r from ${id(name)} t ${skip} order by ${keys.map((k) => id(k.k)).join(", ") || "1"}`);
    const list = rows.map((r) => r.r);
    tables[name] = { count: list.length, sha256: sha(list.join("\n")), rows: list };
  }
  await c.query("commit");
  return { tables };
}

function check(b) {
  const bad = Object.entries(b.tables).filter(([, t]) => t.count !== t.rows.length || t.sha256 !== sha(t.rows.join("\n"))).map(([n]) => n);
  if (sha(JSON.stringify(b.tables)) !== b.sha256) bad.push("Datei");
  if (bad.length) throw new Error("Prüfsumme falsch: " + bad.join(", "));
}
const show = (b) => console.table(Object.fromEntries(Object.entries(b.tables).map(([n, t]) => [n, { Zeilen: t.count, sha256: t.sha256.slice(0, 16) }])));

// Tabellen aus der Sicherung müssen gleich sein; neuere Tabellen darf die Datenbank zusätzlich haben
function same(b, now) {
  const diff = Object.keys(b.tables).filter((n) => now.tables[n]?.sha256 !== b.tables[n].sha256);
  if (diff.length) throw new Error("Abweichung: " + diff.join(", "));
}

if (cmd === "export") {
  const c = await connect(), data = await read(c);
  await c.end();
  const b = { format: 1, createdAt: new Date().toISOString(), sha256: sha(JSON.stringify(data.tables)), ...data };
  writeFileSync(file, JSON.stringify(b), { mode: 0o600 });
  show(b);
} else {
  const b = JSON.parse(readFileSync(file, "utf8"));
  check(b);
  if (cmd === "verify") show(b);
  if (cmd === "compare") { const c = await connect(), now = await read(c); await c.end(); same(b, now); console.log("Sicherung und Datenbank stimmen überein."); }
  if (cmd === "restore") {
    const c = await connect();
    try {
      await c.query("begin");
      for (const n of Object.keys(b.tables)) {
        if ((await c.query(`select 1 from ${id(n)} limit 1`)).rowCount) throw new Error(`Tabelle ${n} ist nicht leer. Zurückgespielt wird nur in eine leere Datenbank.`);
      }
      // Reihenfolge nach Verweisen: erst die Tabellen, auf die andere zeigen
      const { rows: refs } = await c.query("select conrelid::regclass::text as t, confrelid::regclass::text as r from pg_constraint where contype = 'f'");
      const left = new Set(Object.keys(b.tables));
      while (left.size) {
        const n = [...left].find((t) => !refs.some((x) => x.t === t && x.r !== t && left.has(x.r)));
        if (!n) throw new Error("Verweise im Kreis");
        await c.query(`insert into ${id(n)} select * from json_populate_recordset(null::${id(n)}, $1::json)`, [`[${b.tables[n].rows.join(",")}]`]);
        left.delete(n);
      }
      // Zähler hinter die höchste vergebene Nummer stellen (der Lesezugang sieht die Zähler selbst nicht)
      const { rows: seqs } = await c.query("select s.oid::regclass::text as seq, d.refobjid::regclass::text as t, a.attname as col from pg_class s join pg_depend d on d.objid = s.oid and d.deptype in ('a','i') join pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid where s.relkind = 'S' and s.relnamespace = 'public'::regnamespace");
      const max = [...seqs.map((x) => [x.seq, `select max(${id(x.col)}) as n from ${x.t}`]), ["invoice_number_seq", "select max(substring(number from '[0-9]+$')::bigint) as n from invoices"]];
      for (const [seq, q] of max) await c.query(`select setval($1::regclass, n) from (${q}) m where n is not null`, [seq]);
      await c.query("commit");
    } catch (e) { await c.query("rollback").catch(() => {}); throw e; }
    const now = await read(c);
    await c.end();
    same(b, now);
    console.log("Zurückgespielt und Zeile für Zeile geprüft.");
  }
}
