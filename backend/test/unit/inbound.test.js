import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROLES, STATUS, DEST, ACTIONS } from '../../src/domain/constants.js';
import { checkAction, nextStatus, waitingOn } from '../../src/domain/workflow.js';
import { canView, visibilitySql, canSendIncomingToClinic, hasIncomingDispatchClinics } from '../../src/domain/access.js';
import { validateAttachmentsStep, validateDestinationStep, validateForSubmit } from '../../src/domain/validation.js';

const JED = 'c1000000-0000-4000-8000-000000000002';
const DV = 'f-dv-jed';
const TODAY = '2026-10-12';
const users = {
  noura: { id: 'u13', roles: [ROLES.PROVIDER_STAFF], clinicIds: [], providerFacilityIds: [DV] },
  other: { id: 'u14', roles: [ROLES.PROVIDER_STAFF], clinicIds: [], providerFacilityIds: ['f-dv-ruh'] },
  sara: { id: 'u3', roles: [ROLES.COORD_INTERNAL], clinicIds: [], coordinationSupervisor: true, internalCoordinatorClinicIds: [] },
  huda: { id: 'u9', roles: [ROLES.COORD_INTERNAL], clinicIds: [], coordinationSupervisor: false, internalCoordinatorClinicIds: [] },
  majid: { id: 'u10', roles: [ROLES.COORD_INTERNAL], clinicIds: [], coordinationSupervisor: false, internalCoordinatorClinicIds: [JED] },
  omar: { id: 'u2', roles: [ROLES.CLINIC_STAFF], clinicIds: [JED] },
  faisal: { id: 'u4', roles: [ROLES.COORD_INTERNATIONAL], clinicIds: [], coordinationSupervisor: true },
  mohamad: { id: 'u11', roles: [ROLES.COORD_EXTERNAL_KSA], clinicIds: [], coordinationSupervisor: true },
};
const inbound = (o = {}) => ({
  id: 'r-in', status: STATUS.DRAFT, destinationType: DEST.INCOMING, createdBy: 'u13',
  requestingFacilityId: DV, receivingFacilityId: null, travelStart: '2026-11-01', travelEnd: '2026-11-10',
  requestingFacilityPortalAccess: true, requestingFacilityActive: true, destinationCity: 'Jeddah', ...o,
});

test('inbound submit goes to Internal dispatch, not straight to a clinic', () => {
  assert.equal(nextStatus(ACTIONS.SUBMIT, inbound()), STATUS.PENDING_DISPATCH);
  assert.ok(checkAction(ACTIONS.SUBMIT, inbound(), users.noura, TODAY).ok);
  assert.equal(checkAction(ACTIONS.SUBMIT, inbound(), users.omar, TODAY).code, 'FORBIDDEN');
});

test('the whole Internal team can dispatch; other coordinators cannot', () => {
  const r = inbound({ status: STATUS.PENDING_DISPATCH });
  assert.ok(checkAction(ACTIONS.DISPATCH_TO_CLINIC, r, users.sara, TODAY).ok);
  assert.ok(checkAction(ACTIONS.DISPATCH_TO_CLINIC, r, users.huda, TODAY).ok);
  assert.equal(checkAction(ACTIONS.DISPATCH_TO_CLINIC, r, users.faisal, TODAY).code, 'FORBIDDEN');
  assert.equal(checkAction(ACTIONS.DISPATCH_TO_CLINIC, r, users.mohamad, TODAY).code, 'FORBIDDEN');
  assert.equal(checkAction(ACTIONS.DISPATCH_TO_CLINIC, r, users.noura, TODAY).code, 'FORBIDDEN');
});

test('inbound send targets follow Internal clinic assignments; a supervisor may send to any clinic', () => {
  const riyadh = 'c1000000-0000-4000-8000-000000000001';
  assert.equal(hasIncomingDispatchClinics(users.sara), true);
  assert.equal(canSendIncomingToClinic(users.sara, JED), true);
  assert.equal(canSendIncomingToClinic(users.sara, riyadh), true);
  assert.equal(hasIncomingDispatchClinics(users.majid), true);
  assert.equal(canSendIncomingToClinic(users.majid, JED), true);
  assert.equal(canSendIncomingToClinic(users.majid, riyadh), false);
  assert.equal(hasIncomingDispatchClinics(users.huda), false);
  assert.equal(canSendIncomingToClinic(users.huda, JED), false);
  assert.equal(canSendIncomingToClinic(users.faisal, JED), false);
});

