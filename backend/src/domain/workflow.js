// Request workflow (spec §3, §6.4, §7, §10). Every state-changing action is gated on
// (1) the exact current status, (2) destination type and (3) the user's role/clinic — never on hidden buttons alone.
import { ROLES, ROLE_LABELS, STATUS, DEST, ACTIONS, ACTIVE_STATUSES, MAX_PROPOSAL_ROUNDS, isIncoming } from './constants.js';
import { hasRole, inClinic, canView, ownsExternalKsaRequest, ownsInternationalRequest, ownsInternalRequest, hasActiveInternalCoordinator, isProviderStaff } from './access.js';

const isExternal = (r) => r.destinationType !== DEST.INTERNAL && !isIncoming(r);
const isCreator = (u, r) => r.createdBy === u.id;
const inboundProvider = (u, r) => isIncoming(r) && isProviderStaff(u) && canView(r, u)
  && Array.isArray(u.providerFacilityIds) && u.providerFacilityIds.includes(r.requestingFacilityId);
/** Clinic Staff at the requesting (home) clinic, or Provider Staff who submitted an inbound request. */
export const isRequester = (u, r) => (hasRole(u, ROLES.CLINIC_STAFF) && inClinic(u, r.requestingFacilityId)) || inboundProvider(u, r);
/** Clinic Staff at the receiving clinic of an Internal or Incoming request. */
export const isReceivingClinic = (u, r) => (r.destinationType === DEST.INTERNAL || isIncoming(r))
  && hasRole(u, ROLES.CLINIC_STAFF) && inClinic(u, r.receivingFacilityId);
const isInternalTeam = (u) => hasRole(u, ROLES.COORD_INTERNAL);
/** External KSA or International owner (or supervisor of that team) for provider-email actions. */
const isProviderCoordinator = (u, r) => ownsExternalKsaRequest(u, r) || ownsInternationalRequest(u, r);
/** Provider Staff at the facility the request was sent to, while that facility still has portal access. */
export const isSentProvider = (u, r) => isProviderStaff(u) && canView(r, u)
  && Array.isArray(u.providerFacilityIds) && u.providerFacilityIds.includes(r.selectedFacilityId);
const canRecordProviderReply = (u, r) => isProviderCoordinator(u, r) || isSentProvider(u, r);
/**
 * Who marks a request completed (§7).
 * Incoming: Clinic Staff at the receiving clinic, once the patient has finished treatment.
 * Internal: the owning Internal coordinator or an Internal supervisor when a coordinator is assigned;
 * the receiving clinic when the home clinic has no Internal coordinator.
 * External KSA / International: the matching team's owner or supervisor, or Provider Staff at the
 * sent facility while that facility still has portal access.
 */
export const isCoordinatorFor = (u, r) => {
  if (isIncoming(r)) return false;
  if (r.destinationType === DEST.INTERNAL) {
    if (ownsInternalRequest(u, r)) return true;
    return !hasActiveInternalCoordinator(r) && isReceivingClinic(u, r);
  }
  return isProviderCoordinator(u, r);
};

/** Incoming: receiving clinic. Otherwise the coordination team (or Internal receiving clinic) and, for a portal facility, the sent provider. */
export const canComplete = (u, r) => (isIncoming(r) ? isReceivingClinic(u, r) : isCoordinatorFor(u, r)
  || (r.destinationType !== DEST.INTERNAL && isSentProvider(u, r)));

const providerTeamLabel = (r) => (r.destinationType === DEST.EXTERNAL_KSA
  ? ROLE_LABELS.COORD_EXTERNAL_KSA
  : ROLE_LABELS.COORD_INTERNATIONAL);

const roundsLeft = (r) => ((r.proposalRounds ?? 0) >= MAX_PROPOSAL_ROUNDS
  ? `Other dates have already been proposed ${MAX_PROPOSAL_ROUNDS} times. Approve or decline this time.` : null);

/**
 * from: statuses the action is valid in. who: role/clinic predicate. to: resulting status (or fn).
 * when: extra time condition (returns null when OK, or a message).
 */
