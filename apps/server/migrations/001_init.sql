CREATE TABLE accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username text NOT NULL UNIQUE,
  email_hmac bytea NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE email_codes (
  email_hmac bytea PRIMARY KEY,
  code_hash bytea NOT NULL,
  attempts int NOT NULL DEFAULT 0,
  sends int NOT NULL DEFAULT 1,
  window_start timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE TABLE setup_tokens (
  token_hash bytea PRIMARY KEY,
  email_hmac bytea NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE TABLE devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
  registration_id int NOT NULL,
  identity_key bytea NOT NULL,
  push_token text,
  CONSTRAINT one_device_v1 UNIQUE (account_id)
);
CREATE TABLE sessions (
  token_hash bytea PRIMARY KEY,
  device_id uuid NOT NULL REFERENCES devices ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON sessions (device_id);
-- kind: signed | ec (one-time) | kyber (one-time) | kyber_last (last resort). Public halves only.
CREATE TABLE prekeys (
  device_id uuid NOT NULL REFERENCES devices ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('signed','ec','kyber','kyber_last')),
  key_id int NOT NULL,
  public_key bytea NOT NULL,
  signature bytea,
  PRIMARY KEY (device_id, kind, key_id)
);
CREATE TABLE contacts (
  requester_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
  addressee_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
  state text NOT NULL CHECK (state IN ('pending','accepted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (requester_id, addressee_id),
  CHECK (requester_id <> addressee_id)
);
CREATE UNIQUE INDEX contacts_pair ON contacts (least(requester_id, addressee_id), greatest(requester_id, addressee_id));
CREATE INDEX ON contacts (addressee_id);
CREATE TABLE blocks (
  blocker_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
  PRIMARY KEY (blocker_id, blocked_id)
);
CREATE INDEX ON blocks (blocked_id);
CREATE TABLE reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid REFERENCES accounts ON DELETE SET NULL,
  reported_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE envelopes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seq bigint GENERATED ALWAYS AS IDENTITY,
  sender_device uuid NOT NULL REFERENCES devices ON DELETE CASCADE,
  recipient_device uuid NOT NULL REFERENCES devices ON DELETE CASCADE,
  client_msg_id uuid NOT NULL,
  type smallint NOT NULL,
  ciphertext bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '30 days',
  UNIQUE (sender_device, recipient_device, client_msg_id)
);
CREATE INDEX ON envelopes (recipient_device, seq);
CREATE INDEX ON envelopes (expires_at);
CREATE TABLE media_objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_device uuid NOT NULL REFERENCES devices ON DELETE CASCADE,
  storage_key text NOT NULL UNIQUE,
  upload_id text,
  byte_size bigint NOT NULL,
  state text NOT NULL DEFAULT 'uploading' CHECK (state IN ('uploading','ready')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '30 days'
);
CREATE INDEX ON media_objects (expires_at);
CREATE TABLE media_recipients (
  media_id uuid NOT NULL REFERENCES media_objects ON DELETE CASCADE,
  device_id uuid NOT NULL REFERENCES devices ON DELETE CASCADE,
  acked_at timestamptz,
  PRIMARY KEY (media_id, device_id)
);
CREATE INDEX ON media_recipients (device_id);
-- Whenever a media row disappears for any reason, its object is queued for deletion in the same transaction.
CREATE TABLE storage_deletions (
  storage_key text PRIMARY KEY,
  upload_id text,
  queued_at timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION queue_storage_deletion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO storage_deletions (storage_key, upload_id) VALUES (OLD.storage_key, OLD.upload_id) ON CONFLICT DO NOTHING;
  RETURN OLD;
END $$;
CREATE TRIGGER media_deleted AFTER DELETE ON media_objects FOR EACH ROW EXECUTE FUNCTION queue_storage_deletion();
