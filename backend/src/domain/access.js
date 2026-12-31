// Row-level visibility (spec §5 IT note, §11, §14.6). Single source of truth:
// canView() for one request in memory, visibilitySql() for list queries. Keep the two in step; tests cover both.
import { ROLES, STATUS, DEST } from './constants.js';

export const hasRole = (user, role) => Array.isArray(user?.roles) && user.roles.includes(role);
export const inClinic = (user, facilityId) => !!facilityId && Array.isArray(user?.clinicIds) && user.clinicIds.includes(facilityId);

function ownsClinicRequest(user, r, role, clinicIds) {
  if (!user || !r) return false;
  if (!hasRole(user, role)) return false;
  if (user.coordinationSupervisor) return true;
  return Array.isArray(clinicIds) && clinicIds.includes(r.requestingFacilityId);
}

/** True when the home clinic currently has an active Internal coordinator. */
export const hasActiveInternalCoordinator = (r) => r?.hasActiveInternalCoordinator === true;

/**
 * Internal ownership of a request submitted by the home clinic.
 * The assigned Internal coordinator sees it. A supervisor of that role sees it only when
 * the home clinic has an active Internal coordinator. Otherwise only the two clinics see it.
 */
export function ownsInternalRequest(user, r) {
  if (!r || r.destinationType !== DEST.INTERNAL) return false;
  if (!hasRole(user, ROLES.COORD_INTERNAL)) return false;
  if (Array.isArray(user?.internalCoordinatorClinicIds) && user.internalCoordinatorClinicIds.includes(r.requestingFacilityId)) {
    return true;
  }
  return !!user.coordinationSupervisor && hasActiveInternalCoordinator(r);
}

/**
 * External KSA ownership of a request, by the home clinic.
 * A supervisor of that role covers every External KSA request, including clinics with no active owner.
 */
export function ownsExternalKsaRequest(user, r) {
  if (r?.destinationType !== DEST.EXTERNAL_KSA) return false;
  return ownsClinicRequest(user, r, ROLES.COORD_EXTERNAL_KSA, user?.externalKsaCoordinatorClinicIds);
}

/**
 * International ownership of a request, by the home clinic.
 * A supervisor of that role covers every International request, including clinics with no active owner.
 */
export function ownsInternationalRequest(user, r) {
  if (r?.destinationType !== DEST.INTERNATIONAL) return false;
  return ownsClinicRequest(user, r, ROLES.COORD_INTERNATIONAL, user?.coordinatorClinicIds);
}

const canSignInWithoutClinicScope = (user) =>
  hasRole(user, ROLES.COORD_INTERNAL) || hasRole(user, ROLES.COORD_EXTERNAL_KSA)
  || hasRole(user, ROLES.COORD_INTERNATIONAL) || hasRole(user, ROLES.IT_ADMIN)
  || hasRole(user, ROLES.PROVIDER_STAFF);

export const isProviderStaff = (user) => hasRole(user, ROLES.PROVIDER_STAFF);

const PROVIDER_HIDDEN_STATUSES = new Set(['Draft', 'PendingProviderEmail']);
const CLINIC_HIDDEN_INBOUND = new Set(['Draft', 'PendingInternalDispatch', 'ReturnedForDocuments']);

/** Provider Staff see a request sent to their facility, or an inbound request their facility submitted. */
export function providerCanView(r, user) {
  if (!r || !isProviderStaff(user)) return false;
  if (!Array.isArray(user.providerFacilityIds)) return false;
  if (r.destinationType === DEST.INCOMING) {
    if (r.status === 'Draft') return false;
    if (r.requestingFacilityPortalAccess !== true || r.requestingFacilityActive !== true) return false;
    return user.providerFacilityIds.includes(r.requestingFacilityId);
  }
  if (r.destinationType === DEST.INTERNAL) return false;
  if (PROVIDER_HIDDEN_STATUSES.has(r.status)) return false;
  if (!r.selectedFacilityId || r.selectedFacilityPortalAccess !== true || r.selectedFacilityActive !== true) return false;
  return user.providerFacilityIds.includes(r.selectedFacilityId);
}

/** Coordination Team – Internal sees every inbound request. There is no network home clinic to assign. */
export function ownsIncomingRequest(user, r) {
  return !!r && r.destinationType === DEST.INCOMING && hasRole(user, ROLES.COORD_INTERNAL);
}