export const RULES = Object.freeze({
  [ACTIONS.EDIT_DRAFT]:    { from: [STATUS.DRAFT, STATUS.RETURNED_DOCS], who: isCreator },
  [ACTIONS.DISCARD_DRAFT]: { from: [STATUS.DRAFT], who: isCreator },
  [ACTIONS.SUBMIT]: {
    from: [STATUS.DRAFT, STATUS.RETURNED_DOCS],
    who: (u, r) => {
      if (!isCreator(u, r)) return false;
      if (isIncoming(r)) return hasRole(u, ROLES.PROVIDER_STAFF);
      return hasRole(u, ROLES.CLINIC_STAFF) && r.status === STATUS.DRAFT;
    },
    to: (r) => {
      if (isIncoming(r)) return STATUS.PENDING_DISPATCH;
      if (isExternal(r)) return STATUS.PENDING_PROVIDER_EMAIL;
      return STATUS.PENDING_CLINIC;
    },
  },
  [ACTIONS.APPROVE]: {
    from: [STATUS.PENDING_CLINIC], who: isReceivingClinic,
    to: (r) => (isIncoming(r) ? STATUS.PENDING_CONFIRM : STATUS.CONFIRMED),
  },
  [ACTIONS.REJECT]: {
    from: [STATUS.PENDING_CLINIC], who: isReceivingClinic,
    to: (r) => (isIncoming(r) ? STATUS.PENDING_DISPATCH : STATUS.REJECTED),
  },
  // Any Internal user may open Send to a clinic. The clinic itself must be one they may send to (see dispatchToClinic).
  [ACTIONS.DISPATCH_TO_CLINIC]: { from: [STATUS.PENDING_DISPATCH], who: isInternalTeam, to: STATUS.PENDING_CLINIC },
  [ACTIONS.RETURN_FOR_DOCUMENTS]: { from: [STATUS.PENDING_DISPATCH], who: isInternalTeam, to: STATUS.RETURNED_DOCS },
  [ACTIONS.CLOSE_INBOUND]: { from: [STATUS.PENDING_DISPATCH], who: isInternalTeam, to: STATUS.REJECTED },
  [ACTIONS.SEND_CONFIRMATION]: { from: [STATUS.PENDING_CONFIRM], who: isInternalTeam, to: STATUS.CONFIRMED },
  [ACTIONS.SEND_TO_PROVIDER]:   { from: [STATUS.PENDING_PROVIDER_EMAIL], who: isProviderCoordinator, to: STATUS.SENT_TO_PROVIDER },
  [ACTIONS.RESEND_TO_PROVIDER]: { from: [STATUS.SENT_TO_PROVIDER], who: isProviderCoordinator },
  [ACTIONS.RECORD_PROVIDER_APPROVED]: { from: [STATUS.SENT_TO_PROVIDER], who: canRecordProviderReply, to: STATUS.CONFIRMED },
  [ACTIONS.RECORD_PROVIDER_DECLINED]: { from: [STATUS.SENT_TO_PROVIDER], who: canRecordProviderReply, to: STATUS.REJECTED },
  // Other dates instead of a straight decline: the receiving clinic (Internal) or the provider via the coordination team (External).
  [ACTIONS.PROPOSE_DATES]: {
    from: [STATUS.PENDING_CLINIC], who: isReceivingClinic, to: STATUS.ALT_PROPOSED, when: roundsLeft,
  },
  [ACTIONS.RECORD_PROVIDER_ALTERNATIVE]: {
    from: [STATUS.SENT_TO_PROVIDER], who: canRecordProviderReply, to: STATUS.ALT_PROPOSED, when: roundsLeft,
  },
  // The requesting clinic answers: accept one option (confirms the request) or ask for other dates (back to the decider).
  [ACTIONS.ACCEPT_PROPOSED_DATES]: {
    from: [STATUS.ALT_PROPOSED], who: isRequester,
    to: (r) => (isIncoming(r) ? STATUS.PENDING_CONFIRM : STATUS.CONFIRMED),
  },
  [ACTIONS.REQUEST_OTHER_DATES]: {
    from: [STATUS.ALT_PROPOSED], who: isRequester,
    to: (r) => (isIncoming(r) || !isExternal(r) ? STATUS.PENDING_CLINIC : STATUS.PENDING_PROVIDER_EMAIL),
    when: (r) => ((r.proposalRounds ?? 0) >= MAX_PROPOSAL_ROUNDS
      ? `Dates have been proposed ${MAX_PROPOSAL_ROUNDS} times. Accept one of the options or withdraw the request.` : null),
  },
  [ACTIONS.WITHDRAW]: { from: ACTIVE_STATUSES, who: isRequester, to: STATUS.WITHDRAWN },
  [ACTIONS.COMPLETE]: {
    from: [STATUS.CONFIRMED],
    who: canComplete,
    to: STATUS.COMPLETED,
  },
  [ACTIONS.ATTACH_DOCUMENT]: {
    from: [STATUS.SENT_TO_PROVIDER, STATUS.ALT_PROPOSED, STATUS.CONFIRMED, STATUS.REJECTED, STATUS.WITHDRAWN, STATUS.COMPLETED],
    who: isSentProvider,
  },
  [ACTIONS.COMMENT]: { from: Object.values(STATUS).filter((s) => s !== STATUS.DRAFT), who: (u, r) => canView(r, u) },
  [ACTIONS.DOWNLOAD_LETTER]: { from: [STATUS.CONFIRMED, STATUS.COMPLETED], who: (u, r) => canView(r, u) },
});

