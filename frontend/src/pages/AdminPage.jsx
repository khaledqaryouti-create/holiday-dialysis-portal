// Screen 6 — Admin Settings (spec §9), IT Admin only.
import { useEffect, useRef, useState } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { api, qs } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Icon } from '../components/Icon.jsx';
import { useUi, useLoad, Loading, ErrorBox, FieldError, Modal } from '../components/ui.jsx';
import { ROLE_LABELS, ROLES, FACILITY_TYPE, FACILITY_TYPE_LABELS } from '@domain/constants.js';
import { renderTemplate } from '@domain/templates.js';
import { fmtTS } from '../lib/format.js';
import EmailSettingsPage from './EmailSettingsPage.jsx';
import AuthSettingsPage from './AuthSettingsPage.jsx';
import BrandingPage from './BrandingPage.jsx';
import FormFieldsPage from './FormFieldsPage.jsx';
import ValidationRulesPage from './ValidationRulesPage.jsx';
import IntegrationsPage from './IntegrationsPage.jsx';
import TerminologyPage from './TerminologyPage.jsx';
import { SIGN_IN_METHODS } from '@domain/auth.js';
import { t } from '../terms.jsx';

const TABS = [['users', 'User Management', 'users'], ['coordinators', 'Coordinator assignments', 'users'], ['facilities', 'Facilities & Providers', 'building'], ['sla', 'SLA Targets', 'sla'], ['templates', 'Notification Templates', 'mail'], ['email', 'Email (SMTP)', 'send'], ['signin', 'Sign-in & Directory', 'shield'], ['branding', 'Branding', 'palette'], ['terminology', 'Terminology', 'edit'], ['form-fields', 'Form Fields', 'list'], ['validation', 'Validation Rules', 'check'], ['integrations', 'Integrations', 'send'], ['audit', 'Audit History', 'history']];

export default function AdminPage() {
  return (
    <>
      <div className="page-head"><div><div className="eyebrow">IT Admin only</div><h1 style={{ marginTop: 4 }}>{t('nav.adminSettings')}</h1></div></div>
      <div className="admin">
        <nav className="side" aria-label="Admin sections">
          {TABS.map(([k, l, ic]) => <NavLink key={k} to={`/admin/${k}`} className={({ isActive }) => (isActive ? 'on' : '')}><Icon name={ic} />{l}</NavLink>)}
        </nav>
        <div style={{ minWidth: 0 }}>
          <Routes>
            <Route index element={<Navigate to="users" replace />} />
            <Route path="users" element={<Users />} />
            <Route path="coordinators" element={<CoordinatorAssignments />} />
            <Route path="facilities" element={<Facilities />} />
            <Route path="sla" element={<Sla />} />
            <Route path="templates" element={<Templates />} />
            <Route path="email" element={<EmailSettingsPage />} />
            <Route path="signin" element={<AuthSettingsPage />} />
            <Route path="branding" element={<BrandingPage />} />
            <Route path="terminology" element={<TerminologyPage />} />
            <Route path="form-fields" element={<FormFieldsPage />} />
            <Route path="validation" element={<ValidationRulesPage />} />
            <Route path="integrations" element={<IntegrationsPage />} />
            <Route path="audit" element={<Audit />} />
          </Routes>
        </div>
      </div>
    </>
  );
}

const Head = ({ title, help, action }) => (
  <div className="spread" style={{ marginBottom: 14 }}><div><h2>{title}</h2><p className="small muted" style={{ marginTop: 4 }}>{help}</p></div>{action}</div>
);

