// Loads sample data (db/seed.sql). Refuses to run on a database that already has users unless --reset is given,
// which wipes ALL portal data first. Never run --reset against production.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from '../src/db/pool.js';
import { config, assertConfig } from '../src/config.js';
import { validatePassword } from '../src/domain/validation.js';

/** Development sign-in value for seeded accounts. Not used by the running portal or the React app. */
function developmentSignIn() {
  const signIn = process.env.SEED_PASSWORD;
  if (validatePassword(signIn, { required: true })) {
    throw new Error('Set SEED_PASSWORD to a development sign-in password of 8 to 72 characters.');
  }
  return signIn;
}

const here = path.dirname(fileURLToPath(import.meta.url));
const reset = process.argv.includes('--reset');

const TABLES = [
  'audit_event', 'integration_log', 'reference_import_batch', 'generated_letter', 'notification', 'provider_communication',
  'request_comment', 'request_document', 'request_decision', 'request_dispatch', 'request_status_history', 'holiday_dialysis_request',
  'patient_reference', 'user_provider_scope', 'clinic_external_ksa_coordinator', 'clinic_internal_coordinator', 'clinic_coordinator', 'user_clinic_scope', 'user_role', 'portal_user', 'facility', 'provider', 'city', 'country', 'role',
  'notification_template', 'sla_rule',
  'auth_settings', 'auth_group_mapping', 'email_settings', 'branding_settings', 'form_settings', 'validation_settings', 'terminology_settings',
];

/** Singleton settings rows are created by migrations. A reset truncates them, so put the defaults back. */
async function restoreSettings(client) {
  await client.query(`INSERT INTO auth_settings (id, local_enabled) VALUES (1, true) ON CONFLICT (id) DO NOTHING`);
  await client.query(`INSERT INTO email_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING`);
  await client.query(`INSERT INTO branding_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING`);
  await client.query(`INSERT INTO form_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING`);
  await client.query(`INSERT INTO validation_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING`);
  await client.query(`INSERT INTO terminology_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING`);
}

/** Sets the development sign-in value on accounts that do not have one yet. Does not change other data. */
async function fillPasswords(client, signIn) {
  const { rowCount } = await client.query(
    `UPDATE portal_user SET password_hash = crypt($1, gen_salt('bf')) WHERE password_hash IS NULL`,
    [signIn],
  );
  return rowCount;
}

async function main() {
  assertConfig({ needServer: false });
  if (config.isProd) throw new Error('Refusing to seed when NODE_ENV=production.');
  const signIn = developmentSignIn();
  const client = await pool.connect();
  try {
    const { rows } = await client.query('SELECT count(*)::int AS n FROM portal_user');
    if (rows[0].n > 0 && !reset) {
      const n = await fillPasswords(client, signIn);
      console.log(n
        ? `[seed] database already has users — left the data in place and set the development password on ${n} account(s).`
        : '[seed] database already has users — skipped. Use `npm run db:seed -- --reset` to wipe and reseed (development only).');
      return;
    }
    const sql = await fs.readFile(path.join(here, 'seed.sql'), 'utf8');
    await client.query('BEGIN');
    if (reset) {
      await client.query(`TRUNCATE ${TABLES.join(', ')} RESTART IDENTITY CASCADE`);
      await client.query(`ALTER SEQUENCE request_number_seq RESTART WITH 1000`);
    }
    await client.query(`SELECT set_config('app.field_key', $1, true)`, [config.fieldKey]);
    await client.query(sql);
    await restoreSettings(client);
    const filled = await fillPasswords(client, signIn);
    await client.query('COMMIT');
    const counts = await client.query(`SELECT (SELECT count(*) FROM portal_user)::int AS users, (SELECT count(*) FROM holiday_dialysis_request)::int AS requests`);
    console.log(`[seed] done: ${counts.rows[0].users} users, ${counts.rows[0].requests} requests, development password set on ${filled} account(s)`);
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
    await pool.end();
  }
}

try {
  await main();
} catch (e) {
  console.error(`[seed] ${e.message}`);
  process.exitCode = 1;
}
