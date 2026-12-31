// Controlled values shared by backend and frontend (spec §14.4).
// This folder (src/domain) must stay dependency-free and runtime-agnostic: the React app imports it via the "@domain" alias.

export const ROLES = Object.freeze({
  CLINIC_STAFF: 'CLINIC_STAFF',
  COORD_INTERNAL: 'COORD_INTERNAL',
  COORD_EXTERNAL_KSA: 'COORD_EXTERNAL_KSA',
  COORD_INTERNATIONAL: 'COORD_INTERNATIONAL',
  PROVIDER_STAFF: 'PROVIDER_STAFF',
  IT_ADMIN: 'IT_ADMIN',
});

export const ROLE_LABELS = Object.freeze({
  CLINIC_STAFF: 'Clinic Staff',
  COORD_INTERNAL: 'Coordination Team – Internal',
  COORD_EXTERNAL_KSA: 'Coordination Team – External KSA',
  COORD_INTERNATIONAL: 'Coordination Team – International',
  PROVIDER_STAFF: 'Provider Staff',
  IT_ADMIN: 'IT Admin',
});

export const STATUS = Object.freeze({
  DRAFT: 'Draft',
  PENDING_DISPATCH: 'PendingInternalDispatch',
  RETURNED_DOCS: 'ReturnedForDocuments',
  PENDING_CLINIC: 'PendingClinicResponse',
  PENDING_PROVIDER_EMAIL: 'PendingProviderEmail',
  SENT_TO_PROVIDER: 'SentToProviderAwaitingResponse',
  ALT_PROPOSED: 'AlternativeDatesProposed',
  PENDING_CONFIRM: 'PendingInternalConfirmation',
  CONFIRMED: 'Confirmed',
  REJECTED: 'Rejected',
  WITHDRAWN: 'Withdrawn',
  COMPLETED: 'Completed',
});

export const STATUS_ORDER = [
  STATUS.DRAFT, STATUS.PENDING_DISPATCH, STATUS.RETURNED_DOCS, STATUS.PENDING_CLINIC, STATUS.PENDING_PROVIDER_EMAIL,
  STATUS.SENT_TO_PROVIDER, STATUS.ALT_PROPOSED, STATUS.PENDING_CONFIRM,
  STATUS.CONFIRMED, STATUS.COMPLETED, STATUS.REJECTED, STATUS.WITHDRAWN,
];

export const STATUS_META = Object.freeze({
  Draft: { label: 'Draft', short: 'Draft', tone: 'draft' },
  PendingInternalDispatch: { label: 'Waiting for Internal Dispatch', short: 'To dispatch', tone: 'pending' },
  ReturnedForDocuments: { label: 'Returned for Documents', short: 'Documents needed', tone: 'waiting' },
  PendingClinicResponse: { label: 'Pending Clinic Response', short: 'Pending Clinic Response', tone: 'pending' },
  PendingProviderEmail: { label: 'Pending Provider Email', short: 'Pending Provider Email', tone: 'pending' },
  SentToProviderAwaitingResponse: { label: 'Sent to Provider – Awaiting Response', short: 'Awaiting Provider', tone: 'waiting' },
  AlternativeDatesProposed: { label: 'Other Dates Proposed – Awaiting Requester', short: 'Other dates proposed', tone: 'waiting' },
  PendingInternalConfirmation: { label: 'Waiting for Internal', short: 'With Internal', tone: 'pending' },
  Confirmed: { label: 'Confirmed', short: 'Confirmed', tone: 'good' },
  Completed: { label: 'Completed', short: 'Completed', tone: 'done' },
  Rejected: { label: 'Rejected', short: 'Rejected', tone: 'bad' },
  Withdrawn: { label: 'Withdrawn', short: 'Withdrawn', tone: 'muted' },
});

/** Statuses where someone still has to act (they count towards "days pending" and SLA). */
export const ACTIVE_STATUSES = [
  STATUS.PENDING_DISPATCH, STATUS.RETURNED_DOCS, STATUS.PENDING_CLINIC, STATUS.PENDING_PROVIDER_EMAIL,
  STATUS.SENT_TO_PROVIDER, STATUS.ALT_PROPOSED, STATUS.PENDING_CONFIRM,
];
export const TERMINAL_STATUSES = [STATUS.REJECTED, STATUS.WITHDRAWN, STATUS.COMPLETED];

