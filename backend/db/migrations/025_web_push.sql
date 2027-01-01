-- 025_web_push.sql — browser push for the installable web app, with room for later store-app tokens.
-- Existing Expo rows stay channel 'expo'. Phase 1 writes channel 'web'. Phase 2 store apps will write 'apns' or 'fcm'.
-- Web Push endpoints are longer than the old 255-character Expo tokens.

ALTER TABLE device_token
  ADD COLUMN IF NOT EXISTS channel text NOT NULL DEFAULT 'expo',
  ADD COLUMN IF NOT EXISTS p256dh text,
  ADD COLUMN IF NOT EXISTS auth_secret text;

ALTER TABLE device_token DROP CONSTRAINT IF EXISTS device_token_channel_check;
ALTER TABLE device_token
  ADD CONSTRAINT device_token_channel_check CHECK (channel IN ('expo', 'web', 'apns', 'fcm'));

ALTER TABLE device_token DROP CONSTRAINT IF EXISTS device_token_web_keys_check;
ALTER TABLE device_token
  ADD CONSTRAINT device_token_web_keys_check CHECK (
    channel <> 'web' OR (p256dh IS NOT NULL AND auth_secret IS NOT NULL)
  );

CREATE INDEX IF NOT EXISTS device_token_channel_idx ON device_token (channel);