/**
 * @returns {{ok:true} | {ok:false, code:'FORBIDDEN'|'INVALID_STATE'|'NOT_YET'|'UNKNOWN_ACTION', message:string}}
 */
export function checkAction(action, r, user, today) {
  const rule = RULES[action];
  if (!rule) return { ok: false, code: 'UNKNOWN_ACTION', message: `Unknown action ${action}.` };
  if (!rule.from.includes(r.status)) {
    return { ok: false, code: 'INVALID_STATE', message: `This action is not available while the request is ${r.status}.` };
  }
  if (!rule.who(user, r)) return { ok: false, code: 'FORBIDDEN', message: 'You do not have permission to do this on this request.' };
  if (rule.when) {
    const msg = rule.when(r, today);
    if (msg) return { ok: false, code: 'NOT_YET', message: msg };
  }
  return { ok: true };
}

/** Actions the user can take right now (drives which buttons the UI renders). */
export function allowedActions(r, user, today) {
  return Object.keys(RULES).filter((a) => checkAction(a, r, user, today).ok);
}

/** Actions whose role/state match but whose time condition is not yet met (UI shows them disabled with a reason). */
export function pendingActions(r, user, today) {
  return Object.keys(RULES)
    .map((a) => ({ action: a, res: checkAction(a, r, user, today) }))
    .filter((x) => x.res.code === 'NOT_YET')
    .map((x) => ({ action: x.action, reason: x.res.message }));
}

export function nextStatus(action, r) {
  const to = RULES[action]?.to;
  return typeof to === 'function' ? to(r) : to ?? null;
}

/** Days pending on the current step and whether it is past the SLA target (spec §5, §9). */
export function pendingInfo(r, sla, today, now = new Date()) {
  if (ACTIVE_STATUSES.includes(r.status)) {
    const days = Math.floor((now.getTime() - new Date(r.statusChangedAt).getTime()) / 86_400_000);
    const target = sla?.[r.status]?.targetDays;
    return { days, target, overdue: target != null && days > target, kind: 'step' };
  }
  if (r.status === STATUS.CONFIRMED) {
    const days = Math.floor((now.getTime() - new Date(r.statusChangedAt).getTime()) / 86_400_000);
    const target = sla?.Completion?.targetDays;
    return { days, target, overdue: target != null && days > target, kind: 'completion' };
  }
  return null;
}

/** Who the request is waiting on, in plain words (for the detail page). */
export function waitingOn(r) {
  switch (r.status) {
    case STATUS.DRAFT: return 'Not submitted yet.';
    case STATUS.PENDING_DISPATCH: return 'Waiting for Coordination Team – Internal to send this request to a network clinic.';
    case STATUS.RETURNED_DOCS: return 'Coordination Team – Internal asked for documents. Update the files and submit again.';
    case STATUS.PENDING_CONFIRM: return 'The clinic approved. Waiting for Coordination Team – Internal to check and send the confirmation.';
    case STATUS.PENDING_CLINIC: return `Waiting for ${r.receivingFacilityName || 'the receiving clinic'} to approve or reject.`;
    case STATUS.PENDING_PROVIDER_EMAIL: return `Waiting for ${providerTeamLabel(r)} to email the provider.`;
    case STATUS.SENT_TO_PROVIDER: return r.selectedFacilityPortalAccess
      ? `Waiting for ${r.selectedFacilityName || r.receivingFacilityName || 'the provider'} to reply in the portal.`
      : `Waiting for ${r.selectedFacilityName || r.receivingFacilityName || r.freeTextFacility || 'the provider'} to reply. The coordination team will record the reply here.`;
    case STATUS.ALT_PROPOSED: return `Other dates were proposed. Waiting for ${isIncoming(r) ? (r.requestingFacilityName || 'the provider') : (r.requestingFacilityName || 'the requesting clinic')} to accept one, ask for other dates, or withdraw.`;
    case STATUS.CONFIRMED:
      if (isIncoming(r)) return 'Sessions confirmed. The receiving clinic marks the request completed.';
      if (r.destinationType === DEST.INTERNAL && !hasActiveInternalCoordinator(r)) {
        return 'Sessions confirmed. The receiving clinic marks the request completed.';
      }
      if (r.destinationType !== DEST.INTERNAL && r.selectedFacilityPortalAccess) {
        return 'Sessions confirmed. The coordination team or the provider can mark the request completed.';
      }
      return 'Sessions confirmed. The coordination team marks the request completed.';
    case STATUS.COMPLETED: return 'This request is complete and read-only. Comments can still be added.';
    case STATUS.REJECTED: return 'This request was not accepted. Submit a new request to rebook.';
    case STATUS.WITHDRAWN: return 'This request was withdrawn. No further action is needed.';
    default: return '';
  }
}
