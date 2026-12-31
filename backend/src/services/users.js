import { query } from '../db/pool.js';
import { verifyPassword } from '../lib/passwords.js';

const USER_SQL = `
  SELECT u.id, u.email, u.display_name AS name, u.account_status AS status, u.last_sign_in_at,
         u.must_change_password, (u.password_hash IS NOT NULL) AS has_local_password, u.last_sign_in_method, u.password_reset_at,
         u.is_coordination_supervisor,
         coalesce(array_agg(DISTINCT ur.role_code) FILTER (WHERE ur.role_code IS NOT NULL), '{}')::text[] AS roles,
         coalesce(array_agg(DISTINCT s.facility_id::text) FILTER (WHERE s.facility_id IS NOT NULL), '{}')::text[] AS clinic_ids,
         coalesce(json_agg(DISTINCT jsonb_build_object('id', f.id, 'name', f.facility_name)) FILTER (WHERE f.id IS NOT NULL), '[]') AS clinics,
         coalesce(array_agg(DISTINCT cc.clinic_id::text) FILTER (WHERE cc.clinic_id IS NOT NULL), '{}')::text[] AS coordinator_clinic_ids,
         coalesce(array_agg(DISTINCT ic.clinic_id::text) FILTER (WHERE ic.clinic_id IS NOT NULL), '{}')::text[] AS internal_coordinator_clinic_ids,
         coalesce(array_agg(DISTINCT ek.clinic_id::text) FILTER (WHERE ek.clinic_id IS NOT NULL), '{}')::text[] AS external_ksa_coordinator_clinic_ids,
         coalesce(array_agg(DISTINCT ps.facility_id::text) FILTER (WHERE ps.facility_id IS NOT NULL), '{}')::text[] AS provider_facility_ids,
         coalesce(json_agg(DISTINCT jsonb_build_object('id', pf.id, 'name', pf.facility_name)) FILTER (WHERE pf.id IS NOT NULL), '[]') AS provider_facilities
    FROM portal_user u
  LEFT JOIN user_role ur ON ur.user_id = u.id
        AND ur.effective_from <= current_date AND (ur.effective_to IS NULL OR ur.effective_to >= current_date)
  LEFT JOIN user_clinic_scope s ON s.user_id = u.id
        AND s.effective_from <= current_date AND (s.effective_to IS NULL OR s.effective_to >= current_date)
  LEFT JOIN facility f ON f.id = s.facility_id
  LEFT JOIN clinic_coordinator cc ON cc.coordinator_id = u.id
  LEFT JOIN clinic_internal_coordinator ic ON ic.coordinator_id = u.id
  LEFT JOIN clinic_external_ksa_coordinator ek ON ek.coordinator_id = u.id
  LEFT JOIN user_provider_scope ps ON ps.user_id = u.id
        AND ps.effective_from <= current_date AND (ps.effective_to IS NULL OR ps.effective_to >= current_date)
  LEFT JOIN facility pf ON pf.id = ps.facility_id`;

const USER_SQL_WITHOUT_PROVIDER = `
  SELECT u.id, u.email, u.display_name AS name, u.account_status AS status, u.last_sign_in_at,
         u.must_change_password, (u.password_hash IS NOT NULL) AS has_local_password, u.last_sign_in_method, u.password_reset_at,
         u.is_coordination_supervisor,
         coalesce(array_agg(DISTINCT ur.role_code) FILTER (WHERE ur.role_code IS NOT NULL), '{}')::text[] AS roles,
         coalesce(array_agg(DISTINCT s.facility_id::text) FILTER (WHERE s.facility_id IS NOT NULL), '{}')::text[] AS clinic_ids,
         coalesce(json_agg(DISTINCT jsonb_build_object('id', f.id, 'name', f.facility_name)) FILTER (WHERE f.id IS NOT NULL), '[]') AS clinics,
         coalesce(array_agg(DISTINCT cc.clinic_id::text) FILTER (WHERE cc.clinic_id IS NOT NULL), '{}')::text[] AS coordinator_clinic_ids,
         coalesce(array_agg(DISTINCT ic.clinic_id::text) FILTER (WHERE ic.clinic_id IS NOT NULL), '{}')::text[] AS internal_coordinator_clinic_ids,
         coalesce(array_agg(DISTINCT ek.clinic_id::text) FILTER (WHERE ek.clinic_id IS NOT NULL), '{}')::text[] AS external_ksa_coordinator_clinic_ids
    FROM portal_user u
  LEFT JOIN user_role ur ON ur.user_id = u.id
        AND ur.effective_from <= current_date AND (ur.effective_to IS NULL OR ur.effective_to >= current_date)
  LEFT JOIN user_clinic_scope s ON s.user_id = u.id
        AND s.effective_from <= current_date AND (s.effective_to IS NULL OR s.effective_to >= current_date)
  LEFT JOIN facility f ON f.id = s.facility_id
  LEFT JOIN clinic_coordinator cc ON cc.coordinator_id = u.id
  LEFT JOIN clinic_internal_coordinator ic ON ic.coordinator_id = u.id
  LEFT JOIN clinic_external_ksa_coordinator ek ON ek.coordinator_id = u.id`;