// ---------------------------------------------------------------- users
function Users() {
  const { user: me } = useAuth();
  const { toast, confirm } = useUi();
  const users = useLoad(() => api.get('/admin/users'), []);
  const clinics = useLoad(() => api.get('/reference/facilities?type=DiaverumClinic&all=1'), []);
  const providerFacilities = useLoad(() => api.get('/admin/facilities'), []);
  const [edit, setEdit] = useState(null);
  const [pw, setPw] = useState(null);
  if (users.loading && !users.data) return <Loading />;
  return (
    <>
      <Head title="User Management" help="Deactivated users can’t sign in. Their past actions stay in the audit history."
        action={<button className="btn primary" onClick={() => setEdit({})}><Icon name="plus" />Add user</button>} />
      <ErrorBox error={users.error} />
      <div className="card"><div className="table-wrap"><table className="stack-sm">
        <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Clinic</th><th>Status</th><th>Last sign-in</th><th>Local password</th><th /></tr></thead>
        <tbody>{(users.data || []).map((u) => (
          <tr key={u.id}><td data-label="Name"><b>{u.name}</b></td><td data-label="Email">{u.email}</td><td data-label="Role">{u.roles.map((r) => ROLE_LABELS[r]).join(', ')}</td>
            <td data-label="Clinic">{(u.clinics || []).map((c) => c.name).concat((u.providerFacilities || []).map((c) => c.name)).join(', ') || <span className="muted">—</span>}</td>
            <td data-label="Status">{u.status === 'Active' ? <span className="pill t-good">Active</span> : <span className="pill t-muted">Inactive</span>}</td>
            <td className="num" data-label="Last sign-in">{fmtTS(u.lastSignInAt)}{u.lastSignInMethod && <span className="sub">{SIGN_IN_METHODS[u.lastSignInMethod]}</span>}</td>
            <td data-label="Local password">{u.hasLocalPassword ? <span className={`pill ${u.mustChangePassword ? 't-pending' : 't-good'}`}>{u.mustChangePassword ? 'Temporary' : 'Set'}</span> : <span className="muted">—</span>}</td>
            <td data-label=""><div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
              <button className="textlink" onClick={() => setEdit(u)}>Edit</button>
              <button className="textlink" onClick={() => setPw(u)}>Password</button>
              {u.id !== me.id && <button className={`textlink ${u.status === 'Active' ? 'danger' : ''}`} onClick={async () => {
                const act = u.status !== 'Active';
                if (!(await confirm({ title: `${act ? 'Activate' : 'Deactivate'} ${u.name}?`, body: act ? 'They will be able to sign in again.' : 'They will no longer be able to sign in. Their past actions stay in the audit history.', ok: act ? 'Activate' : 'Deactivate', tone: act ? 'primary' : 'danger' }))) return;
                try { await api.post(`/admin/users/${u.id}/${act ? 'activate' : 'deactivate'}`); toast(act ? 'User activated' : 'User deactivated'); users.reload(); } catch (error_) { toast(error_.message, 'bad'); }
              }}>{u.status === 'Active' ? 'Deactivate' : 'Activate'}</button>}
            </div></td></tr>
        ))}</tbody>
      </table></div></div>
      {edit && <UserForm user={edit} clinics={clinics.data || []} providerFacilities={(providerFacilities.data || []).filter((f) => f.allowPortalAccess && f.active)} onClose={() => setEdit(null)} onSaved={(msg) => { setEdit(null); toast(msg); users.reload(); }} />}
      {pw && <PasswordModal user={pw} onClose={() => { setPw(null); users.reload(); }} />}
    </>
  );
}

