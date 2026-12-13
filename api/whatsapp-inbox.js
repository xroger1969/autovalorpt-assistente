// Separate, read-only automotive WhatsApp inbox. Existing lead API is untouched.
import { adminRequestAuthorized } from "../lib/admin-security.js";
import { noStoreHeaders } from "../lib/photo-security.js";

const endpoint = "https://ciyycnjxteqpphgbkneg.supabase.co/functions/v1/autovalor-whatsapp-bridge";

export function createWhatsAppInboxHandler(options = {}) {
  const authorize = options.authorize || ((req) => adminRequestAuthorized(req));
  const fetcher = options.fetcher || globalThis.fetch;
  const env = options.env || process.env;
  return async (req, res) => {
    noStoreHeaders(res);
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");
      return res.status(405).json({ ok: false, error: "method_not_allowed" });
    }
    if (!authorize(req)) return res.status(401).json({ ok: false, error: "private_access_required" });
    const rawPage = String(req.query?.page ?? "0");
    if (!/^(?:0|[1-9]\d{0,2})$/.test(rawPage) || Number(rawPage) > 100)
      return res.status(400).json({ ok: false, error: "invalid_page" });
    const token = String(env.AUTOVALOR_WHATSAPP_INBOX_READ_TOKEN || "");
    if (token.length < 48) return res.status(503).json({ ok: false, error: "inbox_not_configured" });
    try {
      const result = await fetcher(endpoint + "?page=" + rawPage, {
        method: "GET", headers: { "x-bridge-token": token, "accept": "application/json" },
        cache: "no-store", signal: AbortSignal.timeout(9000), redirect: "error",
      });
      if (!result.ok) return res.status(503).json({ ok: false, error: "inbox_unavailable" });
      const data = await result.json();
      if (data?.ok !== true || !Array.isArray(data.items))
        return res.status(503).json({ ok: false, error: "inbox_invalid_response" });
      // Only audited customer-facing fields are passed to the authenticated admin.
      return res.status(200).json({ ok: true, items: data.items, page: Number(rawPage), hasMore: data.hasMore === true });
    } catch { return res.status(503).json({ ok: false, error: "inbox_unavailable" }); }
  };
}
export default createWhatsAppInboxHandler();