/**
 * Clinics an Internal user may send an inbound request to.
 * A supervisor may send to any active network clinic. Anyone else may send only to clinics assigned to them.
 */
export function canSendIncomingToClinic(user, facilityId) {
  if (!hasRole(user, ROLES.COORD_INTERNAL) || !facilityId) return false;
  if (user.coordinationSupervisor) return true;
  return Array.isArray(user.internalCoordinatorClinicIds) && user.internalCoordinatorClinicIds.includes(facilityId);
}

/** True when this Internal user has at least one clinic they may send to, or is a supervisor. */
export function hasIncomingDispatchClinics(user) {
  if (!hasRole(user, ROLES.COORD_INTERNAL)) return false;
  if (user.coordinationSupervisor) return true;
  return Array.isArray(user.internalCoordinatorClinicIds) && user.internalCoordinatorClinicIds.length > 0;
}

/**
 * Clinic Staff may sign in only at an assigned clinic. Coordination and IT Admin may sign in at any
 * active network clinic; that choice does not change what they can see.
 */
export function canSignInAtClinic(user, clinicId) {
  if (!user || !clinicId) return false;
  if (hasRole(user, ROLES.CLINIC_STAFF)) return inClinic(user, clinicId);
  return canSignInWithoutClinicScope(user);
}

/** Session view of a user. Clinic Staff act only as the clinic they signed in at. */
export function userForSession(user, clinic) {
  if (!user || !clinic?.id) return user;
  const loginClinic = { id: clinic.id, name: clinic.name };
  if (!hasRole(user, ROLES.CLINIC_STAFF)) return { ...user, loginClinic };
  return {
    ...user,
    clinicIds: (user.clinicIds || []).filter((id) => id === clinic.id),
    clinics: (user.clinics || []).filter((c) => c.id === clinic.id),
    loginClinic,
  };
}

/**
 * @param {{status:string, createdBy:string, destinationType:string, requestingFacilityId:string, receivingFacilityId?:string, hasActiveInternalCoordinator?:boolean}} r
 * @param {{id:string, roles:string[], clinicIds:string[]}} user
 */
function clinicCanView(r, user) {
  if (!hasRole(user, ROLES.CLINIC_STAFF)) return false;
  if (inClinic(user, r.requestingFacilityId)) return true;
  if (!inClinic(user, r.receivingFacilityId)) return false;
  if (r.destinationType === DEST.INTERNAL) return true;
  return r.destinationType === DEST.INCOMING && !CLINIC_HIDDEN_INBOUND.has(r.status);
}

export function canView(r, user) {
  if (!r || !user) return false;
  if (r.status === STATUS.DRAFT) return r.createdBy === user.id; // drafts: creator only (§10)
  if (clinicCanView(r, user)) return true;
  if (ownsInternalRequest(user, r)) return true;
  if (ownsIncomingRequest(user, r)) return true;
  if (ownsExternalKsaRequest(user, r)) return true;
  if (ownsInternationalRequest(user, r)) return true;
  return providerCanView(r, user);
}

/** SQL that is true when `clinicExpr` currently has an active Internal coordinator. */
export const activeInternalCoordinatorSql = (clinicExpr) => `EXISTS (
    SELECT 1 FROM clinic_internal_coordinator ic
      JOIN portal_user iu ON iu.id = ic.coordinator_id AND iu.account_status = 'Active'
      JOIN user_role iur ON iur.user_id = iu.id AND iur.role_code = 'COORD_INTERNAL'
           AND iur.effective_from <= current_date AND (iur.effective_to IS NULL OR iur.effective_to >= current_date)
     WHERE ic.clinic_id = ${clinicExpr}
  )`;

/**
 * SQL predicate equivalent to canView() over table alias `a`.
 * @param {object} user
 * @param {string} a table alias for holiday_dialysis_request
 * @param {number} start index of the first $n placeholder to use
 * @returns {{sql:string, values:any[]}}
 */
