import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROLES, STATUS, DEST, ACTIONS } from '../../src/domain/constants.js';
import { checkAction, allowedActions, nextStatus, pendingInfo, pendingActions } from '../../src/domain/workflow.js';
import { canView, visibilitySql } from '../../src/domain/access.js';

const RUH = 'c1000000-0000-4000-8000-000000000001';
const JED = 'c1000000-0000-4000-8000-000000000002';
const DMM = 'c1000000-0000-4000-8000-000000000003';
const users = {
  laila: { id: 'u1', roles: [ROLES.CLINIC_STAFF], clinicIds: [RUH] },
  omar: { id: 'u2', roles: [ROLES.CLINIC_STAFF], clinicIds: [JED] },
  noor: { id: 'u5', roles: [ROLES.CLINIC_STAFF], clinicIds: [DMM] },
  sara: { id: 'u3', roles: [ROLES.COORD_INTERNAL], clinicIds: [], coordinationSupervisor: true, internalCoordinatorClinicIds: [] },
  faisal: { id: 'u4', roles: [ROLES.COORD_INTERNATIONAL], clinicIds: [], coordinationSupervisor: true, coordinatorClinicIds: [] },
  nadia: { id: 'u7', roles: [ROLES.COORD_INTERNATIONAL], clinicIds: [], coordinationSupervisor: false, coordinatorClinicIds: [RUH] },
  yusuf: { id: 'u8', roles: [ROLES.COORD_INTERNATIONAL], clinicIds: [], coordinationSupervisor: false, coordinatorClinicIds: [JED] },
  huda: { id: 'u9', roles: [ROLES.COORD_INTERNAL], clinicIds: [], coordinationSupervisor: false, internalCoordinatorClinicIds: [RUH] },
  majid: { id: 'u10', roles: [ROLES.COORD_INTERNAL], clinicIds: [], coordinationSupervisor: false, internalCoordinatorClinicIds: [JED] },
  mohamad: { id: 'u11', roles: [ROLES.COORD_EXTERNAL_KSA], clinicIds: [], coordinationSupervisor: true, externalKsaCoordinatorClinicIds: [] },
  layla: { id: 'u12', roles: [ROLES.COORD_EXTERNAL_KSA], clinicIds: [], coordinationSupervisor: false, externalKsaCoordinatorClinicIds: [RUH] },
  ziad: { id: 'u6', roles: [ROLES.IT_ADMIN], clinicIds: [] },
};
const TODAY = '2026-10-12';
const req = (o = {}) => ({
  id: 'r1', status: STATUS.DRAFT, destinationType: DEST.INTERNAL, createdBy: 'u1',
  requestingFacilityId: RUH, receivingFacilityId: JED, travelStart: '2026-11-01', travelEnd: '2026-11-10',
  hasActiveInternalCoordinator: true, ...o,
});

test('submit routes by destination type', () => {
  assert.equal(nextStatus(ACTIONS.SUBMIT, req()), STATUS.PENDING_CLINIC);
  assert.equal(nextStatus(ACTIONS.SUBMIT, req({ destinationType: DEST.EXTERNAL_KSA })), STATUS.PENDING_PROVIDER_EMAIL);
  assert.equal(nextStatus(ACTIONS.SUBMIT, req({ destinationType: DEST.INTERNATIONAL })), STATUS.PENDING_PROVIDER_EMAIL);
});

test('only the draft creator can edit, submit or discard a draft', () => {
  const r = req();
  for (const a of [ACTIONS.EDIT_DRAFT, ACTIONS.SUBMIT, ACTIONS.DISCARD_DRAFT]) {
    assert.ok(checkAction(a, r, users.laila, TODAY).ok, a);
    assert.equal(checkAction(a, r, users.omar, TODAY).code, 'FORBIDDEN', a);
    assert.equal(checkAction(a, r, users.sara, TODAY).code, 'FORBIDDEN', a);
  }
});

test('drafts are visible only to their creator', () => {
  assert.ok(canView(req(), users.laila));
  for (const u of ['omar', 'sara', 'faisal', 'ziad']) assert.equal(canView(req(), users[u]), false, u);
});

test('only staff at the receiving clinic can approve/reject an internal request', () => {
  const r = req({ status: STATUS.PENDING_CLINIC });
  assert.ok(checkAction(ACTIONS.APPROVE, r, users.omar, TODAY).ok);
  assert.ok(checkAction(ACTIONS.REJECT, r, users.omar, TODAY).ok);
  for (const u of ['laila', 'noor', 'sara', 'faisal', 'mohamad', 'ziad']) {
    assert.equal(checkAction(ACTIONS.APPROVE, r, users[u], TODAY).code, 'FORBIDDEN', u);
  }
});