const mapUser = (r) => r && ({
  id: r.id, email: r.email, name: r.name, status: r.status, lastSignInAt: r.last_sign_in_at,
  roles: r.roles, clinicIds: r.clinic_ids, clinics: r.clinics,
  coordinationSupervisor: !!r.is_coordination_supervisor,
  coordinatorClinicIds: r.coordinator_clinic_ids || [],
  internalCoordinatorClinicIds: r.internal_coordinator_clinic_ids || [],
  externalKsaCoordinatorClinicIds: r.external_ksa_coordinator_clinic_ids || [],
  providerFacilityIds: r.provider_facility_ids || [],
  providerFacilities: r.provider_facilities || [],
  passwordResetAt: r.password_reset_at || null,
  mustChangePassword: !!r.must_change_password, hasLocalPassword: !!r.has_local_password, lastSignInMethod: r.last_sign_in_method ?? null,
});

async function loadUserRow(sql, fallbackSql, params) {
  try {
    const { rows } = await query(sql, params);
    return rows;
  } catch (err) {
    // Sign-in must keep working if 023 has not been applied yet (undefined table or column).
    if (err.code !== '42P01' && err.code !== '42703') throw err;
    const { rows } = await query(fallbackSql, params);
    return rows;
  }
}

export async function loadUser(id) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id))) return null;
  const rows = await loadUserRow(
    `${USER_SQL} WHERE u.id = $1 GROUP BY u.id`,
    `${USER_SQL_WITHOUT_PROVIDER} WHERE u.id = $1 GROUP BY u.id`,
    [id],
  );
  return mapUser(rows[0]);
}

export async function listUsers({ activeOnly = false } = {}) {
  const where = activeOnly ? "WHERE u.account_status = 'Active'" : '';
  const rows = await loadUserRow(
    `${USER_SQL} ${where} GROUP BY u.id ORDER BY u.display_name`,
    `${USER_SQL_WITHOUT_PROVIDER} ${where} GROUP BY u.id ORDER BY u.display_name`,
  );
  return rows.map(mapUser);
}

const TEAM_TABLE = Object.freeze({
  COORD_INTERNAL: 'clinic_internal_coordinator',
  COORD_EXTERNAL_KSA: 'clinic_external_ksa_coordinator',
  COORD_INTERNATIONAL: 'clinic_coordinator',
});

/**
 * Who should be told about a request: the active owner of the home clinic for that team,
 * or every active supervisor of that team when the clinic has no active owner.
 * Internal has no supervisor fallback: an unassigned clinic notifies the clinics only.
 */
async function coordRecipients(client, requestingFacilityId, team, { supervisorFallback = true } = {}) {
  const table = TEAM_TABLE[team];
  const owner = await client.query(
    `SELECT u.id FROM ${table} cc
       JOIN portal_user u ON u.id = cc.coordinator_id AND u.account_status = 'Active'
       JOIN user_role ur ON ur.user_id = u.id AND ur.role_code = $2
            AND ur.effective_from <= current_date AND (ur.effective_to IS NULL OR ur.effective_to >= current_date)
      WHERE cc.clinic_id = $1`,
    [requestingFacilityId, team],
  );
  if (owner.rows.length) return owner.rows.map((r) => r.id);
  if (!supervisorFallback) return [];
  const { rows } = await client.query(
    `SELECT DISTINCT u.id FROM portal_user u
       JOIN user_role ur ON ur.user_id = u.id AND ur.role_code = $1
            AND ur.effective_from <= current_date AND (ur.effective_to IS NULL OR ur.effective_to >= current_date)
      WHERE u.account_status = 'Active' AND u.is_coordination_supervisor`,
    [team],
  );
  return rows.map((r) => r.id);
}

export const internalCoordRecipients = (client, requestingFacilityId) =>
  coordRecipients(client, requestingFacilityId, 'COORD_INTERNAL', { supervisorFallback: false });

export const externalKsaCoordRecipients = (client, requestingFacilityId) =>
  coordRecipients(client, requestingFacilityId, 'COORD_EXTERNAL_KSA');

export const internationalCoordRecipients = (client, requestingFacilityId) =>
  coordRecipients(client, requestingFacilityId, 'COORD_INTERNATIONAL');