function UserForm({ user, clinics, providerFacilities, onClose, onSaved }) {
  const { options } = useAuth();
  const [f, setF] = useState({ name: user.name || '', email: user.email || '', roles: user.roles || [ROLES.CLINIC_STAFF], clinicIds: user.clinics?.map((c) => c.id) || [], providerFacilityIds: user.providerFacilities?.map((c) => c.id) || [], coordinationSupervisor: !!user.coordinationSupervisor, password: '' });
  const [err, setErr] = useState({});
  const [busy, setBusy] = useState(false);
  const toggle = (k, v) => setF((x) => ({ ...x, [k]: x[k].includes(v) ? x[k].filter((y) => y !== v) : [...x[k], v] }));
  const save = async () => {
    setBusy(true);
    const { password, ...profile } = f;
    try {
      if (user.id) await api.patch(`/admin/users/${user.id}`, profile);
      else await api.post('/admin/users', { ...profile, password });
      onSaved(user.id ? 'User updated' : `${f.name} added. Activation email sent.`);
    } catch (error_) { setErr(error_.fields && Object.keys(error_.fields).length ? error_.fields : { general: error_.message }); } finally { setBusy(false); }
  };
  return (
    <Modal title={user.id ? 'Edit user' : 'Add user'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={save}>{user.id ? 'Save changes' : 'Add user'}</button></>}>
      <div className="f"><label htmlFor="uf-name">Full name *</label><input id="uf-name" className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /><FieldError msg={err.name} /></div>
      <div className="f"><label htmlFor="uf-email">Work email *</label><input id="uf-email" type="email" className="input" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /><FieldError msg={err.email} /></div>
      <div className="f"><span className="lbl">Roles *</span>
        <div className="stack" style={{ gap: 6 }}>{Object.values(ROLES).map((r) => <label key={r} className="check-row"><input type="checkbox" checked={f.roles.includes(r)} onChange={() => toggle('roles', r)} />{ROLE_LABELS[r]}</label>)}</div>
        <FieldError msg={err.roles} /></div>
      {(f.roles.includes(ROLES.COORD_INTERNAL) || f.roles.includes(ROLES.COORD_EXTERNAL_KSA) || f.roles.includes(ROLES.COORD_INTERNATIONAL)) && (
        <div className="f"><label className="check-row"><input type="checkbox" checked={f.coordinationSupervisor} onChange={(e) => setF({ ...f, coordinationSupervisor: e.target.checked })} />Supervisor — sees every request for their coordination team, including clinics with no coordinator</label></div>
      )}
      {f.roles.includes(ROLES.CLINIC_STAFF) && (
        <div className="f"><span className="lbl">Clinic(s) *</span>
          <div className="stack" style={{ gap: 6 }}>{clinics.map((c) => <label key={c.id} className="check-row"><input type="checkbox" checked={f.clinicIds.includes(c.id)} onChange={() => toggle('clinicIds', c.id)} />{c.name}{!c.active && <span className="muted"> (inactive)</span>}</label>)}</div>
          <FieldError msg={err.clinicIds} /></div>
      )}
      {f.roles.includes(ROLES.PROVIDER_STAFF) && (
        <div className="f"><span className="lbl">Provider facilities *</span>
          <div className="stack" style={{ gap: 6 }}>{providerFacilities.map((c) => <label key={c.id} className="check-row"><input type="checkbox" checked={f.providerFacilityIds.includes(c.id)} onChange={() => toggle('providerFacilityIds', c.id)} />{c.name}</label>)}</div>
          {!providerFacilities.length && <p className="hint">Turn on Allow access to portal for a facility first.</p>}
          <FieldError msg={err.providerFacilityIds} /></div>
      )}
      {!user.id && <>
        {!options?.local && <div className="banner warn"><Icon name="info" /><span>Local passwords are <b>not active</b>. You can set the password now; it only starts working after you switch on <b>Local passwords</b> in Sign-in &amp; Directory and save.</span></div>}
        <div className="f"><label htmlFor="uf-password">Password *</label><input id="uf-password" type="password" autoComplete="new-password" className={`input ${err.password ? 'err' : ''}`} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /><FieldError msg={err.password} /></div>
      </>}
      <FieldError msg={err.general} />
    </Modal>
  );
}