export function visibilitySql(user, a = 'r', start = 1) {
  const values = [user.id];
  const ors = [];
  if (hasRole(user, ROLES.CLINIC_STAFF) && user.clinicIds?.length) {
    values.push(user.clinicIds);
    const p = `$${start + 1}`;
    ors.push(
      `${a}.requesting_facility_id = ANY(${p}::uuid[])`,
      `(${a}.destination_type = 'Internal' AND ${a}.receiving_facility_id = ANY(${p}::uuid[]))`,
      `(${a}.destination_type = 'Incoming' AND ${a}.receiving_facility_id = ANY(${p}::uuid[])
        AND ${a}.current_status NOT IN ('Draft','PendingInternalDispatch','ReturnedForDocuments'))`,
    );
  }
  if (hasRole(user, ROLES.PROVIDER_STAFF) && user.providerFacilityIds?.length) {
    values.push(user.providerFacilityIds);
    const p = `$${start + values.length - 1}`;
    ors.push(
      `(${a}.destination_type IN ('ExternalKSA','International')
      AND ${a}.current_status NOT IN ('Draft','PendingProviderEmail')
      AND ${a}.selected_facility_id = ANY(${p}::uuid[])
      AND EXISTS (
        SELECT 1 FROM facility pf
         WHERE pf.id = ${a}.selected_facility_id AND pf.allow_portal_access AND pf.is_active
      ))`,
      `(${a}.destination_type = 'Incoming'
      AND ${a}.requesting_facility_id = ANY(${p}::uuid[])
      AND EXISTS (
        SELECT 1 FROM facility pf
         WHERE pf.id = ${a}.requesting_facility_id AND pf.allow_portal_access AND pf.is_active
      ))`,
    );
  }
  if (hasRole(user, ROLES.COORD_INTERNAL) || hasRole(user, ROLES.COORD_EXTERNAL_KSA) || hasRole(user, ROLES.COORD_INTERNATIONAL)) {
    values.push(!!user.coordinationSupervisor);
    const sup = `$${start + values.length - 1}`;
    if (hasRole(user, ROLES.COORD_INTERNAL)) {
      const homeClinic = `${a}.requesting_facility_id`;
      const assigned = activeInternalCoordinatorSql(homeClinic);
      ors.push(
        `(${a}.destination_type = 'Internal' AND (${homeClinic} IN (SELECT clinic_id FROM clinic_internal_coordinator WHERE coordinator_id = $${start}::uuid) OR (${sup}::boolean AND ${assigned})))`,
        `(${a}.destination_type = 'Incoming')`,
      );
    }
    if (hasRole(user, ROLES.COORD_EXTERNAL_KSA)) {
      ors.push(`(${a}.destination_type = 'ExternalKSA' AND (${sup}::boolean OR ${a}.requesting_facility_id IN (SELECT clinic_id FROM clinic_external_ksa_coordinator WHERE coordinator_id = $${start}::uuid)))`);
    }
    if (hasRole(user, ROLES.COORD_INTERNATIONAL)) {
      ors.push(`(${a}.destination_type = 'International' AND (${sup}::boolean OR ${a}.requesting_facility_id IN (SELECT clinic_id FROM clinic_coordinator WHERE coordinator_id = $${start}::uuid)))`);
    }
  }
  const submitted = ors.length ? `(${a}.current_status <> 'Draft' AND (${ors.join(' OR ')}))` : 'FALSE';
  return {
    sql: `((${a}.current_status = 'Draft' AND ${a}.created_by_user_id = $${start}::uuid) OR ${submitted})`,
    values,
  };
}

/** Destination types a user may see in filters and reports. */
export function visibleDestinationTypes(user) {
  const s = new Set();
  if (hasRole(user, ROLES.CLINIC_STAFF)) Object.values(DEST).forEach((d) => s.add(d));
  if (hasRole(user, ROLES.COORD_INTERNAL)) {
    s.add(DEST.INTERNAL);
    s.add(DEST.INCOMING);
  }
  if (hasRole(user, ROLES.COORD_EXTERNAL_KSA)) s.add(DEST.EXTERNAL_KSA);
  if (hasRole(user, ROLES.COORD_INTERNATIONAL)) s.add(DEST.INTERNATIONAL);
  if (hasRole(user, ROLES.PROVIDER_STAFF)) {
    s.add(DEST.EXTERNAL_KSA);
    s.add(DEST.INTERNATIONAL);
    s.add(DEST.INCOMING);
  }
  if (hasRole(user, ROLES.CLINIC_STAFF)) s.add(DEST.INCOMING);
  return Object.values(DEST).filter((d) => s.has(d));
}

export const isCoordination = (u) =>
  hasRole(u, ROLES.COORD_INTERNAL) || hasRole(u, ROLES.COORD_EXTERNAL_KSA) || hasRole(u, ROLES.COORD_INTERNATIONAL);
export const usesRequests = (u) => hasRole(u, ROLES.CLINIC_STAFF) || isCoordination(u) || isProviderStaff(u);