test('actions are rejected in the wrong status (no skipping steps)', () => {
  const r = req({ status: STATUS.DRAFT });
  assert.equal(checkAction(ACTIONS.APPROVE, r, users.omar, TODAY).code, 'INVALID_STATE');
  const ext = req({ status: STATUS.PENDING_PROVIDER_EMAIL, destinationType: DEST.EXTERNAL_KSA });
  assert.equal(checkAction(ACTIONS.RECORD_PROVIDER_APPROVED, ext, users.mohamad, TODAY).code, 'INVALID_STATE');
  assert.ok(checkAction(ACTIONS.SEND_TO_PROVIDER, ext, users.mohamad, TODAY).ok);
});

test('external requests are handled only by the matching coordination team', () => {
  const r = req({ status: STATUS.SENT_TO_PROVIDER, destinationType: DEST.INTERNATIONAL });
  assert.ok(checkAction(ACTIONS.RECORD_PROVIDER_DECLINED, r, users.faisal, TODAY).ok);
  assert.equal(checkAction(ACTIONS.RECORD_PROVIDER_DECLINED, r, users.sara, TODAY).code, 'FORBIDDEN');
  assert.equal(checkAction(ACTIONS.RECORD_PROVIDER_DECLINED, r, users.mohamad, TODAY).code, 'FORBIDDEN');
  assert.equal(checkAction(ACTIONS.RECORD_PROVIDER_DECLINED, r, users.laila, TODAY).code, 'FORBIDDEN');
  assert.equal(nextStatus(ACTIONS.RECORD_PROVIDER_DECLINED, r), STATUS.REJECTED);
  const ksa = req({ status: STATUS.SENT_TO_PROVIDER, destinationType: DEST.EXTERNAL_KSA });
  assert.ok(checkAction(ACTIONS.RECORD_PROVIDER_DECLINED, ksa, users.mohamad, TODAY).ok);
  assert.equal(checkAction(ACTIONS.RECORD_PROVIDER_DECLINED, ksa, users.faisal, TODAY).code, 'FORBIDDEN');
});

test('withdraw: requesting clinic only, any active status, never after confirmation', () => {
  for (const s of [STATUS.PENDING_CLINIC]) assert.ok(checkAction(ACTIONS.WITHDRAW, req({ status: s }), users.laila, TODAY).ok);
  assert.equal(checkAction(ACTIONS.WITHDRAW, req({ status: STATUS.PENDING_CLINIC }), users.omar, TODAY).code, 'FORBIDDEN');
  assert.equal(checkAction(ACTIONS.WITHDRAW, req({ status: STATUS.CONFIRMED }), users.laila, TODAY).code, 'INVALID_STATE');
  const ext = req({ status: STATUS.SENT_TO_PROVIDER, destinationType: DEST.EXTERNAL_KSA });
  assert.ok(checkAction(ACTIONS.WITHDRAW, ext, users.laila, TODAY).ok);
});

test('mark completed: matching coordination team, only after travel ends', () => {
  const before = req({ status: STATUS.CONFIRMED, travelEnd: '2026-10-20' });
  const after = req({ status: STATUS.CONFIRMED, travelEnd: '2026-10-05' });
  assert.equal(checkAction(ACTIONS.COMPLETE, before, users.sara, TODAY).code, 'NOT_YET');
  assert.ok(checkAction(ACTIONS.COMPLETE, after, users.sara, TODAY).ok);
  assert.equal(checkAction(ACTIONS.COMPLETE, after, users.faisal, TODAY).code, 'FORBIDDEN');
  assert.equal(checkAction(ACTIONS.COMPLETE, after, users.laila, TODAY).code, 'FORBIDDEN');
  assert.deepEqual(pendingActions(before, users.sara, TODAY).map((x) => x.action), [ACTIONS.COMPLETE]);
});

test('terminal statuses allow only comments and (for confirmed outcomes) the letter', () => {
  assert.deepEqual(allowedActions(req({ status: STATUS.REJECTED }), users.laila, TODAY), [ACTIONS.COMMENT]);
  assert.deepEqual(allowedActions(req({ status: STATUS.COMPLETED }), users.laila, TODAY).sort(), [ACTIONS.COMMENT, ACTIONS.DOWNLOAD_LETTER].sort());
});