// ---------------------------------------------------------------- coordinator assignments
function CoordinatorAssignments() {
  const { toast } = useUi();
  const data = useLoad(() => api.get('/admin/clinic-coordinators'), []);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!data.data) return;
    setDraft(Object.fromEntries(data.data.clinics.map((c) => [c.id, {
      internal: c.internalUnassigned ? '' : (c.internalCoordinatorId || ''),
      externalKsa: c.externalKsaUnassigned ? '' : (c.externalKsaCoordinatorId || ''),
      international: c.internationalUnassigned ? '' : (c.internationalCoordinatorId || ''),
    }])));
  }, [data.data]);
  if ((data.loading && !data.data) || !draft) return <Loading />;
  const loadOf = (list, id) => list.find((c) => c.id === id)?.load ?? 0;
  const setTeam = (clinicId, team, value) => setDraft({ ...draft, [clinicId]: { ...draft[clinicId], [team]: value } });
  const save = async () => {
    setBusy(true);
    try {
      const saved = await api.put('/admin/clinic-coordinators', {
        assignments: data.data.clinics.map((c) => ({
          clinicId: c.id,
          internalCoordinatorId: draft[c.id]?.internal || null,
          externalKsaCoordinatorId: draft[c.id]?.externalKsa || null,
          internationalCoordinatorId: draft[c.id]?.international || null,
        })),
      });
      data.setData(saved);
      toast('Coordinator assignments saved');
    } catch (error_) { toast(error_.message, 'bad'); } finally { setBusy(false); }
  };
  const supervisors = data.data.supervisors.map((s) => s.name).join(', ');
  const teamSelect = (clinic, team, list, label) => {
    const chosen = draft[clinic.id]?.[team] || '';
    return (
      <select className="select input" aria-label={`${label} for ${clinic.name}`} value={chosen} onChange={(e) => setTeam(clinic.id, team, e.target.value)}>
        <option value="">Unassigned</option>
        {list.map((u) => <option key={u.id} value={u.id}>{u.name}{u.supervisor ? ' (supervisor)' : ''}</option>)}
      </select>
    );
  };
  return (
    <>
      <Head title="Coordinator assignments" help="Each network clinic has at most one Internal coordinator, one External KSA coordinator, and one International coordinator. The same person can cover several clinics. Internal requests go to the Internal coordinator; External KSA requests go to the External KSA coordinator; International requests go to the International coordinator. An Internal coordinator can send a provider request only to clinics assigned to them, in any city. An Internal supervisor can send to any active network clinic. A clinic with no active coordinator for that team is covered by a supervisor."
        action={<button className="btn primary" disabled={busy} onClick={save}>Save</button>} />
      <ErrorBox error={data.error} />
      <p className="small muted" style={{ marginBottom: 12 }}>{supervisors ? `Supervisors: ${supervisors}.` : 'No supervisor is set. Mark one on User Management so unassigned clinics still have someone to act.'}</p>
      <div className="card"><div className="table-wrap"><table className="stack-sm">
        <thead><tr><th>Clinic</th><th>Internal coordinator</th><th>Open internal</th><th>External KSA coordinator</th><th>Open External KSA</th><th>International coordinator</th><th>Open international</th></tr></thead>
        <tbody>{data.data.clinics.map((c) => {
          const internal = draft[c.id]?.internal || '';
          const externalKsa = draft[c.id]?.externalKsa || '';
          const international = draft[c.id]?.international || '';
          return (
            <tr key={c.id}>
              <td data-label="Clinic"><b>{c.name}</b><span className="sub mono">{c.code}</span>{!c.active && <span className="muted"> (inactive)</span>}{(!internal || !externalKsa || !international) && <span className="pill t-muted">Unassigned</span>}</td>
              <td data-label="Internal coordinator">{teamSelect(c, 'internal', data.data.internalCoordinators, 'Internal coordinator')}</td>
              <td className="num" data-label="Open internal">{internal ? loadOf(data.data.internalCoordinators, internal) : '—'}</td>
              <td data-label="External KSA coordinator">{teamSelect(c, 'externalKsa', data.data.externalKsaCoordinators, 'External KSA coordinator')}</td>
              <td className="num" data-label="Open External KSA">{externalKsa ? loadOf(data.data.externalKsaCoordinators, externalKsa) : '—'}</td>
              <td data-label="International coordinator">{teamSelect(c, 'international', data.data.internationalCoordinators, 'International coordinator')}</td>
              <td className="num" data-label="Open international">{international ? loadOf(data.data.internationalCoordinators, international) : '—'}</td>
            </tr>
          );
        })}</tbody>
      </table></div></div>
    </>
  );
}

