-- 020_coordinator_clinic.sql — one Coordination Team – International user may own each network clinic.
-- Unassigned clinics, and clinics whose coordinator is inactive, are covered by a CX supervisor.
-- RLS is enabled with no policies, matching every other table: Supabase REST sees nothing; the backend role bypasses RLS.

ALTER TABLE portal_user
  ADD COLUMN IF NOT EXISTS is_coordination_supervisor boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS clinic_coordinator (
  clinic_id      uuid PRIMARY KEY REFERENCES facility(id) ON DELETE CASCADE,
  coordinator_id uuid NOT NULL REFERENCES portal_user(id) ON DELETE CASCADE,
  assigned_at    timestamptz NOT NULL DEFAULT now(),
  assigned_by    uuid REFERENCES portal_user(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS clinic_coordinator_coordinator_idx ON clinic_coordinator (coordinator_id);

CREATE OR REPLACE FUNCTION clinic_coordinator_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM facility f
     WHERE f.id = NEW.clinic_id AND f.facility_type = 'DiaverumClinic'
  ) THEN
    RAISE EXCEPTION 'A coordinator can only be assigned to a network clinic' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM portal_user u
      JOIN user_role ur ON ur.user_id = u.id AND ur.role_code = 'COORD_INTERNATIONAL'
           AND ur.effective_from <= current_date AND (ur.effective_to IS NULL OR ur.effective_to >= current_date)
     WHERE u.id = NEW.coordinator_id AND u.account_status = 'Active'
  ) THEN
    RAISE EXCEPTION 'The coordinator must be an active Coordination Team – International user' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS clinic_coordinator_guard ON clinic_coordinator;
CREATE TRIGGER clinic_coordinator_guard
  BEFORE INSERT OR UPDATE ON clinic_coordinator
  FOR EACH ROW EXECUTE FUNCTION clinic_coordinator_guard();

ALTER TABLE clinic_coordinator ENABLE ROW LEVEL SECURITY;