export const DEST = Object.freeze({ INTERNAL: 'Internal', EXTERNAL_KSA: 'ExternalKSA', INTERNATIONAL: 'International', INCOMING: 'Incoming' });
export const DEST_LABELS = Object.freeze({ Internal: 'Internal', ExternalKSA: 'External KSA', International: 'International', Incoming: 'To a network clinic' });

export const FACILITY_TYPE = Object.freeze({
  CLINIC: 'DiaverumClinic',
  EXTERNAL_KSA: 'ExternalKSAProviderBranch',
  INTERNATIONAL: 'InternationalFacility',
});
export const FACILITY_TYPE_LABELS = Object.freeze({
  DiaverumClinic: 'Network clinic',
  ExternalKSAProviderBranch: 'External KSA branch',
  InternationalFacility: 'International facility',
});
/** Which facility type a destination type routes to. */
export const FACILITY_TYPE_FOR_DEST = Object.freeze({
  Internal: FACILITY_TYPE.CLINIC,
  Incoming: FACILITY_TYPE.CLINIC,
  ExternalKSA: FACILITY_TYPE.EXTERNAL_KSA,
  International: FACILITY_TYPE.INTERNATIONAL,
});

export const isIncoming = (r) => r?.destinationType === DEST.INCOMING;
export const INBOUND_DOC_TYPES = ['MedicalReport', 'IDCopy', 'SerologyReport'];

export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export const DOC_TYPES = Object.freeze({
  MOHApproval:    { label: 'MOH Approval',    ext: ['pdf', 'jpg', 'jpeg', 'png', 'eml'], wizard: true },
  MODApproval:    { label: 'MOD Approval',    ext: ['pdf', 'jpg', 'jpeg', 'png', 'eml'], wizard: true },
  MedicalReport:  { label: 'Medical Report',  ext: ['pdf', 'jpg', 'jpeg', 'png'], wizard: true },
  SerologyReport: { label: 'Serology Report', ext: ['pdf', 'jpg', 'jpeg', 'png'], wizard: true },
  IDCopy:         { label: 'ID Copy',         ext: ['pdf', 'jpg', 'jpeg', 'png'], wizard: true },
  ProviderReply:  { label: 'Provider Reply',  ext: ['pdf', 'jpg', 'jpeg', 'png', 'eml'], wizard: false },
  OtherApproved:  { label: 'Other document',  ext: ['pdf', 'jpg', 'jpeg', 'png', 'eml'], wizard: false },
});
export const WIZARD_DOC_TYPES = ['MOHApproval', 'MODApproval', 'MedicalReport', 'SerologyReport', 'IDCopy'];
/** Files a portal provider may open: the same set the provider email already sends, plus a reply file and documents they attach. */
export const PROVIDER_DOC_TYPES = [...WIZARD_DOC_TYPES, 'ProviderReply', 'OtherApproved'];

export const CONTENT_TYPES = Object.freeze({
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', eml: 'message/rfc822',
});

export const SLA_STAGES = Object.freeze([
  { code: 'PendingInternalDispatch', label: 'Waiting for Internal Dispatch', help: 'Time for Coordination Team – Internal to send an inbound request to a clinic' },
  { code: 'PendingClinicResponse', label: 'Pending Clinic Response', help: 'Time for the receiving clinic to approve or reject' },
  { code: 'PendingProviderEmail', label: 'Pending Provider Email', help: 'Time for the coordination team to email the provider' },
  { code: 'SentToProviderAwaitingResponse', label: 'Awaiting Provider Response', help: 'Time allowed for the provider to reply' },
  { code: 'AlternativeDatesProposed', label: 'Answer to Proposed Dates', help: 'Time for the requester to accept proposed dates or ask for others' },
  { code: 'PendingInternalConfirmation', label: 'Waiting for Internal Confirmation', help: 'Time for Coordination Team – Internal to check and send the confirmation' },
  { code: 'Completion', label: 'Confirmation to Completion', help: 'Time after confirmation to mark the request completed' },
]);

