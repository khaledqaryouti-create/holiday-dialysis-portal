import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROLES, STATUS, DEST, ACTIONS } from '../../src/domain/constants.js';
import { checkAction, allowedActions, nextStatus, pendingInfo, pendingActions, waitingOn } from '../../src/domain/workflow.js';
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
  noura: { id: 'u13', roles: [ROLES.PROVIDER_STAFF], clinicIds: [], providerFacilityIds: ['f-dv-jed'] },
  otherProvider: { id: 'u14', roles: [ROLES.PROVIDER_STAFF], clinicIds: [], providerFacilityIds: ['f-dv-ruh'] },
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

test('mark completed: matching coordination team, at any time after confirmation', () => {
  const before = req({ status: STATUS.CONFIRMED, travelEnd: '2026-10-20' });
  const after = req({ status: STATUS.CONFIRMED, travelEnd: '2026-10-05' });
  assert.ok(checkAction(ACTIONS.COMPLETE, before, users.sara, TODAY).ok);
  assert.ok(checkAction(ACTIONS.COMPLETE, after, users.sara, TODAY).ok);
  assert.equal(checkAction(ACTIONS.COMPLETE, after, users.faisal, TODAY).code, 'FORBIDDEN');
  assert.equal(checkAction(ACTIONS.COMPLETE, after, users.laila, TODAY).code, 'FORBIDDEN');
  assert.deepEqual(pendingActions(before, users.sara, TODAY), []);
  assert.equal(waitingOn(after), 'Sessions confirmed. The coordination team marks the request completed.');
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

test('an External KSA owner sees and can email their clinic’s External KSA request', () => {
  const ksa = req({ status: STATUS.PENDING_PROVIDER_EMAIL, destinationType: DEST.EXTERNAL_KSA, requestingFacilityId: RUH, receivingFacilityId: 'e1' });
  assert.ok(canView(ksa, users.layla));
  assert.ok(checkAction(ACTIONS.SEND_TO_PROVIDER, ksa, users.layla, TODAY).ok);
  assert.equal(canView(ksa, users.yusuf), false);
  const otherClinic = req({ status: STATUS.PENDING_PROVIDER_EMAIL, destinationType: DEST.EXTERNAL_KSA, requestingFacilityId: JED, receivingFacilityId: 'e2' });
  assert.equal(canView(otherClinic, users.layla), false);
  assert.equal(checkAction(ACTIONS.SEND_TO_PROVIDER, otherClinic, users.layla, TODAY).code, 'FORBIDDEN');
});

test('an International owner does not see or email an External KSA request, and the reverse holds for International', () => {
  const ksa = req({ status: STATUS.PENDING_PROVIDER_EMAIL, destinationType: DEST.EXTERNAL_KSA, requestingFacilityId: RUH, receivingFacilityId: 'e1' });
  const intl = req({ status: STATUS.PENDING_PROVIDER_EMAIL, destinationType: DEST.INTERNATIONAL, requestingFacilityId: RUH, receivingFacilityId: 'e1' });
  assert.equal(canView(ksa, users.nadia), false);
  assert.equal(checkAction(ACTIONS.SEND_TO_PROVIDER, ksa, users.nadia, TODAY).code, 'FORBIDDEN');
  assert.ok(canView(intl, users.nadia));
  assert.ok(checkAction(ACTIONS.SEND_TO_PROVIDER, intl, users.nadia, TODAY).ok);
  assert.equal(canView(intl, users.layla), false);
  assert.equal(checkAction(ACTIONS.SEND_TO_PROVIDER, intl, users.layla, TODAY).code, 'FORBIDDEN');
  assert.ok(canView(ksa, users.layla));
  assert.ok(checkAction(ACTIONS.SEND_TO_PROVIDER, ksa, users.layla, TODAY).ok);
});

test('a supervisor of one external team does not cover the other team', () => {
  const ksa = req({ status: STATUS.PENDING_PROVIDER_EMAIL, destinationType: DEST.EXTERNAL_KSA, requestingFacilityId: RUH, receivingFacilityId: 'e1' });
  const ksaUnassigned = req({ status: STATUS.PENDING_PROVIDER_EMAIL, destinationType: DEST.EXTERNAL_KSA, requestingFacilityId: DMM, receivingFacilityId: 'e3' });
  const intl = req({ status: STATUS.PENDING_PROVIDER_EMAIL, destinationType: DEST.INTERNATIONAL, requestingFacilityId: RUH, receivingFacilityId: 'e1' });
  const intlUnassigned = req({ status: STATUS.PENDING_PROVIDER_EMAIL, destinationType: DEST.INTERNATIONAL, requestingFacilityId: DMM, receivingFacilityId: 'e3' });
  assert.ok(canView(ksa, users.mohamad));
  assert.ok(canView(ksaUnassigned, users.mohamad));
  assert.ok(checkAction(ACTIONS.SEND_TO_PROVIDER, ksaUnassigned, users.mohamad, TODAY).ok);
  assert.equal(canView(intl, users.mohamad), false);
  assert.equal(canView(intlUnassigned, users.mohamad), false);
  assert.equal(checkAction(ACTIONS.SEND_TO_PROVIDER, intl, users.mohamad, TODAY).code, 'FORBIDDEN');
  assert.equal(checkAction(ACTIONS.SEND_TO_PROVIDER, intlUnassigned, users.mohamad, TODAY).code, 'FORBIDDEN');
  assert.ok(canView(intl, users.faisal));
  assert.ok(canView(intlUnassigned, users.faisal));
  assert.ok(checkAction(ACTIONS.SEND_TO_PROVIDER, intlUnassigned, users.faisal, TODAY).ok);
  assert.equal(canView(ksa, users.faisal), false);
  assert.equal(canView(ksaUnassigned, users.faisal), false);
  assert.equal(checkAction(ACTIONS.SEND_TO_PROVIDER, ksa, users.faisal, TODAY).code, 'FORBIDDEN');
  assert.equal(checkAction(ACTIONS.SEND_TO_PROVIDER, ksaUnassigned, users.faisal, TODAY).code, 'FORBIDDEN');
});

test('the receiving clinic still approves an Internal request whether or not an Internal coordinator is assigned', () => {
  const assigned = req({ status: STATUS.PENDING_CLINIC, requestingFacilityId: RUH, receivingFacilityId: JED, hasActiveInternalCoordinator: true });
  const unassigned = req({ status: STATUS.PENDING_CLINIC, requestingFacilityId: DMM, receivingFacilityId: JED, createdBy: 'u5', hasActiveInternalCoordinator: false });
  for (const r of [assigned, unassigned]) {
    assert.ok(checkAction(ACTIONS.APPROVE, r, users.omar, TODAY).ok);
    assert.ok(checkAction(ACTIONS.REJECT, r, users.omar, TODAY).ok);
    for (const u of ['huda', 'sara', 'laila', 'noor', 'layla', 'nadia', 'mohamad', 'faisal']) {
      assert.equal(checkAction(ACTIONS.APPROVE, r, users[u], TODAY).code, 'FORBIDDEN', u);
    }
  }
});

test('with an Internal coordinator assigned, that coordinator can complete and an Internal supervisor can see the request', () => {
  const pending = req({ status: STATUS.PENDING_CLINIC, requestingFacilityId: RUH, hasActiveInternalCoordinator: true });
  const done = req({ status: STATUS.CONFIRMED, requestingFacilityId: RUH, travelEnd: '2026-10-05', hasActiveInternalCoordinator: true });
  assert.ok(canView(pending, users.huda));
  assert.ok(canView(pending, users.sara));
  assert.ok(canView(done, users.sara));
  assert.ok(checkAction(ACTIONS.COMPLETE, done, users.huda, TODAY).ok);
  assert.equal(checkAction(ACTIONS.COMPLETE, done, users.omar, TODAY).code, 'FORBIDDEN');
});

test('with no Internal coordinator assigned, the coordinator and supervisor cannot see the request, and the receiving clinic can complete it while it is confirmed', () => {
  const pending = req({ status: STATUS.PENDING_CLINIC, requestingFacilityId: DMM, receivingFacilityId: JED, createdBy: 'u5', hasActiveInternalCoordinator: false });
  const before = req({ status: STATUS.CONFIRMED, requestingFacilityId: DMM, receivingFacilityId: JED, createdBy: 'u5', travelEnd: '2026-10-20', hasActiveInternalCoordinator: false });
  const after = req({ status: STATUS.CONFIRMED, requestingFacilityId: DMM, receivingFacilityId: JED, createdBy: 'u5', travelEnd: '2026-10-05', hasActiveInternalCoordinator: false });
  for (const u of ['huda', 'majid', 'sara']) {
    assert.equal(canView(pending, users[u]), false, u);
    assert.equal(canView(after, users[u]), false, u);
  }
  assert.ok(canView(pending, users.noor));
  assert.ok(canView(pending, users.omar));
  assert.ok(checkAction(ACTIONS.COMPLETE, before, users.omar, TODAY).ok);
  assert.ok(checkAction(ACTIONS.COMPLETE, after, users.omar, TODAY).ok);
  assert.equal(checkAction(ACTIONS.COMPLETE, after, users.sara, TODAY).code, 'FORBIDDEN');
  assert.equal(checkAction(ACTIONS.COMPLETE, after, users.huda, TODAY).code, 'FORBIDDEN');
  assert.equal(checkAction(ACTIONS.COMPLETE, after, users.majid, TODAY).code, 'FORBIDDEN');
});

const portalReq = (o = {}) => req({
  status: STATUS.SENT_TO_PROVIDER, destinationType: DEST.EXTERNAL_KSA, receivingFacilityId: null,
  selectedFacilityId: 'f-dv-jed', selectedFacilityPortalAccess: true, selectedFacilityActive: true, ...o,
});

test('provider staff see only requests sent to their portal-enabled facility', () => {
  const sent = portalReq();
  assert.ok(canView(sent, users.noura));
  assert.equal(canView(sent, users.otherProvider), false);
  assert.equal(canView(portalReq({ status: STATUS.PENDING_PROVIDER_EMAIL }), users.noura), false);
  assert.equal(canView(portalReq({ selectedFacilityPortalAccess: false }), users.noura), false);
  assert.equal(canView(portalReq({ selectedFacilityActive: false }), users.noura), false);
  assert.equal(canView(req({ status: STATUS.PENDING_CLINIC }), users.noura), false);
  const sql = visibilitySql(users.noura, 'r', 1);
  assert.match(sql.sql, /allow_portal_access/);
  assert.match(sql.sql, /selected_facility_id/);
  assert.deepEqual(sql.values[1], ['f-dv-jed']);
});

test('provider staff can reply, comment, attach a document, complete a confirmed request and download the letter, and cannot send', () => {
  const sent = portalReq();
  const confirmed = portalReq({ status: STATUS.CONFIRMED, travelEnd: '2026-10-01' });
  assert.ok(checkAction(ACTIONS.RECORD_PROVIDER_APPROVED, sent, users.noura, TODAY).ok);
  assert.ok(checkAction(ACTIONS.RECORD_PROVIDER_DECLINED, sent, users.noura, TODAY).ok);
  assert.ok(checkAction(ACTIONS.RECORD_PROVIDER_ALTERNATIVE, sent, users.noura, TODAY).ok);
  assert.ok(checkAction(ACTIONS.COMMENT, sent, users.noura, TODAY).ok);
  assert.ok(checkAction(ACTIONS.ATTACH_DOCUMENT, sent, users.noura, TODAY).ok);
  assert.ok(checkAction(ACTIONS.ATTACH_DOCUMENT, confirmed, users.noura, TODAY).ok);
  assert.ok(checkAction(ACTIONS.ATTACH_DOCUMENT, portalReq({ status: STATUS.COMPLETED }), users.noura, TODAY).ok);
  assert.equal(checkAction(ACTIONS.ATTACH_DOCUMENT, sent, users.otherProvider, TODAY).code, 'FORBIDDEN');
  assert.equal(checkAction(ACTIONS.ATTACH_DOCUMENT, sent, users.mohamad, TODAY).code, 'FORBIDDEN');
  assert.equal(checkAction(ACTIONS.ATTACH_DOCUMENT, portalReq({ status: STATUS.PENDING_PROVIDER_EMAIL }), users.noura, TODAY).code, 'INVALID_STATE');
  assert.equal(checkAction(ACTIONS.SEND_TO_PROVIDER, portalReq({ status: STATUS.PENDING_PROVIDER_EMAIL }), users.noura, TODAY).code, 'FORBIDDEN');
  assert.ok(checkAction(ACTIONS.COMPLETE, confirmed, users.noura, TODAY).ok);
  assert.ok(checkAction(ACTIONS.COMPLETE, confirmed, users.mohamad, TODAY).ok);
  assert.equal(checkAction(ACTIONS.COMPLETE, confirmed, users.otherProvider, TODAY).code, 'FORBIDDEN');
  assert.equal(checkAction(ACTIONS.COMPLETE, confirmed, users.laila, TODAY).code, 'FORBIDDEN');
  assert.equal(checkAction(ACTIONS.COMPLETE, portalReq({ status: STATUS.CONFIRMED, selectedFacilityPortalAccess: false }), users.noura, TODAY).code, 'FORBIDDEN');
  assert.equal(checkAction(ACTIONS.COMPLETE, portalReq({ status: STATUS.SENT_TO_PROVIDER }), users.noura, TODAY).code, 'INVALID_STATE');
  assert.equal(checkAction(ACTIONS.COMPLETE, req({ status: STATUS.CONFIRMED, hasActiveInternalCoordinator: false }), users.noura, TODAY).code, 'FORBIDDEN');
  assert.equal(waitingOn(confirmed), 'Sessions confirmed. The coordination team or the provider can mark the request completed.');
  assert.equal(waitingOn(portalReq({ status: STATUS.CONFIRMED, selectedFacilityPortalAccess: false })), 'Sessions confirmed. The coordination team marks the request completed.');
  assert.ok(checkAction(ACTIONS.DOWNLOAD_LETTER, confirmed, users.noura, TODAY).ok);
  assert.ok(checkAction(ACTIONS.RECORD_PROVIDER_APPROVED, sent, users.mohamad, TODAY).ok);
  assert.equal(checkAction(ACTIONS.RECORD_PROVIDER_APPROVED, sent, users.otherProvider, TODAY).code, 'FORBIDDEN');
});

test('pendingInfo: days on current step and overdue against SLA', () => {
  const sla = { PendingClinicResponse: { targetDays: 2 }, Completion: { targetDays: 3 } };
  const now = new Date('2026-10-12T09:00:00Z');
  const r = req({ status: STATUS.PENDING_CLINIC, statusChangedAt: '2026-10-09T08:00:00Z' });
  assert.deepEqual(pendingInfo(r, sla, TODAY, now), { days: 3, target: 2, overdue: true, kind: 'step' });
  const c = req({ status: STATUS.CONFIRMED, travelEnd: '2026-10-20', statusChangedAt: '2026-10-10T08:00:00Z' });
  assert.deepEqual(pendingInfo(c, sla, TODAY, now), { days: 2, target: 3, overdue: false, kind: 'completion' });
  assert.equal(pendingInfo(req({ status: STATUS.REJECTED }), sla, TODAY, now), null);
});