/** Recipients for the coordination team that owns this destination type. */
export function coordRecipientsForDestination(client, requestingFacilityId, destinationType) {
  if (destinationType === 'Internal') return internalCoordRecipients(client, requestingFacilityId);
  if (destinationType === 'ExternalKSA') return externalKsaCoordRecipients(client, requestingFacilityId);
  return internationalCoordRecipients(client, requestingFacilityId);
}

/** Active Provider Staff linked to a facility that currently allows portal access. */
export async function providerUserIdsForFacility(client, facilityId) {
  if (!facilityId) return [];
  const { rows } = await client.query(
    `SELECT DISTINCT u.id FROM portal_user u
       JOIN user_role ur ON ur.user_id = u.id AND ur.role_code = 'PROVIDER_STAFF'
            AND ur.effective_from <= current_date AND (ur.effective_to IS NULL OR ur.effective_to >= current_date)
       JOIN user_provider_scope s ON s.user_id = u.id AND s.facility_id = $1
            AND s.effective_from <= current_date AND (s.effective_to IS NULL OR s.effective_to >= current_date)
       JOIN facility f ON f.id = s.facility_id AND f.allow_portal_access AND f.is_active
      WHERE u.account_status = 'Active'`,
    [facilityId],
  );
  return rows.map((r) => r.id);
}

/** Active users holding a role (optionally limited to a clinic). */
export async function userIdsWithRole(client, role, facilityId = null) {
  const { rows } = await client.query(
    `SELECT DISTINCT u.id FROM portal_user u
       JOIN user_role ur ON ur.user_id = u.id AND ur.role_code = $1
            AND ur.effective_from <= current_date AND (ur.effective_to IS NULL OR ur.effective_to >= current_date)
       ${facilityId ? `JOIN user_clinic_scope s ON s.user_id = u.id AND s.facility_id = $2
            AND s.effective_from <= current_date AND (s.effective_to IS NULL OR s.effective_to >= current_date)` : ''}
      WHERE u.account_status = 'Active'`,
    facilityId ? [role, facilityId] : [role],
  );
  return rows.map((r) => r.id);
}

export async function touchSignIn(id, method = null) {
  await query('UPDATE portal_user SET last_sign_in_at = now(), last_sign_in_method = coalesce($2, last_sign_in_method) WHERE id = $1', [id, method]);
}

const isUuid = (s) => /^[0-9a-f-]{36}$/i.test(String(s));

/** Looks up an account by email and checks its password (scrypt or older bcrypt). Returns null when the email is unknown or the password does not match. */
export async function matchPassword(email, password) {
  const pw = String(password ?? '');
  const { rows } = await query(
    `SELECT id, account_status AS status, password_hash LIKE 'scrypt$%' AS is_scrypt,
            CASE WHEN password_hash LIKE 'scrypt$%' THEN password_hash END AS scrypt_hash,
            (password_hash IS NOT NULL AND password_hash NOT LIKE 'scrypt$%' AND password_hash = crypt($2, password_hash)) AS bcrypt_ok
       FROM portal_user
      WHERE lower(email) = lower($1)`,
    [String(email ?? '').trim(), pw],
  );
  const row = rows[0];
  if (!row) return null;
  const ok = row.is_scrypt ? await verifyPassword(pw, row.scrypt_hash) : row.bcrypt_ok;
  if (!ok) return null;
  return { id: row.id, status: row.status };
}

/**
 * Clinics this user name may choose on the sign-in page.
 * An empty name, an unknown name, an inactive account, and an account with no clinic
 * (coordination and IT) all return an empty list — the same shape, so the page does not
 * say whether the user name exists.
 */
export async function clinicsForSignIn(username) {
  const name = String(username ?? '').trim().slice(0, 256);
  if (!name) return [];
  const { rows } = await query(
    `SELECT f.id, f.facility_name AS name, c.city_name AS city
       FROM portal_user u
       JOIN user_clinic_scope s ON s.user_id = u.id
            AND s.effective_from <= current_date AND (s.effective_to IS NULL OR s.effective_to >= current_date)
       JOIN facility f ON f.id = s.facility_id
            AND f.facility_type = 'DiaverumClinic' AND f.is_active
       LEFT JOIN city c ON c.id = f.city_id
      WHERE u.account_status = 'Active' AND lower(u.email) = lower($1)
      ORDER BY f.facility_name`,
    [name],
  );
  return rows.map((r) => ({ id: r.id, name: r.name, city: r.city || null }));
}

/** Active network clinic, id and name only. */
export async function activeClinic(id) {
  if (!isUuid(id)) return null;
  const { rows } = await query(
    `SELECT id, facility_name AS name FROM facility
      WHERE id = $1 AND facility_type = 'DiaverumClinic' AND is_active`,
    [id],
  );
  return rows[0] || null;
}
