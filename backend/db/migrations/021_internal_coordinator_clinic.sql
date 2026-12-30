-- 021_internal_coordinator_clinic.sql — one Coordination Team – Internal user may own each network clinic.
-- International assignments stay in clinic_coordinator, so the current International screen keeps working
-- until this migration and the matching code are both in place.
-- Unassigned clinics, and clinics whose Internal coordinator is inactive, are covered by an Internal supervisor.
-- RLS is enabled with no policies, matching every other table.

CREATE TABLE IF NOT EXISTS clinic_internal_coordinator (
  clinic_id      uuid PRIMARY KEY REFERENCES facility(id) ON DELETE CASCADE,
  coordinator_id uuid NOT NULL REFERENCES portal_user(id) ON DELETE CASCADE,
  assigned_at    timestamptz NOT NULL DEFAULT now(),
  assigned_by    uuid REFERENCES portal_user(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS clinic_internal_coordinator_coordinator_idx ON clinic_internal_coordinator (coordinator_id);

CREATE OR REPLACE FUNCTION clinic_internal_coordinator_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM facility f
     WHERE f.id = NEW.clinic_id AND f.facility_type = 'DiaverumClinic'
  ) THEN
    RAISE EXCEPTION 'A coordinator can only be assigned to a network clinic' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM portal_user u
      JOIN user_role ur ON ur.user_id = u.id AND ur.role_code = 'COORD_INTERNAL'
           AND ur.effective_from <= current_date AND (ur.effective_to IS NULL OR ur.effective_to >= current_date)
     WHERE u.id = NEW.coordinator_id AND u.account_status = 'Active'
  ) THEN
    RAISE EXCEPTION 'The coordinator must be an active Coordination Team – Internal user' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS clinic_internal_coordinator_guard ON clinic_internal_coordinator;
CREATE TRIGGER clinic_internal_coordinator_guard
  BEFORE INSERT OR UPDATE ON clinic_internal_coordinator
  FOR EACH ROW EXECUTE FUNCTION clinic_internal_coordinator_guard();

ALTER TABLE clinic_internal_coordinator ENABLE ROW LEVEL SECURITY;
