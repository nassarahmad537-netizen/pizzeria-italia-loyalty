// Pizzeria Italia – E-Mail-Schnittstelle für das Management-Dashboard (admin.html)
//
// Nutzt das BESTEHENDE Resend-Konto (dasselbe, über das Supabase Auth per SMTP sendet).
// Kein neuer Anbieter, keine Datenbank. Der Resend-Schlüssel liegt nur hier auf dem Server.
//
// Sicherheit:
// * Jede Anfrage braucht das Supabase-Session-Token des angemeldeten Nutzers.
// * Die Managerrolle wird serverseitig über die bestehende Supabase-Funktion
//   crm_is_manager() geprüft – mit dem Token des Nutzers, ohne Service-Role-Key.
// * Empfänger werden NIE vom Browser übernommen, sondern serverseitig aus Supabase
//   ermittelt (Testmail = eigene Adresse, Kunde = per ID, Kampagne = nur Kunden
//   mit Werbe-Einwilligung). So kann die Funktion nicht als Spam-Relay dienen.

const SUPABASE_URL = "https://mebwfbcreoaavwfeqhmg.supabase.co";
// Öffentlicher Publishable Key (steht ebenso in index.html) – kein Geheimnis.
const SUPABASE_KEY = "sb_publishable_dtahj85y1-jDsgAtLTOW9Q_2kAZcpeO";
const RESEND = "https://api.resend.com";
const SITE = "https://pizzeria-italia-treue.de";
const MAX_CAMPAIGN = 300; // Sicherheitsgrenze pro Versand (Resend-Gratistarif: 100/Tag)

type Json = Record<string, any>;

const json = (status: number, body: Json) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