// ---------------------------------------------------------------- facilities
function Facilities() {
  const { toast } = useUi();
  const [tab, setTab] = useState(FACILITY_TYPE.CLINIC);
  const list = useLoad(() => api.get('/admin/facilities'), []);
  const providers = useLoad(() => api.get('/admin/providers'), []);
  const countries = useLoad(() => api.get('/admin/countries'), []);
  const [edit, setEdit] = useState(null);
  const rows = (list.data || []).filter((f) => f.type === tab);
  return (
    <>
      <Head title="Facilities & Providers" help="These lists feed the wizard’s Receiving Facility list and the coordination team’s provider list."
        action={<button className="btn primary" onClick={() => setEdit({ type: tab, countryCode: tab === FACILITY_TYPE.INTERNATIONAL ? '' : 'SA', active: true })}><Icon name="plus" />Add facility</button>} />
      <ErrorBox error={list.error} />
      <div className="card">
        <div className="tabs">{Object.entries(FACILITY_TYPE_LABELS).map(([k, l]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}s <span className="muted">({(list.data || []).filter((f) => f.type === k).length})</span></button>
        ))}</div>
        <div className="table-wrap"><table className="stack-sm">
          <thead><tr><th>Name</th>{tab === FACILITY_TYPE.EXTERNAL_KSA && <th>Provider</th>}<th>City / Country</th><th>Branch</th><th>Contact email</th><th>Active</th>{tab !== FACILITY_TYPE.CLINIC && <th>Portal access</th>}<th /></tr></thead>
          <tbody>{rows.map((f) => (
            <tr key={f.id}><td data-label="Name"><b>{f.name}</b><span className="sub mono">{f.code}</span></td>
              {tab === FACILITY_TYPE.EXTERNAL_KSA && <td data-label="Provider">{f.providerName}</td>}
              <td data-label="City / Country">{f.city}, {f.countryName}</td><td data-label="Branch">{f.branch || '—'}</td><td data-label="Contact email">{f.email}{f.cc && <span className="sub">CC {f.cc}</span>}</td>
              <td data-label="Active">{f.active ? <span className="pill t-good">Active</span> : <span className="pill t-muted">Inactive</span>}</td>
              {tab !== FACILITY_TYPE.CLINIC && <td data-label="Portal access">{f.allowPortalAccess ? <span className="pill t-good">Allowed</span> : <span className="pill t-muted">Email only</span>}</td>}
              <td data-label=""><button className="textlink" onClick={() => setEdit(f)}>Edit</button></td></tr>
          ))}</tbody>
        </table></div>
      </div>
      {edit && <FacilityForm f={edit} providers={providers.data || []} countries={countries.data || []} onClose={() => setEdit(null)}
        onSaved={(m) => { setEdit(null); toast(m); list.reload(); }} />}
    </>
  );
}

