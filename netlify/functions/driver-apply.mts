// Pizzeria Italia – Fahrerbewerbung (öffentlich)
//
// GET  /api/driver/apply          Vertragsbedingungen für das Formular
// POST /api/driver/apply          Angaben prüfen und als Entwurf speichern -> {token, docs}
// PUT  /api/driver/apply/:kind    ein Dokument hochladen (Bild oder PDF), nur mit dem Schlüssel aus dem ersten Schritt
// POST /api/driver/apply/submit   Bewerbung absenden, sobald alle Nachweise da sind -> Status „Ausstehend“
//
// Dokumente kommen einzeln, weil eine Anfrage höchstens einige Megabyte groß sein darf. Unfertige Entwürfe
// löscht driver-cleanup.mts nach einem Tag.
import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { driverDocuments, drivers } from "../../db/driver-schema.js";
import D from "../../driver.js";
import { answer, bad, body, constraint, currentTerms, documents, http, later, log, mailDriver, secret, sha, tellStaff } from "../lib/drivers.mts";
import { json } from "../lib/manager.mts";

const taken = () => http(409, "EXISTS", "Mit dieser E-Mail-Adresse liegt uns schon eine Bewerbung vor. Bei Fragen ruf uns an: 04489 / 404 64 50.");
// Der Inhalt entscheidet, nicht der Dateiname
function sniff(b: Uint8Array) {
  const is = (...x: number[]) => x.every((v, i) => b[i] === v);
  return is(0xff, 0xd8, 0xff) ? "image/jpeg" : is(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) ? "image/png" : is(0x25, 0x50, 0x44, 0x46, 0x2d) ? "application/pdf" : null;
}

export default (req: Request, context: any) => answer("driver-apply", req, async () => {
  const step = context.params?.step;
  if (req.method === "GET" && !step) return json(200, { terms: await currentTerms() });

  if (req.method === "POST" && !step) {
    const raw = await body(req), terms = await currentTerms();
    if (raw.website) throw bad("Die Angaben sind nicht lesbar."); // unsichtbares Feld, füllen nur Automaten aus
    const data = D.checkApplication(raw);
    if (raw.termsVersion !== terms.version) throw http(409, "TERMS_CHANGED", "Die Vertragsbedingungen wurden gerade geändert. Bitte lies sie noch einmal.");
    const [has] = await db.select({ id: drivers.id }).from(drivers).where(and(sql`lower(${drivers.email}) = ${data.email}`, inArray(drivers.status, ["pending", "active", "inactive"])));
    if (has) throw taken();
    const token = secret();
    await db.insert(drivers).values({ ...data, uploadHash: sha(token), termsVersion: terms.version, consentAt: new Date() });
    return json(201, { token, docs: D.docsFor(data.vehicle) });
  }

  const key = req.headers.get("x-upload-key") || "";
  const [me] = /^[\w-]{43}$/.test(key) ? await db.select().from(drivers)
    .where(and(eq(drivers.uploadHash, sha(key)), eq(drivers.status, "draft"), gt(drivers.createdAt, new Date(Date.now() - 86_400_000)))) : [];
  if (!me) throw http(404, "NOT_FOUND", "Diese Bewerbung ist abgelaufen oder schon abgeschickt. Bitte lade die Seite neu.");
  const need = D.docsFor(me.vehicle);

  if (req.method === "PUT") {
    if (!need.includes(step)) throw http(404, "NOT_FOUND", "Nicht gefunden.");
    if (Number(req.headers.get("content-length")) > D.MAX_BYTES) throw http(413, "TOO_LARGE", `${D.DOC[step]}: Die Datei ist größer als 4 MB.`);
    const data = await req.arrayBuffer(), type = sniff(new Uint8Array(data, 0, Math.min(8, data.byteLength)));
    if (data.byteLength > D.MAX_BYTES) throw http(413, "TOO_LARGE", `${D.DOC[step]}: Die Datei ist größer als 4 MB.`);
    if (!type) throw bad(`${D.DOC[step]}: Bitte ein Foto (JPG, PNG) oder ein PDF auswählen.`);
    const store = documents(context), blobKey = `${me.id}/${crypto.randomUUID()}`;
    const [old] = await db.select().from(driverDocuments).where(and(eq(driverDocuments.driverId, me.id), eq(driverDocuments.kind, step)));
    await store.set(blobKey, data);
    const doc = { blobKey, type, bytes: data.byteLength, createdAt: new Date() };
    await db.insert(driverDocuments).values({ ...doc, driverId: me.id, kind: step }).onConflictDoUpdate({ target: [driverDocuments.driverId, driverDocuments.kind], set: doc });
    if (old) await store.delete(old.blobKey);
    return json(200, { ok: true });
  }

  if (req.method === "POST" && step === "submit") {
    const have = await db.select({ kind: driverDocuments.kind }).from(driverDocuments).where(eq(driverDocuments.driverId, me.id));
    const missing = need.filter((k: string) => !have.some((h) => h.kind === k));
    if (missing.length) throw bad(`Es fehlt noch: ${missing.map((k: string) => D.DOC[k]).join(", ")}.`);
    try {
      await db.transaction(async (tx) => {
        const [row] = await tx.update(drivers).set({ status: "pending", submittedAt: new Date(), uploadHash: null })
          .where(and(eq(drivers.id, me.id), eq(drivers.status, "draft"))).returning({ id: drivers.id });
        if (!row) throw http(409, "SENT", "Diese Bewerbung ist schon abgeschickt.");
        await log(tx, { actor: "applicant", driverId: me.id, action: "applied", text: D.VEHICLE[me.vehicle] });
      });
    } catch (e) { throw constraint(e) ? taken() : e; }
    const origin = new URL(req.url).origin;
    later(context,
      tellStaff({ title: "Neue Fahrerbewerbung", body: "Bitte unter „Fahrer-Verwaltung“ prüfen.", tag: `driver-${me.id}`, stay: true }, origin),
      mailDriver(me.email, {
        title: "Deine Bewerbung ist eingegangen", key: `${me.id}-applied`,
        lines: [`Hallo ${me.name}, danke für dein Interesse an unserem Lieferteam.`, "Wir prüfen deine Angaben und Unterlagen. Die Entscheidung bekommst du per E-Mail an diese Adresse. Bis dahin steht deine Bewerbung auf „Ausstehend“."],
      }));
    return json(200, { status: "pending" });
  }
  return json(404, { error: "NOT_FOUND", message: "Nicht gefunden." });
});

export const config = {
  path: ["/api/driver/apply", "/api/driver/apply/:step"], method: ["GET", "POST", "PUT"],
  rateLimit: { windowSize: 60, windowLimit: 20, aggregateBy: ["ip", "domain"] },
};