test('dashboard visibility per role (spec §5 IT note)', () => {
  const internal = req({ status: STATUS.PENDING_CLINIC });
  const external = req({ status: STATUS.PENDING_PROVIDER_EMAIL, destinationType: DEST.EXTERNAL_KSA, receivingFacilityId: 'e1' });
  assert.ok(canView(internal, users.laila));    // sender
  assert.ok(canView(internal, users.omar));     // receiving clinic
  assert.equal(canView(internal, users.noor), false);
  assert.ok(canView(internal, users.sara));
  assert.equal(canView(internal, users.faisal), false);
  assert.ok(canView(external, users.mohamad));
  assert.equal(canView(external, users.faisal), false);
  assert.equal(canView(external, users.sara), false);
  assert.equal(canView(external, users.omar), false); // receiving facility id only counts for Internal
  assert.equal(canView(internal, users.ziad), false);
});

test('visibilitySql builds parameterised SQL with the right placeholders', () => {
  const v = visibilitySql(users.laila, 'x', 3);
  assert.deepEqual(v.values, ['u1', [RUH]]);
  assert.match(v.sql, /\$3::uuid/);
  assert.match(v.sql, /ANY\(\$4::uuid\[\]\)/);
  const it = visibilitySql(users.ziad, 'x', 1);
  assert.match(it.sql, /OR FALSE\)$/);
});

test('International visibility follows the home clinic, or the supervisor flag', () => {
  const owned = req({ status: STATUS.PENDING_PROVIDER_EMAIL, destinationType: DEST.INTERNATIONAL, requestingFacilityId: RUH, receivingFacilityId: 'e1' });
  const other = req({ status: STATUS.PENDING_PROVIDER_EMAIL, destinationType: DEST.INTERNATIONAL, requestingFacilityId: JED, receivingFacilityId: 'e2' });
  const ksa = req({ status: STATUS.PENDING_PROVIDER_EMAIL, destinationType: DEST.EXTERNAL_KSA, requestingFacilityId: RUH, receivingFacilityId: 'e1' });
  const internal = req({ status: STATUS.PENDING_CLINIC });
  assert.ok(canView(owned, users.nadia));
  assert.equal(canView(other, users.nadia), false);
  assert.equal(canView(owned, users.yusuf), false);
  assert.ok(canView(other, users.yusuf));
  assert.ok(canView(owned, users.faisal));
  assert.ok(canView(other, users.faisal));
  assert.equal(canView(ksa, users.nadia), false);
  assert.equal(canView(ksa, users.faisal), false);
  assert.ok(canView(ksa, users.layla));
  assert.ok(canView(ksa, users.mohamad));
  assert.equal(canView(internal, users.nadia), false);
  assert.equal(canView(internal, users.faisal), false);
  assert.ok(canView(internal, users.sara));

  const sql = visibilitySql(users.nadia, 'x', 1);
  assert.deepEqual(sql.values, ['u7', false]);
  assert.match(sql.sql, /clinic_coordinator/);
  assert.match(sql.sql, /destination_type = 'International'/);
  assert.match(sql.sql, /coordinator_id = \$1::uuid/);
  assert.match(sql.sql, /\$2::boolean/);
  assert.match(sql.sql, /requesting_facility_id IN/);
  const sup = visibilitySql(users.faisal, 'x', 1);
  assert.deepEqual(sup.values, ['u4', true]);
  const ksaSql = visibilitySql(users.layla, 'x', 1);
  assert.match(ksaSql.sql, /clinic_external_ksa_coordinator/);
  assert.match(ksaSql.sql, /destination_type = 'ExternalKSA'/);
  const ci = visibilitySql(users.sara, 'x', 1);
  assert.deepEqual(ci.values, ['u3', true]);
  assert.match(ci.sql, /destination_type = 'Internal'/);
  assert.match(ci.sql, /clinic_internal_coordinator/);
});

test('Internal visibility follows the home clinic, or a supervisor when a coordinator is assigned', () => {
  const owned = req({ status: STATUS.PENDING_CLINIC, requestingFacilityId: RUH });
  const other = req({ status: STATUS.CONFIRMED, requestingFacilityId: JED });
  const unassigned = req({ status: STATUS.PENDING_CLINIC, requestingFacilityId: DMM, hasActiveInternalCoordinator: false });
  assert.ok(canView(owned, users.huda));
  assert.equal(canView(other, users.huda), false);
  assert.equal(canView(owned, users.majid), false);
  assert.ok(canView(other, users.majid));
  assert.ok(canView(owned, users.sara));
  assert.ok(canView(other, users.sara));
  assert.equal(canView(unassigned, users.sara), false);
  assert.equal(canView(owned, users.nadia), false);

  const sql = visibilitySql(users.huda, 'x', 1);
  assert.deepEqual(sql.values, ['u9', false]);
  assert.match(sql.sql, /clinic_internal_coordinator/);
  assert.match(sql.sql, /coordinator_id = \$1::uuid/);
  const sup = visibilitySql(users.sara, 'x', 1);
  assert.match(sup.sql, /account_status = 'Active'/);
});

