// Zugriff auf das bestehende Resend-Konto, genutzt von admin-email.mts und notify.mts.
const RESEND = "https://api.resend.com";
type Json = Record<string, any>;

export async function resend(path: string, key: string, init: { method?: string; body?: any; headers?: Json } = {}) {
  const res = await fetch(RESEND + path, {
    method: init.method || "GET",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json", ...(init.headers || {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  let data: any = null;
  try { data = await res.json(); } catch { /* leer */ }
  return { ok: res.ok, status: res.status, data };
}

export const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

// Absender: EMAIL_FROM (optional) oder der Absender der zuletzt über Resend versendeten
// E-Mail (also derselbe Absender wie bei den Supabase-Auth-E-Mails).
export async function senderAddress(key: string): Promise<string | null> {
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