function FacilityForm({ f: init, providers, countries, onClose, onSaved }) {
  const [f, setF] = useState({ type: init.type, name: init.name || '', code: init.code || '', providerId: init.providerId || '', countryCode: init.countryCode || '', city: init.city || '', branch: init.branch || '', email: init.email || '', cc: init.cc || '', active: init.active !== false, allowPortalAccess: !!init.allowPortalAccess });
  const [err, setErr] = useState({});
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const save = async () => {
    try { if (init.id) await api.patch(`/admin/facilities/${init.id}`, f); else await api.post('/admin/facilities', f); onSaved(init.id ? 'Facility updated' : 'Facility added'); }
    catch (error_) { setErr(error_.fields && Object.keys(error_.fields).length ? error_.fields : { general: error_.message }); }
  };
  return (
    <Modal title={init.id ? 'Edit facility' : 'Add facility'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>{init.id ? 'Save changes' : 'Add facility'}</button></>}>
      <div className="f"><label htmlFor="ff-type">Facility type *</label>
        <select id="ff-type" className="select input" value={f.type} disabled={!!init.id} onChange={set('type')}>{Object.entries(FACILITY_TYPE_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      <div className="two">
        <div className="f"><label htmlFor="ff-name">Name *</label><input id="ff-name" className="input" value={f.name} onChange={set('name')} /><FieldError msg={err.name} /></div>
        <div className="f"><label htmlFor="ff-code">Code *</label><input id="ff-code" className="input mono" value={f.code} onChange={set('code')} placeholder="e.g. JED-C" /><FieldError msg={err.code} /></div>
      </div>
      {f.type === FACILITY_TYPE.EXTERNAL_KSA && (
        <div className="f"><label htmlFor="ff-prov">Provider *</label>
          <select id="ff-prov" className="select input" value={f.providerId} onChange={set('providerId')}><option value="">Choose provider</option>
            {providers.filter((p) => p.type === 'ExternalKSA').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select><FieldError msg={err.providerId} /></div>
      )}
      <div className="two">
        <div className="f"><label htmlFor="ff-country">Country *</label>
          <select id="ff-country" className="select input" value={f.countryCode} onChange={set('countryCode')}><option value="">Choose country</option>
            {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select><FieldError msg={err.countryCode} /></div>
        <div className="f"><label htmlFor="ff-city">City *</label><input id="ff-city" className="input" value={f.city} onChange={set('city')} /><FieldError msg={err.city} /></div>
      </div>
      <div className="f"><label htmlFor="ff-branch">Branch</label><input id="ff-branch" className="input" value={f.branch} onChange={set('branch')} /></div>
      <div className="two">
        <div className="f"><label htmlFor="ff-email">Contact email *</label><input id="ff-email" type="email" className="input" value={f.email} onChange={set('email')} /><FieldError msg={err.email} /></div>
        <div className="f"><label htmlFor="ff-cc">CC email</label><input id="ff-cc" type="email" className="input" value={f.cc} onChange={set('cc')} /><FieldError msg={err.cc} /></div>
      </div>
      <label className="switch"><input type="checkbox" checked={f.active} onChange={set('active')} /> Facility is active</label>
      {f.type !== FACILITY_TYPE.CLINIC && (
        <label className="switch"><input type="checkbox" checked={!!f.allowPortalAccess} onChange={set('allowPortalAccess')} /> Allow access to portal</label>
      )}
      <FieldError msg={err.general} />
    </Modal>
  );
}

// ---------------------------------------------------------------- SLA
function Sla() {
  const { toast } = useUi();
  const sla = useLoad(() => api.get('/admin/sla'), []);
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState({});
  useEffect(() => { if (sla.data) setRows(sla.data); }, [sla.data]);
  if (!rows) return sla.error ? <ErrorBox error={sla.error} /> : <Loading />;
  const total = rows.reduce((a, r) => a + (Number(r.targetDays) || 0), 0);
  const setRow = (code, k, v) => setRows(rows.map((r) => (r.code === code ? { ...r, [k]: v } : r)));
  return (
    <>
      <Head title="SLA Targets" help="Target turnaround in days for each step. Requests over target show as overdue and trigger reminder notifications." />
      <div className="card"><div className="table-wrap"><table className="stack-sm">
        <thead><tr><th>Step</th><th>Target (days)</th><th>Reminder every</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.code}><td data-label="Step"><b>{r.label}</b><span className="sub">{r.help}</span><FieldError msg={err[r.code]} /></td>
            <td data-label="Target (days)"><input type="number" min="1" max="60" className="input" style={{ maxWidth: 110 }} aria-label={`${r.label} target days`} value={r.targetDays} onChange={(e) => setRow(r.code, 'targetDays', e.target.value)} /></td>
            <td data-label="Reminder every"><select className="select input" style={{ maxWidth: 150 }} aria-label={`${r.label} reminder`} value={r.reminderDays} onChange={(e) => setRow(r.code, 'reminderDays', e.target.value)}>
              {[1, 2, 3, 5, 7].map((n) => <option key={n} value={n}>{n} day{n > 1 ? 's' : ''}</option>)}</select></td></tr>
        ))}</tbody>
      </table></div>
        <div className="spread pad" style={{ borderTop: '1px solid var(--line)' }}>
          <span className="small muted">Current total: <b className="num">{total} days</b> from submission to completion.</span>
          <div className="row"><button className="btn" onClick={() => { setRows(sla.data); setErr({}); }}>Reset</button>
            <button className="btn primary" onClick={async () => {
              try {
                const saved = await api.put('/admin/sla', { items: rows.map((r) => ({ code: r.code, targetDays: Number(r.targetDays), reminderDays: Number(r.reminderDays) })) });
                sla.setData(saved); setErr({}); toast('SLA targets saved');
              } catch (error_) { setErr(error_.fields || {}); toast(error_.message, 'bad'); }
            }}>Save SLA targets</button></div>
        </div></div>
    </>
  );
}

