-- 024_provider_submitted_requests.sql — External KSA and International providers can submit requests to network clinics.
-- Additive: existing destination types, statuses and outbound requests keep working.
-- Safe to run before the new application code is deployed. The current application never writes the new values.
-- RLS is enabled with no policies, matching every other table.

-- 1) destination type Incoming (provider → network clinic)
ALTER TABLE holiday_dialysis_request DROP CONSTRAINT IF EXISTS holiday_dialysis_request_destination_type_check;
ALTER TABLE holiday_dialysis_request ADD CONSTRAINT holiday_dialysis_request_destination_type_check
  CHECK (destination_type IS NULL OR destination_type IN ('Internal','ExternalKSA','International','Incoming'));

-- 2) statuses for Internal dispatch, returned documents, and Internal confirmation
ALTER TABLE holiday_dialysis_request DROP CONSTRAINT IF EXISTS holiday_dialysis_request_current_status_check;
ALTER TABLE holiday_dialysis_request ADD CONSTRAINT holiday_dialysis_request_current_status_check CHECK (current_status IN
  ('Draft','PendingInternalDispatch','ReturnedForDocuments','PendingClinicResponse','PendingProviderEmail',
   'SentToProviderAwaitingResponse','AlternativeDatesProposed','PendingInternalConfirmation',
   'Confirmed','Rejected','Withdrawn','Completed'));

-- Incoming requests do not need a receiving clinic until Internal dispatches.
ALTER TABLE holiday_dialysis_request DROP CONSTRAINT IF EXISTS incoming_clinic_when_with_clinic;
ALTER TABLE holiday_dialysis_request ADD CONSTRAINT incoming_clinic_when_with_clinic CHECK (
  current_status = 'Draft'
  OR destination_type IS DISTINCT FROM 'Incoming'
  OR current_status IN ('PendingInternalDispatch','ReturnedForDocuments','Rejected','Withdrawn')
  OR receiving_facility_id IS NOT NULL
);

-- 3) SLA stages for the two new Internal waits
ALTER TABLE sla_rule DROP CONSTRAINT IF EXISTS sla_rule_stage_code_check;
ALTER TABLE sla_rule ADD CONSTRAINT sla_rule_stage_code_check CHECK (stage_code IN
  ('PendingClinicResponse','PendingProviderEmail','SentToProviderAwaitingResponse','AlternativeDatesProposed',
   'PendingInternalDispatch','PendingInternalConfirmation','Completion'));
INSERT INTO sla_rule (stage_code, target_days, reminder_frequency_days) VALUES
  ('PendingInternalDispatch', 2, 1),
  ('PendingInternalConfirmation', 2, 1)
ON CONFLICT (stage_code) DO NOTHING;

-- 4) each time Internal sends the request to a clinic
CREATE TABLE IF NOT EXISTS request_dispatch (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id            uuid NOT NULL REFERENCES holiday_dialysis_request(id),
  facility_id           uuid NOT NULL REFERENCES facility(id),
  dispatched_by_user_id uuid NOT NULL REFERENCES portal_user(id),
  dispatched_at         timestamptz NOT NULL DEFAULT now(),
  outcome               text NOT NULL DEFAULT 'Open' CHECK (outcome IN ('Open','Rejected','Withdrawn','Superseded')),
  closed_at             timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS rdsp_one_open ON request_dispatch (request_id) WHERE outcome = 'Open';
CREATE INDEX IF NOT EXISTS rdsp_request_idx ON request_dispatch (request_id, dispatched_at);
ALTER TABLE request_dispatch ENABLE ROW LEVEL SECURITY;

-- 5) email templates (masked identifiers only)
INSERT INTO notification_template (template_code, template_name, description, subject_template, body_template, version)
SELECT 'InboundSubmitted', 'Inbound request submitted',
       'Sent to Coordination Team – Internal when a provider submits a request to a network clinic',
       'New request from a provider: {{Request ID}}',
       E'Dear Coordination Team – Internal,\n\nA provider has submitted holiday dialysis request {{Request ID}}.\n\nPatient: {{Patient Initials}} (MRN {{MRN Masked}})\nDestination city: {{Destination}}\nTravel dates: {{Travel Dates}}\nSessions: {{Sessions}}\n\nPlease sign in to review the documents and send the request to a network clinic.',
       1
WHERE NOT EXISTS (SELECT 1 FROM notification_template WHERE template_code = 'InboundSubmitted');

INSERT INTO notification_template (template_code, template_name, description, subject_template, body_template, version)
SELECT 'InboundReturned', 'Inbound request returned for documents',
       'Sent to the provider when Internal returns an inbound request for documents',
       'Documents needed for request {{Request ID}}',
       E'Dear {{Requester}},\n\nCoordination Team – Internal has returned request {{Request ID}} because a document is missing or cannot be read.\n\nPlease sign in, attach the documents, and submit the request again.',
       1
WHERE NOT EXISTS (SELECT 1 FROM notification_template WHERE template_code = 'InboundReturned');

INSERT INTO notification_template (template_code, template_name, description, subject_template, body_template, version)
SELECT 'InboundAwaitingConfirm', 'Inbound request waiting for confirmation',
       'Sent to Coordination Team – Internal when a clinic approves an inbound request or the provider accepts proposed dates',
       'Check and send confirmation: {{Request ID}}',
       E'Dear Coordination Team – Internal,\n\nRequest {{Request ID}} is ready for you to check and send the confirmation.\n\nPatient: {{Patient Initials}} (MRN {{MRN Masked}})\nClinic: {{Clinic Name}}\nConfirmed dates: {{Confirmed Dates}}\n\nThe provider is not told until you send the confirmation.',
       1
WHERE NOT EXISTS (SELECT 1 FROM notification_template WHERE template_code = 'InboundAwaitingConfirm');

INSERT INTO notification_template (template_code, template_name, description, subject_template, body_template, version)
SELECT 'InboundConfirmed', 'Inbound request confirmed',
       'Sent to the provider after Internal sends the confirmation',
       'Confirmed: holiday dialysis request {{Request ID}}',
       E'Dear {{Requester}},\n\nRequest {{Request ID}} is confirmed.\n\nPatient: {{Patient Initials}} (MRN {{MRN Masked}})\nClinic: {{Clinic Name}}\nConfirmed dates: {{Confirmed Dates}}\n\nPlease sign in to download the confirmation letter. This email does not include clinical files.',
       1
WHERE NOT EXISTS (SELECT 1 FROM notification_template WHERE template_code = 'InboundConfirmed');

INSERT INTO notification_template (template_code, template_name, description, subject_template, body_template, version)
SELECT 'InboundRejected', 'Inbound request closed',
       'Sent to the provider when Internal closes an inbound request',
       'Request {{Request ID}} was not accepted',
       E'Dear {{Requester}},\n\nRequest {{Request ID}} was not accepted.\n\nReason: {{Reason}}\n\nPlease sign in to the portal for details.',
       1
WHERE NOT EXISTS (SELECT 1 FROM notification_template WHERE template_code = 'InboundRejected');
