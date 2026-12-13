// Standalone AutoValorPT / Samucar WhatsApp inbox. No Meta webhook or outgoing sends.
// Uses dedicated hashed credentials and a separate RLS-protected table.
import { createClient } from "npm:@supabase/supabase-js@2.117.1";

const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" };
const respond = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers });

function adminClient() {
  const url = Deno.env.get("SUPABASE_URL");
  const fallback = (() => {
    try { return JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default; }
    catch { return undefined; }
  })();
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || fallback;
  if (!url || !key || typeof key !== "string") throw new Error("backend_not_ready");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function tokenAuthorized(db: ReturnType<typeof adminClient>, role: "ingest" | "read", req: Request) {
  const token = req.headers.get("x-bridge-token") || "";
  if (token.length < 48 || token.length > 200 || !/^[a-f0-9]+$/i.test(token)) return false;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));
  const hex = Array.from(digest, value => value.toString(16).padStart(2, "0")).join("");
  const { data, error } = await db.from("auto_whatsapp_bridge_credentials")
    .select("sha256_hex").eq("role", role).maybeSingle();
  if (error || !data?.sha256_hex || data.sha256_hex.length !== hex.length) return false;
  let differences = 0;
  for (let i = 0; i < hex.length; i++) differences |= hex.charCodeAt(i) ^ data.sha256_hex.charCodeAt(i);
  return differences === 0;
}

const cleaned = (value: unknown, limit: number) => typeof value === "string"
  ? value.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ").trim().slice(0, limit)
  : "";

Deno.serve(async (req: Request) => {
  try {
    const db = adminClient();
    const url = new URL(req.url);
    if (req.method === "GET") {
      if (!(await tokenAuthorized(db, "read", req))) return respond(401, { ok: false, error: "unauthorized" });
      const requestedPage = Number(url.searchParams.get("page") || "0");
      if (!Number.isSafeInteger(requestedPage) || requestedPage < 0 || requestedPage > 100)
        return respond(400, { ok: false, error: "invalid_page" });
      const pageSize = 30;
      const { data, error } = await db.from("auto_whatsapp_bridge_messages")
        .select("source_message_id,request_reference,contact_name,sender_phone,message_text,message_type,occurred_at,received_at")
        .order("occurred_at", { ascending: false }).order("source_message_id", { ascending: false })
        .range(requestedPage * pageSize, (requestedPage + 1) * pageSize);
      if (error) return respond(503, { ok: false, error: "inbox_unavailable" });
      const items = data || [];
      return respond(200, { ok: true, items: items.slice(0, pageSize), hasMore: items.length > pageSize, page: requestedPage });
    }

    if (req.method !== "POST") return respond(405, { ok: false, error: "method_not_allowed" });
    if (!(await tokenAuthorized(db, "ingest", req))) return respond(401, { ok: false, error: "unauthorized" });
    const text = await req.text();
    if (text.length > 12000) return respond(413, { ok: false, error: "payload_too_large" });
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(text);
      if (!event || Array.isArray(event) || typeof event !== "object") throw new Error("invalid");
    } catch { return respond(400, { ok: false, error: "invalid_json" }); }
    const source_message_id = cleaned(event.message_id, 300);
    const request_reference = cleaned(event.request_ref, 100);
    const contact_name = cleaned(event.contact_name, 120);
    const sender_phone = cleaned(event.sender_phone, 20).replace(/[^0-9]/g, "");
    const message_type = cleaned(event.message_type, 30) || "unknown";
    const message_text = cleaned(event.message_text, 7000) || null;
    const occurred = new Date(String(event.occurred_at || ""));
    if (source_message_id.length < 8 || request_reference.length < 1 ||
        !/^[0-9]{8,15}$/.test(sender_phone) ||
        !/^[a-z_]{1,30}$/.test(message_type) ||
        Number.isNaN(occurred.getTime()) || occurred.getTime() < Date.UTC(2020,0,1) ||
        occurred.getTime() > Date.now() + 120000) {
      return respond(422, { ok: false, error: "invalid_message" });
    }
    const { error } = await db.from("auto_whatsapp_bridge_messages").upsert({
      source_message_id, request_reference, contact_name: contact_name || null,
      sender_phone, message_text, message_type, occurred_at: occurred.toISOString(),
    }, { onConflict: "source_message_id", ignoreDuplicates: true });
    if (error) return respond(503, { ok: false, error: "persist_unavailable" });
    return respond(200, { ok: true, received: true });
  } catch {
    // Do not leak credentials, message contents or customer data in logs.
    return respond(503, { ok: false, error: "bridge_unavailable" });
  }
});
