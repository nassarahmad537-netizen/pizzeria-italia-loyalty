// Manager- und Mitarbeiterprüfung und JSON-Antworten für die Schnittstellen des Admin-Panels.
// Die Rolle prüft Supabase über die bestehende Funktion crm_is_manager() mit dem Token des Nutzers.
const SUPABASE_URL = "https://mebwfbcreoaavwfeqhmg.supabase.co";
// Öffentlicher Publishable Key (steht ebenso in index.html) – kein Geheimnis.
const SUPABASE_KEY = "sb_publishable_dtahj85y1-jDsgAtLTOW9Q_2kAZcpeO";

export const json = (status: number, body: Record<string, any>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

// Supabase-Funktion mit den Rechten des angemeldeten Nutzers aufrufen
export const rpc = (name: string, token: string, args: Record<string, any>) =>
  fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { apikey: SUPABASE_KEY, authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(12_000),
  });

// Konto zum Zugangstoken, geprüft von Supabase Auth. null = Token ungültig
export async function authUser(token: string): Promise<any> {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: SUPABASE_KEY, authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(12_000),
  });
  if (res.status >= 500 || res.status === 429) throw new Error(`auth user: ${res.status}`);
  return res.ok ? res.json() : null;
}

export const bearer = (req: Request) => (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
const customers = new Map<string, { until: number; id: string }>();
// Kontokennung des angemeldeten Kunden. null = nicht angemeldet oder Sitzung ungültig.
// Geprüfte Zugänge gelten kurz weiter, weil „Meine Bestellungen“ laufende Bestellungen regelmäßig abfragt.
export async function customerId(req: Request): Promise<string | null> {
  const token = bearer(req);
  if (!token) return null;
  const hit = customers.get(token);
  if (hit && hit.until > Date.now()) return hit.id;
  customers.delete(token);
  const id = (await authUser(token))?.id;
  if (!id) return null;
  if (customers.size > 500) customers.clear();
  customers.set(token, { until: Date.now() + 60_000, id: String(id) });
  return String(id);
}

async function isManager(token: string) {
  const res = await rpc("crm_is_manager", token, {});
  if (res.status === 401) return null;
  if (res.status >= 500) throw new Error(`crm_is_manager: ${res.status}`);
  return res.ok && (await res.json()) === true;
}

// null = Manager, sonst die fertige Fehlerantwort
export async function denyUnlessManager(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return json(401, { error: "SESSION_REQUIRED", message: "Bitte anmelden." });
  const mgr = await isManager(token);
  if (mgr === null) return json(401, { error: "SESSION_INVALID", message: "Sitzung abgelaufen. Bitte neu anmelden." });
  if (!mgr) return json(403, { error: "MANAGER_ACCESS_REQUIRED", message: "Nur der Manager darf diese Aktion ausführen." });
  return null;
}

export type Staff = { id: string; manager: boolean; token: string };
// Das Admin-Panel fragt alle paar Sekunden nach Bestellungen: geprüfte Zugänge gelten kurz weiter
const known = new Map<string, { until: number; staff: Staff }>();

// Freigeschaltete Mitarbeiter und Manager laut get_my_loyalty_dashboard(), sonst die fertige Fehlerantwort
export async function staffOrDeny(req: Request): Promise<{ staff: Staff; denied?: undefined } | { denied: Response; staff?: undefined }> {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return { denied: json(401, { error: "SESSION_REQUIRED", message: "Bitte anmelden." }) };
  const hit = known.get(token);
  if (hit && hit.until > Date.now()) return { staff: hit.staff };
  known.delete(token);
  const res = await rpc("get_my_loyalty_dashboard", token, {});
  if (res.status === 401) return { denied: json(401, { error: "SESSION_INVALID", message: "Sitzung abgelaufen. Bitte neu anmelden." }) };
  if (res.status >= 500) throw new Error(`get_my_loyalty_dashboard: ${res.status}`);
  const d: any = res.ok ? await res.json() : null;
  if (d?.is_staff !== true) return { denied: json(403, { error: "STAFF_ACCESS_REQUIRED", message: "Keine Mitarbeiterberechtigung." }) };
  // Supabase hat das Token gerade geprüft, die Kennung darin ist also echt
  const id = String(JSON.parse(Buffer.from(token.split(".")[1] || "", "base64url").toString() || "{}").sub || "");
  const staff = { id, manager: d.is_manager === true, token };
  if (known.size > 200) known.clear();
  known.set(token, { until: Date.now() + 60_000, staff });
  return { staff };
}