// ---------------------------------------------------------------- templates
function Templates() {
  const { toast } = useUi();
  const data = useLoad(() => api.get('/admin/templates'), []);
  const [code, setCode] = useState('ProviderEmail');
  const [draft, setDraft] = useState(null);
  const [preview, setPreview] = useState(false);
  const body = useRef(null);
  const tpl = data.data?.templates.find((t) => t.code === code);
  useEffect(() => { if (tpl) setDraft({ subject: tpl.subject, body: tpl.body }); }, [tpl?.code, tpl?.version]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data.data || !draft) return data.error ? <ErrorBox error={data.error} /> : <Loading />;
  const sample = {
    'Request ID': 'HD-2026-01042', 'Patient Initials': 'A. S. A.', 'MRN Masked': '***8211', Destination: 'Jeddah, KSA', 'Destination Type': 'Internal',
    'Travel Dates': '30 Oct – 9 Nov 2026', Sessions: 4, Modality: 'Haemodialysis', 'Clinic Name': 'Jeddah Central Clinic', 'Provider Name': 'Jeddah Central Clinic',
    Requester: 'Laila Al-Harbi', Status: 'Pending Clinic Response', 'Confirmed Dates': '31 Oct – 8 Nov 2026', Reason: 'No capacity that week', 'Days Pending': 3, 'Target Days': 2,
    Name: 'New User', 'Portal Link': window.location.origin,
  };
  const insert = (m) => {
    const ta = body.current; const ins = `{{${m}}}`;
    const s = ta.selectionStart ?? draft.body.length; const e = ta.selectionEnd ?? s;
    setDraft({ ...draft, body: draft.body.slice(0, s) + ins + draft.body.slice(e) });
    requestAnimationFrame(() => { ta.focus(); ta.selectionStart = ta.selectionEnd = s + ins.length; });
  };
  return (
    <>
      <Head title="Notification Templates" help="Text of the automatic emails sent at each status change, including the email sent to providers. Each save creates a new version." />
      <div className="card tpl">
        <div className="tpl-list">{data.data.templates.map((t) => (
          <button key={t.code} className={t.code === code ? 'on' : ''} onClick={() => setCode(t.code)}><b>{t.name}</b><small>{t.description}</small></button>
        ))}</div>
        <div className="pad stack">
          <div className="spread"><h3>{tpl.name}</h3><span className="chip">Version {tpl.version}{tpl.updatedBy ? ` · ${tpl.updatedBy}` : ''}</span></div>
          <div className="f"><label htmlFor="tpl-s">Subject</label><input id="tpl-s" className="input" value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} /></div>
          <div className="f"><label htmlFor="tpl-b">Body</label><textarea id="tpl-b" ref={body} className="input" style={{ minHeight: 260 }} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} /></div>
          <div><span className="small" style={{ fontWeight: 600 }}>Insert merge field</span>
            <div className="merge" style={{ marginTop: 6 }}>{data.data.mergeFields.map((m) => <button key={m} onClick={() => insert(m)}>{`{{${m}}}`}</button>)}</div></div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn" onClick={() => setPreview(true)}><Icon name="eye" />Preview</button>
            <button className="btn primary" onClick={async () => {
              try { const r = await api.put(`/admin/templates/${code}`, draft); toast(r.unchanged ? 'No changes to save' : `Saved as version ${r.version}`); data.reload(); } catch (error_) { toast(error_.message, 'bad'); }
            }}>Save template</button>
          </div>
        </div>
      </div>
      {preview && (
        <Modal title="Template preview" wide onClose={() => setPreview(false)} footer={<button className="btn" onClick={() => setPreview(false)}>Close</button>}>
          <p className="small muted">Filled with sample values.</p>
          <div className="email"><dl className="hdr"><dt>Subject</dt><dd><b>{renderTemplate(draft.subject, sample)}</b></dd></dl><pre>{renderTemplate(draft.body, sample)}</pre></div>
        </Modal>
      )}
    </>
  );
}

// ---------------------------------------------------------------- audit
function Audit() {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [term, setTerm] = useState('');
  useEffect(() => { const t = setTimeout(() => { setTerm(q); setPage(1); }, 300); return () => clearTimeout(t); }, [q]);
  const data = useLoad(() => api.get(`/admin/audit${qs({ q: term, page, pageSize: 50 })}`), [term, page]);
  const pages = data.data ? Math.max(1, Math.ceil(data.data.total / data.data.pageSize)) : 1;
  return (
    <>
      <Head title="Audit History" help="Every change to status or data, with who did it and when. Entries can’t be edited or deleted." />
      <div className="card">
        <div className="filters"><div className="f search"><label htmlFor="audit-q">Search</label>
          <span style={{ position: 'relative', display: 'block' }}><Icon name="search" size={16} /><input id="audit-q" className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="User, action or request ID" /></span></div></div>
        <ErrorBox error={data.error} />
        <div className="table-wrap"><table className="stack-sm">
          <thead><tr><th>When</th><th>User</th><th>Action</th><th>Record</th><th>Detail</th></tr></thead>
          <tbody>{(data.data?.rows || []).map((a) => (
            <tr key={a.id}><td className="num" data-label="When" style={{ whiteSpace: 'nowrap' }}>{fmtTS(a.at)}</td><td data-label="User">{a.actor}</td><td data-label="Action">{a.action}</td>
              <td data-label="Record"><span className="mono">{a.entity_id}</span><span className="sub">{a.entity_type}</span></td>
              <td className="small" data-label="Detail" style={{ maxWidth: 360, overflowWrap: 'anywhere' }}>{a.detail ? summarize(a.detail) : ''}</td></tr>
          ))}</tbody>
        </table></div>
        <div className="pager"><span>{data.data?.total ?? 0} entries</span>
          <div className="pg"><button disabled={page <= 1} onClick={() => setPage(page - 1)}>‹</button><button className="on">{page}</button><button disabled={page >= pages} onClick={() => setPage(page + 1)}>›</button></div></div>
      </div>
    </>
  );
}
function summarize(d) {
  if (d.from && d.to) return `${d.from} → ${d.to}`;
  return Object.entries(d).filter(([, v]) => typeof v !== 'object').map(([k, v]) => `${k}: ${v}`).join(' · ') || JSON.stringify(d).slice(0, 160);
}

