-- New isolated read-only WhatsApp inbox for AutoValorPT / Samucar.
-- Purely additive. Existing leads, notifications, catalogue and site/app are unchanged.
CREATE TABLE IF NOT EXISTS public.auto_whatsapp_bridge_messages (
  source_message_id text PRIMARY KEY CHECK (char_length(source_message_id) BETWEEN 8 AND 300),
  request_reference text NOT NULL CHECK (char_length(request_reference) BETWEEN 1 AND 100),
  contact_name text CHECK (char_length(contact_name) <= 120),
  sender_phone text NOT NULL CHECK (sender_phone ~ '^[0-9]{8,15}$'),
  message_text text CHECK (char_length(message_text) <= 7000),
  message_type text NOT NULL DEFAULT 'text' CHECK (char_length(message_type) BETWEEN 1 AND 30),
  occurred_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  source_system text NOT NULL DEFAULT 'watermelon_whatsapp_bridge' CHECK (source_system = 'watermelon_whatsapp_bridge')
);
CREATE INDEX IF NOT EXISTS auto_whatsapp_bridge_received_idx
 ON public.auto_whatsapp_bridge_messages(occurred_at DESC, source_message_id DESC);
ALTER TABLE public.auto_whatsapp_bridge_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.auto_whatsapp_bridge_messages FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.auto_whatsapp_bridge_messages TO service_role;

-- Credentials are hashes only, never raw bearer tokens. Not exposed to public clients.
CREATE TABLE IF NOT EXISTS public.auto_whatsapp_bridge_credentials (
  role text PRIMARY KEY CHECK (role IN ('ingest','read')),
  sha256_hex text NOT NULL CHECK (sha256_hex ~ '^[0-9a-f]{64}$'),
  rotated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.auto_whatsapp_bridge_credentials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.auto_whatsapp_bridge_credentials FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.auto_whatsapp_bridge_credentials TO service_role;