export const ACTIONS = Object.freeze({
  EDIT_DRAFT: 'editDraft',
  DISCARD_DRAFT: 'discardDraft',
  SUBMIT: 'submit',
  APPROVE: 'approve',
  REJECT: 'reject',
  SEND_TO_PROVIDER: 'sendToProvider',
  RESEND_TO_PROVIDER: 'resendToProvider',
  RECORD_PROVIDER_APPROVED: 'recordProviderApproved',
  RECORD_PROVIDER_DECLINED: 'recordProviderDeclined',
  PROPOSE_DATES: 'proposeDates',
  RECORD_PROVIDER_ALTERNATIVE: 'recordProviderAlternative',
  ACCEPT_PROPOSED_DATES: 'acceptProposedDates',
  REQUEST_OTHER_DATES: 'requestOtherDates',
  WITHDRAW: 'withdraw',
  COMPLETE: 'complete',
  COMMENT: 'comment',
  DOWNLOAD_LETTER: 'downloadLetter',
  ATTACH_DOCUMENT: 'attachDocument',
  DISPATCH_TO_CLINIC: 'dispatchToClinic',
  RETURN_FOR_DOCUMENTS: 'returnForDocuments',
  CLOSE_INBOUND: 'closeInbound',
  SEND_CONFIRMATION: 'sendConfirmation',
});

/** Proposing other dates: up to this many options per proposal and this many proposal rounds per request. */
export const MAX_DATE_OPTIONS = 3;
export const MAX_PROPOSAL_ROUNDS = 3;

export const REASON_MIN = 10;
export const REASON_MAX = 500;
/** Confirmed session dates may sit this many days outside the requested travel window ("reasonably match", spec §7). */
export const CONFIRMED_DATES_TOLERANCE_DAYS = 2;

export const MERGE_FIELDS = [
  'Request ID', 'Patient Initials', 'MRN Masked', 'Destination', 'Destination Type', 'Travel Dates', 'Sessions', 'Modality',
  'Clinic Name', 'Provider Name', 'Requester', 'Status', 'Confirmed Dates', 'Reason', 'Days Pending', 'Target Days',
];

/** Dashboard summary cards, per role (spec §5 + prototype). Keys map to SQL predicates in services/requests.js. */
export const KPI_DEFS = Object.freeze({
  inprog:   { label: 'In progress' },
  mine:     { label: 'Waiting on your clinic', tone: 'accent' },
  conf:     { label: 'Confirmed' },
  drafts:   { label: 'Drafts' },
  toemail:  { label: 'To email provider', tone: 'accent' },
  awaiting: { label: 'Awaiting provider reply' },
  overdue:  { label: 'Overdue', tone: 'bad' },
  pcr:      { label: 'Pending clinic response' },
  ready:    { label: 'Ready to complete', tone: 'accent' },
  dispatch: { label: 'To dispatch', tone: 'accent' },
  toconfirm:{ label: 'To confirm', tone: 'accent' },
});
export const KPI_BY_ROLE = Object.freeze({
  CLINIC_STAFF: ['inprog', 'mine', 'conf', 'drafts', 'ready'],
  COORD_INTERNAL: ['dispatch', 'toconfirm', 'pcr', 'overdue', 'ready', 'conf'],
  COORD_EXTERNAL_KSA: ['toemail', 'awaiting', 'overdue', 'conf'],
  COORD_INTERNATIONAL: ['toemail', 'awaiting', 'overdue', 'conf'],
  PROVIDER_STAFF: ['awaiting', 'overdue', 'conf', 'drafts'],
  IT_ADMIN: [],
});
export function kpiKeysFor(roles = []) {
  const keys = [];
  for (const r of ['CLINIC_STAFF', 'COORD_INTERNAL', 'COORD_EXTERNAL_KSA', 'COORD_INTERNATIONAL', 'PROVIDER_STAFF']) {
    if (roles.includes(r)) for (const k of KPI_BY_ROLE[r]) if (!keys.includes(k)) keys.push(k);
  }
  return keys;
}
