import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createWhatsAppInboxHandler } from "../api/whatsapp-inbox.js";

function response() {
  const headers = {}, state = { statusCode: 200, body: null };
  return {
    state, headers,
    setHeader(name, value) { headers[String(name).toLowerCase()] = value; return this; },
    status(code) { state.statusCode = code; return this; },
    json(value) { state.body = value; return this; },
  };
}

test("new automotive inbox cannot be read without existing AutoValor admin session", async () => {
  let fetches = 0;
  const handler = createWhatsAppInboxHandler({
    authorize: () => false, fetcher: () => { fetches++; throw Error("unreachable"); },
    env: { AUTOVALOR_WHATSAPP_INBOX_READ_TOKEN: "a".repeat(90) },
  });
  const result = response();
  await handler({ method: "GET", query: { page: "0" } }, result);
  assert.equal(result.state.statusCode, 401);
  assert.equal(fetches, 0);
});

test("inbox remains disabled unless its independent credential exists", async () => {
  const handler = createWhatsAppInboxHandler({ authorize: () => true, env: {} });
  const result = response();
  await handler({ method: "GET", query: {} }, result);
  assert.equal(result.state.statusCode, 503);
  assert.equal(result.state.body.error, "inbox_not_configured");
});

test("only GET is accepted, invalid page rejected before any remote request", async () => {
  let fetches = 0;
  const handler = createWhatsAppInboxHandler({ authorize: () => true,
    env: { AUTOVALOR_WHATSAPP_INBOX_READ_TOKEN: "a".repeat(90) },
    fetcher: () => { fetches++; throw Error("unreachable"); },
  });
  const badMethod = response();
  await handler({ method: "POST", query: {} }, badMethod);
  assert.equal(badMethod.state.statusCode, 405);
  const badPage = response();
  await handler({ method: "GET", query: { page: "-1" } }, badPage);
  assert.equal(badPage.state.statusCode, 400);
  assert.equal(fetches, 0);
});

test("authenticated read forwards only fixed Supabase endpoint using a dedicated token", async () => {
  const calls = [];
  const handler = createWhatsAppInboxHandler({ authorize: () => true,
    env: { AUTOVALOR_WHATSAPP_INBOX_READ_TOKEN: "b".repeat(90) },
    fetcher: async (...args) => { calls.push(args); return { ok: true, json: async () => ({ ok: true, items: [{ source_message_id: "synthetic-1" }], hasMore: false }) }; },
  });
  const result = response();
  await handler({ method: "GET", query: { page: "2" } }, result);
  assert.equal(result.state.statusCode, 200);
  assert.equal(result.state.body.items.length, 1);
  assert.match(calls[0][0], /^https:\/\/ciyycnjxteqpphgbkneg\.supabase\.co\/functions\/v1\/autovalor-whatsapp-bridge\?page=2$/);
  assert.equal(calls[0][1].headers["x-bridge-token"].length, 90);
});

test("new WhatsApp integration never invokes Meta or existing lead notifications", () => {
  const edge = readFileSync(new URL("../supabase/functions/autovalor-whatsapp-bridge/index.ts", import.meta.url), "utf8");
  const inbox = readFileSync(new URL("../whatsapp-inbox.js", import.meta.url), "utf8");
  const sql = readFileSync(new URL("../database/auto-whatsapp-bridge-20261213.sql", import.meta.url), "utf8");
  assert.doesNotMatch(edge, /graph\.facebook\.com|sendWhatsAppLead|createLeadRepository/);
  assert.doesNotMatch(inbox, /graph\.facebook\.com|window\.open|wa\.me/);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /REVOKE ALL ON public\.auto_whatsapp_bridge_messages FROM PUBLIC, anon, authenticated/);
  assert.doesNotMatch(sql, /\bDELETE FROM\b|\bTRUNCATE\b|\bDROP TABLE\b/i);
});