async function supa(path: string, token: string, body?: Json) {
  const res = await fetch(SUPABASE_URL + path, {
    method: body ? "POST" : "GET",
    headers: { apikey: SUPABASE_KEY, authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data: any = null;
  try { data = await res.json(); } catch { /* leer */ }
  return { ok: res.ok, status: res.status, data };
}

async function resend(path: string, key: string, init: { method?: string; body?: any; headers?: Json } = {}) {
  const res = await fetch(RESEND + path, {
    method: init.method || "GET",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json", ...(init.headers || {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  let data: any = null;
  try { data = await res.json(); } catch { /* leer */ }
  return { ok: res.ok, status: res.status, data };
}

const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

// Absender: EMAIL_FROM (optional) oder der Absender der zuletzt über Resend versendeten
// E-Mail (also derselbe Absender wie bei den Supabase-Auth-E-Mails).
async function senderAddress(key: string): Promise<string | null> {
  const fixed = process.env.EMAIL_FROM;
  if (fixed) return fixed;
  const r = await resend("/emails?limit=10", key);
  const list: any[] = r.ok && Array.isArray(r.data?.data) ? r.data.data : [];
  const from = list.map((e) => e.from).find(Boolean);
  if (!from) {
    // Noch keine E-Mail im Konto: Adresse auf einer bei Resend verifizierten Domain verwenden
    const d = await resend("/domains", key);
    const dom = (d.ok ? d.data?.data || [] : []).find((x: any) => x.status === "verified");
    return dom ? `Pizzeria Italia <noreply@${dom.name}>` : null;
  }
  // Anzeigename immer "Pizzeria Italia", Adresse unverändert übernehmen
  const m = String(from).match(/<([^>]+)>/);
  const addr = m ? m[1] : String(from).trim();
  return `Pizzeria Italia <${addr}>`;
}

function emailHtml(o: { title: string; message: string; image?: string | null; marketing: boolean; name?: string }) {
  const body = esc(o.message).replace(/\r?\n/g, "<br>");
  const hello = o.name ? `<p style="margin:0 0 14px">Hallo ${esc(o.name)},</p>` : "";
  const img = o.image
    ? `<tr><td style="padding:0"><img src="${esc(o.image)}" width="520" alt="" style="display:block;width:100%;max-width:520px;height:auto;border:0"></td></tr>`
    : "";
  const legal = o.marketing
    ? `Du erhältst diese E-Mail, weil du in deiner Treuekarte „Angebote &amp; Aktionen“ erlaubt hast. Abbestellen: auf <a href="${SITE}/" style="color:#8a6d2f">pizzeria-italia-treue.de</a> anmelden und im Profil die Einwilligung ausschalten.`
    : "Diese Service-Nachricht betrifft dein Konto bzw. deine Treuekarte bei Pizzeria Italia.";
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pizzeria Italia</title></head>
<body style="margin:0;padding:0;background:#f3efe6;font-family:Arial,Helvetica,sans-serif;color:#1c2720">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3efe6;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2d6b8">
<tr><td align="center" style="background:#1c2720;padding:26px 20px 20px">
<img src="${SITE}/logo.png" width="76" height="76" alt="Pizzeria Italia" style="display:block;border:0;border-radius:50%">
<div style="font-family:Georgia,serif;font-size:26px;color:#ffffff;margin-top:12px">Pizzeria Italia</div>
<div style="font-size:11px;letter-spacing:2px;color:#c5a765;margin-top:4px">AUGUSTFEHN · TREUEKARTE</div>
</td></tr>
<tr><td style="height:5px;font-size:0;line-height:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td width="33%" style="background:#159447;height:5px"></td><td width="34%" style="background:#ffffff;height:5px"></td><td width="33%" style="background:#d63b35;height:5px"></td></tr></table></td></tr>
${img}
<tr><td style="padding:28px 26px 10px;font-size:15px;line-height:1.6">
<h1 style="font-family:Georgia,serif;font-size:21px;margin:0 0 12px;color:#1c2720">${esc(o.title)}</h1>
${hello}<p style="margin:0 0 20px">${body}</p>
<table role="presentation" cellpadding="0" cellspacing="0" align="center"><tr><td style="border-radius:10px;background:#c5a765">
<a href="${SITE}/" style="display:inline-block;padding:14px 26px;font-weight:bold;color:#172019;text-decoration:none;font-size:15px">Zur Treuekarte</a>
</td></tr></table>
<p style="margin:22px 0 0;font-size:12px;color:#6b706a">${legal}</p>
</td></tr>
<tr><td align="center" style="padding:20px 20px 24px;border-top:1px solid #eee5cf;font-size:12px;line-height:1.7;color:#6b706a">
<strong style="color:#1c2720">Pizzeria Italia</strong><br>Hauptstraße 461, 26689 Augustfehn<br>
Tel. <a href="tel:+4944894046450" style="color:#8a6d2f;text-decoration:none">04489 / 404 64 50</a><br>
<a href="${SITE}/" style="color:#8a6d2f;text-decoration:none">pizzeria-italia-treue.de</a>
</td></tr></table></td></tr></table></body></html>`;
}

function emailText(o: { title: string; message: string; marketing: boolean; name?: string }) {
  return [
    o.title, "", o.name ? `Hallo ${o.name},` : "", o.message, "", `Zur Treuekarte: ${SITE}/`, "",
    o.marketing
      ? "Abbestellen: auf pizzeria-italia-treue.de anmelden und im Profil die Einwilligung für Angebote ausschalten."
      : "Service-Nachricht zu deinem Konto bzw. deiner Treuekarte.",
    "", "Pizzeria Italia · Hauptstraße 461, 26689 Augustfehn · Tel. 04489 / 404 64 50",
  ].filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n");
}

const promoImage = (path?: string | null) =>
  path ? `${SUPABASE_URL}/storage/v1/object/public/promotion-images/${encodeURIComponent(path)}` : null;

export default async (req: Request, context: any) => {
  const action = String(context?.params?.action || "");
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return json(401, { error: "SESSION_REQUIRED", message: "Bitte anmelden." });

  // 1) Sitzung und Managerrolle serverseitig prüfen
  const [user, mgr] = await Promise.all([supa("/auth/v1/user", token), supa("/rest/v1/rpc/crm_is_manager", token, {})]);
  if (!user.ok || !user.data?.id) return json(401, { error: "SESSION_INVALID", message: "Sitzung abgelaufen. Bitte neu anmelden." });
  if (!mgr.ok || mgr.data !== true) return json(403, { error: "MANAGER_ACCESS_REQUIRED", message: "Nur der Manager darf diese Aktion ausführen." });

  const key = process.env.RESEND_API_KEY;

  // 2) Status: ist der Versand verbunden, welche Domains sind bei Resend verifiziert?
  if (action === "status" && req.method === "GET") {
    if (!key) return json(200, { configured: false, reason: "RESEND_API_KEY_MISSING" });
    const d = await resend("/domains", key);
    if (!d.ok) {
      return json(200, {
        configured: true, ok: false, status: d.status,
        reason: d.data?.name || "RESEND_ERROR",
        message: d.data?.message || "Resend-Verbindung fehlgeschlagen.",
      });
    }
    const domains = (d.data?.data || []).map((x: any) => ({ name: x.name, status: x.status, region: x.region }));
    const from = await senderAddress(key);
    return json(200, { configured: true, ok: true, domains, from });
  }

  // 3) Zustellprotokoll: letzte E-Mails mit Zustellstatus (inkl. Auth-E-Mails über SMTP)
  if (action === "log" && req.method === "GET") {
    if (!key) return json(200, { configured: false, emails: [] });
    const r = await resend("/emails?limit=100", key);
    if (!r.ok) return json(502, { error: r.data?.name || "RESEND_ERROR", message: r.data?.message || "Protokoll konnte nicht geladen werden." });
    const emails = (r.data?.data || []).map((e: any) => ({
      id: e.id, to: e.to, subject: e.subject, created_at: e.created_at, last_event: e.last_event || null,
    }));
    return json(200, { configured: true, emails, has_more: !!r.data?.has_more });
  }

  // 4) Versand
  if (action === "send" && req.method === "POST") {
    if (!key) return json(503, { error: "RESEND_API_KEY_MISSING", message: "E-Mail-Versand ist nicht verbunden." });
    let b: Json;
    try { b = await req.json(); } catch { return json(400, { error: "BAD_REQUEST", message: "Ungültige Anfrage." }); }

    const mode = String(b.mode || "");
    const subject = String(b.subject || "").trim();
    const message = String(b.message || "").trim();
    const marketingFlag = mode === "campaign" || (mode === "customer" && b.marketing === true) || (mode === "test" && b.marketing === true);
    if (!["test", "customer", "campaign"].includes(mode)) return json(400, { error: "BAD_MODE", message: "Unbekannte Versandart." });
    if (subject.length < 2 || subject.length > 150) return json(400, { error: "SUBJECT_INVALID", message: "Betreff: 2–150 Zeichen." });
    if (message.length < 2 || message.length > 5000) return json(400, { error: "MESSAGE_INVALID", message: "Nachricht: 2–5000 Zeichen." });

    // Optionales Angebot (Titel/Bild) aus der bestehenden Angebots-Tabelle
    let image: string | null = null;
    let title = subject;
    if (b.promotion_id) {
      const p = await supa("/rest/v1/rpc/manager_list_promotions", token, {});
      const promo = Array.isArray(p.data) ? p.data.find((x: any) => x.id === b.promotion_id) : null;
      if (!promo) return json(404, { error: "PROMOTION_NOT_FOUND", message: "Angebot nicht gefunden." });
      image = promoImage(promo.image_path);
      title = promo.title || subject;
    }

    // Empfänger ausschließlich serverseitig bestimmen
    let recipients: { email: string; name?: string }[] = [];
    if (mode === "test") {
      recipients = [{ email: user.data.email }];
    } else if (mode === "customer") {
      const c = await supa("/rest/v1/rpc/manager_get_customer", token, { p_customer_id: String(b.customer_id || "") });
      if (!c.ok || !c.data?.email) return json(404, { error: "CARD_NOT_FOUND", message: "Kunde oder E-Mail-Adresse nicht gefunden." });
      if (marketingFlag && !c.data.marketing_consent)
        return json(403, { error: "NO_CONSENT", message: "Keine Werbe-Einwilligung – nur Service-E-Mails erlaubt." });
      recipients = [{ email: c.data.email, name: c.data.name || undefined }];
    } else {
      const l = await supa("/rest/v1/rpc/manager_list_customers", token, {});
      if (!l.ok || !Array.isArray(l.data)) return json(502, { error: "CUSTOMERS_UNAVAILABLE", message: "Kundenliste nicht verfügbar." });
      const seen = new Set<string>();
      recipients = l.data
        .filter((c: any) => c.marketing_consent === true && c.email)
        .filter((c: any) => { const e = String(c.email).toLowerCase(); if (seen.has(e)) return false; seen.add(e); return true; })
        .map((c: any) => ({ email: c.email, name: c.name || undefined }));
      if (!recipients.length) return json(400, { error: "NO_RECIPIENTS", message: "Kein Kunde hat der Werbung zugestimmt." });
      if (recipients.length > MAX_CAMPAIGN)
        return json(400, { error: "TOO_MANY", message: `Mehr als ${MAX_CAMPAIGN} Empfänger – bitte Resend-Tarif und Versandgrenzen prüfen.` });
      if (b.expected_count != null && Number(b.expected_count) !== recipients.length)
        return json(409, { error: "AUDIENCE_CHANGED", message: `Die Empfängerzahl hat sich geändert (jetzt ${recipients.length}). Bitte erneut bestätigen.`, count: recipients.length });
    }

    const from = await senderAddress(key);
    if (!from) return json(503, { error: "FROM_UNKNOWN", message: "Absenderadresse unbekannt. In Netlify EMAIL_FROM setzen (z. B. Pizzeria Italia <info@pizzeria-italia-treue.de>)." });

    const requestId = String(b.request_id || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 60) || crypto.randomUUID();
    const result = { sent: 0, failed: 0, ids: [] as string[], errors: [] as string[] };

    for (let i = 0; i < recipients.length; i += 100) {
      const chunk = recipients.slice(i, i + 100);
      const payload = chunk.map((r) => ({
        from,
        to: [r.email],
        subject,
        html: emailHtml({ title, message, image, marketing: marketingFlag, name: mode === "test" ? undefined : r.name }),
        text: emailText({ title, message, marketing: marketingFlag, name: mode === "test" ? undefined : r.name }),
        tags: [{ name: "source", value: "admin_dashboard" }, { name: "kind", value: mode }],
      }));
      const r = await resend("/emails/batch", key, {
        method: "POST", body: payload, headers: { "idempotency-key": `${requestId}-${i / 100}` },
      });
      if (r.ok) {
        const ids = (r.data?.data || []).map((x: any) => x.id).filter(Boolean);
        result.sent += ids.length || chunk.length;
        result.ids.push(...ids);
      } else {
        result.failed += chunk.length;
        result.errors.push(`${r.status}: ${r.data?.message || r.data?.name || "Versand fehlgeschlagen"}`);
      }
    }
    return json(result.failed && !result.sent ? 502 : 200, { ...result, recipients: recipients.length });
  }

  return json(404, { error: "NOT_FOUND", message: "Unbekannte Aktion." });
};

export const config = {
  path: "/api/admin/email/:action",
};