test('clinic approval waits for Internal confirmation; reject returns to Internal', () => {
  const r = inbound({ status: STATUS.PENDING_CLINIC, receivingFacilityId: JED });
  assert.equal(nextStatus(ACTIONS.APPROVE, r), STATUS.PENDING_CONFIRM);
  assert.equal(nextStatus(ACTIONS.REJECT, r), STATUS.PENDING_DISPATCH);
  assert.ok(checkAction(ACTIONS.APPROVE, r, users.omar, TODAY).ok);
  const waiting = inbound({ status: STATUS.PENDING_CONFIRM, receivingFacilityId: JED });
  assert.ok(checkAction(ACTIONS.SEND_CONFIRMATION, waiting, users.sara, TODAY).ok);
  assert.equal(checkAction(ACTIONS.SEND_CONFIRMATION, waiting, users.omar, TODAY).code, 'FORBIDDEN');
  assert.equal(checkAction(ACTIONS.DOWNLOAD_LETTER, waiting, users.noura, TODAY).code, 'INVALID_STATE');
  assert.equal(nextStatus(ACTIONS.ACCEPT_PROPOSED_DATES, inbound({ status: STATUS.ALT_PROPOSED, receivingFacilityId: JED })), STATUS.PENDING_CONFIRM);
});

test('visibility: Internal sees inbound; clinic only after dispatch; other providers do not', () => {
  const queued = inbound({ status: STATUS.PENDING_DISPATCH });
  const sent = inbound({ status: STATUS.PENDING_CLINIC, receivingFacilityId: JED });
  assert.ok(canView(queued, users.sara));
  assert.ok(canView(queued, users.huda));
  assert.ok(canView(queued, users.noura));
  assert.equal(canView(queued, users.omar), false);
  assert.equal(canView(queued, users.other), false);
  assert.equal(canView(queued, users.faisal), false);
  assert.ok(canView(sent, users.omar));
  assert.equal(canView(inbound({ status: STATUS.PENDING_DISPATCH, requestingFacilityPortalAccess: false }), users.noura), false);
  const sql = visibilitySql(users.noura, 'r', 1);
  assert.match(sql.sql, /destination_type = 'Incoming'/);
  const clinic = visibilitySql(users.omar, 'x', 1);
  assert.match(clinic.sql, /PendingInternalDispatch/);
});

test('inbound documents: medical report and ID copy; city required; preferred clinic optional', () => {
  assert.deepEqual(Object.keys(validateAttachmentsStep({ destinationType: DEST.INCOMING }, [])).sort(), ['IDCopy', 'MedicalReport']);
  assert.deepEqual(validateAttachmentsStep({ destinationType: DEST.INCOMING }, ['MedicalReport', 'IDCopy']), {});
  const plan = [{ date: '2026-10-20', shift: 'Morning' }];
  const d = { destinationType: DEST.INCOMING, destinationCity: 'Jeddah', travelStart: '2026-10-20', travelEnd: '2026-10-27', sessionPlan: plan };
  assert.deepEqual(validateDestinationStep(d, TODAY), {});
  assert.equal(validateForSubmit({
    ...d, patient: { name: 'Amina Yusuf', mrn: '12345', identifierType: 'Passport', identifier: 'P4829174' }, patientMobile: '0501234567',
  }, ['MedicalReport', 'IDCopy'], TODAY), null);
});

test('waiting text names Internal until the confirmation is sent', () => {
  assert.match(waitingOn(inbound({ status: STATUS.PENDING_DISPATCH })), /Internal/);
  assert.match(waitingOn(inbound({ status: STATUS.PENDING_CONFIRM })), /Internal/);
});

test('the receiving clinic marks a confirmed Incoming request completed', () => {
  const done = inbound({ status: STATUS.CONFIRMED, receivingFacilityId: JED, travelEnd: '2026-11-20' });
  assert.ok(checkAction(ACTIONS.COMPLETE, done, users.omar, TODAY).ok);
  assert.equal(checkAction(ACTIONS.COMPLETE, done, users.sara, TODAY).code, 'FORBIDDEN');
  assert.equal(checkAction(ACTIONS.COMPLETE, done, users.huda, TODAY).code, 'FORBIDDEN');
  assert.equal(checkAction(ACTIONS.COMPLETE, done, users.noura, TODAY).code, 'FORBIDDEN');
  assert.equal(checkAction(ACTIONS.COMPLETE, done, users.faisal, TODAY).code, 'FORBIDDEN');
  assert.equal(waitingOn(done), 'Sessions confirmed. The receiving clinic marks the request completed.');
});
