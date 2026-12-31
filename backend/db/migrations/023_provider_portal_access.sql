-- 023_provider_portal_access.sql — optional portal access for External KSA branches and International facilities.
-- Additive and safe to run before the new application code is deployed:
--   * existing facility inserts omit allow_portal_access and receive the default false
--   * the new role and table are unused by the current application
--   * existing sign-in, requests and email flow keep working after this script
-- RLS is enabled with no policies, matching every other table.

ALTER TABLE facility
  ADD COLUMN IF NOT EXISTS allow_portal_access boolean NOT NULL DEFAULT false;

ALTER TABLE facility DROP CONSTRAINT IF EXISTS facility_portal_access_external_only;
ALTER TABLE facility
  ADD CONSTRAINT facility_portal_access_external_only
  CHECK (
    NOT allow_portal_access
    OR facility_type IN ('ExternalKSAProviderBranch', 'InternationalFacility')
  );

INSERT INTO role (role_code, role_name) VALUES
  ('PROVIDER_STAFF', 'Provider Staff')
ON CONFLICT (role_code) DO NOTHING;

CREATE TABLE IF NOT EXISTS user_provider_scope (
  id              bigserial PRIMARY KEY,
  user_id         uuid NOT NULL REFERENCES portal_user(id),
  facility_id     uuid NOT NULL REFERENCES facility(id),
  effective_from  date NOT NULL DEFAULT current_date,
  effective_to    date,
  UNIQUE (user_id, facility_id, effective_from)
);
CREATE INDEX IF NOT EXISTS user_provider_scope_facility_idx ON user_provider_scope (facility_id);

CREATE OR REPLACE FUNCTION user_provider_scope_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM facility f
     WHERE f.id = NEW.facility_id
       AND f.facility_type IN ('ExternalKSAProviderBranch', 'InternationalFacility')
  ) THEN
    RAISE EXCEPTION 'Provider staff can only be linked to an External KSA branch or an International facility' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS user_provider_scope_guard ON user_provider_scope;
CREATE TRIGGER user_provider_scope_guard
  BEFORE INSERT OR UPDATE ON user_provider_scope
  FOR EACH ROW EXECUTE FUNCTION user_provider_scope_guard();

ALTER TABLE user_provider_scope ENABLE ROW LEVEL SECURITY;

INSERT INTO notification_template (template_code, template_name, description, subject_template, body_template, version)
SELECT 'ProviderPortalNotice', 'Provider portal notice',
       'Sent to a portal-enabled provider when the coordination team sends a request',
       'Please sign in: holiday dialysis request {{Request ID}}',
       E'Dear {{Provider Name}} team,\n\nA holiday dialysis request is waiting for your reply in the portal.\n\nPatient: {{Patient Initials}} (MRN {{MRN Masked}})\nTravel dates: {{Travel Dates}}\nSessions: {{Sessions}}\n\nPlease sign in to review the request, reply, and add comments. This email does not include clinical files.\n\n{{Portal Link}}',
       1
WHERE NOT EXISTS (SELECT 1 FROM notification_template WHERE template_code = 'ProviderPortalNotice');