// ---------------------------------------------------------------- local password for a user
function PasswordModal({ user, onClose }) {
  const { toast, confirm } = useUi();
  const { options } = useAuth();
  const [mode, setMode] = useState('generate');
  const [password, setPassword] = useState('');
  const [mustChange, setMustChange] = useState(true);
  const [temp, setTemp] = useState(null);
  const [err, setErr] = useState({});
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const r = await api.post(`/admin/users/${user.id}/password`, mode === 'generate' ? { generate: true } : { password, mustChange });
      if (r.temporaryPassword) setTemp(r.temporaryPassword); else { toast('Password set'); onClose(); }
    } catch (error_) { setErr(error_.fields && Object.keys(error_.fields).length ? error_.fields : { general: error_.message }); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!(await confirm({ title: `Remove ${user.name}’s local password?`, body: 'They will only be able to sign in with the company directory or Microsoft.', ok: 'Remove', tone: 'danger' }))) return;
    try { await api.del(`/admin/users/${user.id}/password`); toast('Local password removed'); onClose(); } catch (error_) { toast(error_.message, 'bad'); }
  };
  if (temp) {
    return (
      <Modal title="Temporary password" onClose={onClose} footer={<button className="btn primary" onClick={onClose}>Done</button>}>
        <p>Give this password to <b>{user.name}</b> in person or by phone. It is shown only once, and they must change it when they sign in.</p>
        <div className="recip"><span className="mono" style={{ fontSize: '1.2rem', letterSpacing: '.04em', userSelect: 'all' }}>{temp}</span></div>
        <button className="btn sm" onClick={() => navigator.clipboard?.writeText(temp).then(() => toast('Copied'), () => {})}><Icon name="doc" />Copy</button>
      </Modal>
    );
  }
  return (
    <Modal title={`Local password — ${user.name}`} onClose={onClose}
      footer={<>{user.hasLocalPassword && <button className="btn danger" style={{ marginRight: 'auto' }} onClick={remove}>Remove local password</button>}
        <button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || (mode === 'set' && !password)} onClick={save}>{mode === 'generate' ? 'Generate password' : 'Set password'}</button></>}>
      <p className="small muted">Local passwords let a person sign in with their email and a portal password, alongside directory or Microsoft sign-in. {user.hasLocalPassword ? 'This user already has one; this replaces it.' : ''}</p>
      {!options?.local && <div className="banner warn"><Icon name="info" /><span>Local passwords are <b>not active</b>. You can set the password now; it only starts working after you switch on <b>Local passwords</b> in Sign-in &amp; Directory and save.</span></div>}
      <label className="check-row"><input type="radio" name="pwmode" checked={mode === 'generate'} onChange={() => setMode('generate')} /> Generate a temporary password (must be changed at first sign-in)</label>
      <label className="check-row"><input type="radio" name="pwmode" checked={mode === 'set'} onChange={() => setMode('set')} /> Type a password</label>
      {mode === 'set' && <>
        <div className="f"><label htmlFor="pw-new">Password</label><input id="pw-new" type="password" autoComplete="new-password" className={`input ${err.password ? 'err' : ''}`} value={password} onChange={(e) => setPassword(e.target.value)} /><FieldError msg={err.password} /></div>
        <label className="check-row"><input type="checkbox" checked={mustChange} onChange={(e) => setMustChange(e.target.checked)} /> Ask them to change it at next sign-in</label>
      </>}
      <FieldError msg={err.general} />
    </Modal>
  );
}