test('only the owning Internal coordinator or a supervisor can complete an internal request when a coordinator is assigned', () => {
  const done = req({ status: STATUS.CONFIRMED, requestingFacilityId: RUH, travelEnd: '2026-10-05' });
  assert.ok(checkAction(ACTIONS.COMPLETE, done, users.huda, TODAY).ok);
  assert.equal(checkAction(ACTIONS.COMPLETE, done, users.majid, TODAY).code, 'FORBIDDEN');
  assert.ok(checkAction(ACTIONS.COMPLETE, done, users.sara, TODAY).ok);
  assert.equal(checkAction(ACTIONS.COMPLETE, done, users.omar, TODAY).code, 'FORBIDDEN');
});

test('the receiving clinic completes an Internal request when the home clinic has no Internal coordinator', () => {
  const done = req({ status: STATUS.CONFIRMED, requestingFacilityId: DMM, receivingFacilityId: JED, travelEnd: '2026-10-05', hasActiveInternalCoordinator: false });
  assert.ok(checkAction(ACTIONS.COMPLETE, done, users.omar, TODAY).ok);
  assert.equal(checkAction(ACTIONS.COMPLETE, done, users.sara, TODAY).code, 'FORBIDDEN');
  assert.equal(checkAction(ACTIONS.COMPLETE, done, users.huda, TODAY).code, 'FORBIDDEN');
});

test('only the owning External KSA or International coordinator, or that team’s supervisor, can act on an external request', () => {
  const ext = req({ status: STATUS.PENDING_PROVIDER_EMAIL, destinationType: DEST.EXTERNAL_KSA, requestingFacilityId: RUH });
  assert.ok(checkAction(ACTIONS.SEND_TO_PROVIDER, ext, users.layla, TODAY).ok);
  assert.equal(checkAction(ACTIONS.SEND_TO_PROVIDER, ext, users.nadia, TODAY).code, 'FORBIDDEN');
  assert.equal(checkAction(ACTIONS.SEND_TO_PROVIDER, ext, users.faisal, TODAY).code, 'FORBIDDEN');
  assert.ok(checkAction(ACTIONS.SEND_TO_PROVIDER, ext, users.mohamad, TODAY).ok);
  const done = req({ status: STATUS.CONFIRMED, destinationType: DEST.EXTERNAL_KSA, requestingFacilityId: RUH, travelEnd: '2026-10-05' });
  assert.ok(checkAction(ACTIONS.COMPLETE, done, users.layla, TODAY).ok);
  assert.equal(checkAction(ACTIONS.COMPLETE, done, users.faisal, TODAY).code, 'FORBIDDEN');
  assert.ok(checkAction(ACTIONS.COMPLETE, done, users.mohamad, TODAY).ok);
  const intl = req({ status: STATUS.PENDING_PROVIDER_EMAIL, destinationType: DEST.INTERNATIONAL, requestingFacilityId: RUH });
  assert.ok(checkAction(ACTIONS.SEND_TO_PROVIDER, intl, users.nadia, TODAY).ok);
  assert.equal(checkAction(ACTIONS.SEND_TO_PROVIDER, intl, users.layla, TODAY).code, 'FORBIDDEN');
  const unassigned = req({ status: STATUS.PENDING_PROVIDER_EMAIL, destinationType: DEST.INTERNATIONAL, requestingFacilityId: DMM });
  assert.equal(checkAction(ACTIONS.SEND_TO_PROVIDER, unassigned, users.nadia, TODAY).code, 'FORBIDDEN');
  assert.ok(checkAction(ACTIONS.SEND_TO_PROVIDER, unassigned, users.faisal, TODAY).ok);
});

test('pendingInfo: days on current step and overdue against SLA', () => {
  const sla = { PendingClinicResponse: { targetDays: 2 }, Completion: { targetDays: 3 } };
  const now = new Date('2026-10-12T09:00:00Z');
  const r = req({ status: STATUS.PENDING_CLINIC, statusChangedAt: '2026-10-09T08:00:00Z' });
  assert.deepEqual(pendingInfo(r, sla, TODAY, now), { days: 3, target: 2, overdue: true, kind: 'step' });
  const c = req({ status: STATUS.CONFIRMED, travelEnd: '2026-10-10' });
  assert.deepEqual(pendingInfo(c, sla, TODAY, now), { days: 2, target: 3, overdue: false, kind: 'completion' });
  assert.equal(pendingInfo(req({ status: STATUS.REJECTED }), sla, TODAY, now), null);
});
