// End-to-end API test through Express + Postgres. Needs a migrated, freshly seeded DEVELOPMENT database:
//   npm run db:migrate && npm run db:seed -- --reset && npm run test:api
// It changes data (creates and moves requests). Never point it at production.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';
import { config } from '../../src/config.js';
import { todayIn, addDays } from '../../src/domain/dates.js';

const ID = (n) => `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const T = todayIn(config.timeZone);
let server;
let base;

before(async () => {
  if (config.auth.mode !== 'dev') throw new Error('API tests need AUTH_MODE=dev');
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => { server?.close(); await pool.end(); });

/** Minimal client that keeps the session cookie per user. */
async function as(n) {
  const res = await fetch(`${base}/auth/dev-login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'hdp' }, body: JSON.stringify({ userId: ID(n) }),
  });
  assert.equal(res.status, 200, 'dev login');
  const cookie = res.headers.get('set-cookie').split(';')[0];
  const call = async (method, path, body, { form } = {}) => {
    const headers = { Cookie: cookie, 'X-Requested-With': 'hdp' };
    if (body && !form) headers['Content-Type'] = 'application/json';
    const r = await fetch(`${base}${path}`, { method, headers, body: form || (body ? JSON.stringify(body) : undefined) });
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, body: ct.includes('json') ? await r.json() : await r.arrayBuffer() };
  };
  return { get: (p) => call('GET', p), post: (p, b) => call('POST', p, b), put: (p, b) => call('PUT', p, b), patch: (p, b) => call('PATCH', p, b), del: (p) => call('DELETE', p), upload: (p, form) => call('POST', p, null, { form }) };
}

function pdfForm(docType, name = `${docType}.pdf`) {
  const f = new FormData();
  f.append('docType', docType);
  f.append('file', new Blob([Buffer.from('%PDF-1.4 test')], { type: 'application/pdf' }), name);
  return f;
}

test('state-changing calls without the CSRF header are refused', async () => {
  const r = await fetch(`${base}/auth/dev-login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(r.status, 403);
});

test('unauthenticated requests get 401', async () => {
  const r = await fetch(`${base}/requests`);
  assert.equal(r.status, 401);
});

test('internal request: create → upload → submit → approve → letter', async () => {
  const laila = await as(1);
  const omar = await as(2);
  const pts = await laila.get('/reference/patients?q=hu');
  assert.equal(pts.status, 200);
  const clinics = await laila.get('/reference/facilities?destinationType=Internal&city=Jeddah');
  const draft = await laila.post('/requests', {
    patient: { id: pts.body[0].id }, patientMobile: '0501234567', relativeMobile: '0559876543', relativeName: 'Test relative (son)', destinationType: 'Internal', destinationCity: 'Jeddah',
    receivingFacilityId: clinics.body[0].id, travelStart: addDays(T, 10), travelEnd: addDays(T, 17),
    sessionPlan: [{ date: addDays(T, 10), shift: 'Morning' }, { date: addDays(T, 12), shift: 'Afternoon' }, { date: addDays(T, 14), shift: 'Morning' }],
  });
  assert.equal(draft.status, 201);
  const id = draft.body.id;
  for (const t of ['MOHApproval', 'MedicalReport', 'IDCopy']) {
    const u = await laila.upload(`/requests/${id}/documents`, pdfForm(t));
    assert.equal(u.status, 201, `upload ${t}`);
  }
  const bad = await laila.upload(`/requests/${id}/documents`, pdfForm('MedicalReport', 'report.docx'));
  assert.equal(bad.status, 422);

  assert.equal((await omar.get(`/requests/${id}`)).status, 404, 'draft hidden from other clinics');
  const sub = await laila.post(`/requests/${id}/submit`, { confirm: true });
  assert.equal(sub.status, 200);
  assert.equal(sub.body.status, 'PendingClinicResponse');

  const seen = await omar.get(`/requests/${id}`);
  assert.deepEqual(seen.body.allowedActions.sort(), ['approve', 'comment', 'proposeDates', 'reject']);
  const appr = await omar.post(`/requests/${id}/approve`, { confirmedStart: sub.body.travelStart, confirmedEnd: sub.body.travelEnd, rowVersion: seen.body.rowVersion });
  assert.equal(appr.status, 200);
  assert.equal(appr.body.status, 'Confirmed');
  const again = await omar.post(`/requests/${id}/approve`, { confirmedStart: sub.body.travelStart, confirmedEnd: sub.body.travelEnd });
  assert.equal(again.status, 409);

  const letter = await laila.get(`/requests/${id}/letter.pdf`);
  assert.equal(letter.status, 200);
  assert.ok(Buffer.from(letter.body).subarray(0, 4).toString() === '%PDF');
});

async function sendAndRecordApproved(actor, destinationType) {
  const list = await actor.get('/requests?kpi=toemail');
  const target = list.body.rows.find((r) => r.destinationType === destinationType);
  assert.ok(target, `seed has a ${destinationType} request waiting for email`);
  const d = await actor.get(`/requests/${target.id}`);
  const preview = await actor.get(`/requests/${target.id}/provider-email?facilityId=${d.body.receivingFacilityId}`);
  assert.equal(preview.status, 200);
  assert.ok(preview.body.to.includes('@'));
  const sent = await actor.post(`/requests/${target.id}/send-to-provider`, { facilityId: d.body.receivingFacilityId, rowVersion: d.body.rowVersion });
  assert.equal(sent.body.status, 'SentToProviderAwaitingResponse');
  const form = new FormData();
  form.append('outcome', 'Approved');
  form.append('confirmedStart', sent.body.travelStart);
  form.append('confirmedEnd', sent.body.travelEnd);
  form.append('replyFile', new Blob([Buffer.from('reply')], { type: 'message/rfc822' }), 'reply.eml');
  const rec = await actor.upload(`/requests/${target.id}/provider-response`, form);
  assert.equal(rec.status, 200);
  assert.equal(rec.body.status, 'Confirmed');
  return target.id;
}

test('external KSA request: send to provider → record approved', async () => {
  const mohamad = await as(10);
  const faisal = await as(4);
  const id = await sendAndRecordApproved(mohamad, 'ExternalKSA');
  assert.equal((await faisal.get(`/requests/${id}`)).status, 404, 'International supervisor cannot see External KSA');
});

test('international request: send to provider → record approved', async () => {
  const faisal = await as(4);
  await sendAndRecordApproved(faisal, 'International');
});

test('portal provider: sees sent request, reduced payload, reply, comment, letter; denied elsewhere', async () => {
  const noura = await as(11);
  const mohamad = await as(10);
  const list = await noura.get('/requests');
  assert.equal(list.status, 200);
  assert.ok(list.body.total >= 1, 'seed sent a DV-JED request to the portal provider');
  const row = list.body.rows.find((r) => r.facilityName === 'DaVita Jeddah') || list.body.rows[0];
  const detail = await noura.get(`/requests/${row.id}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.contacts?.patientMobile, null);
  assert.ok(String(detail.body.mrn || '').startsWith('***'));
  assert.equal((detail.body.communications || []).length, 0);
  assert.ok(detail.body.documents.every((d) => ['MOHApproval', 'MODApproval', 'MedicalReport', 'SerologyReport', 'IDCopy', 'ProviderReply', 'OtherApproved'].includes(d.type)));
  assert.ok(detail.body.documents.length >= 1, 'provider can see the allowed attachments');
  const doc = await noura.get(`/requests/${row.id}/documents/${detail.body.documents[0].id}`);
  assert.equal(doc.status, 200, 'provider can download an allowed attachment');
  assert.ok(detail.body.allowedActions.includes('comment'));
  assert.ok(detail.body.allowedActions.includes('recordProviderApproved'));
  assert.equal((await noura.get('/requests/export.csv')).status, 403);
  assert.equal((await noura.get('/reports/summary')).status, 403);
  assert.equal((await noura.get('/admin/users')).status, 403);
  assert.equal((await noura.get('/reference/patients?q=hu')).status, 403);
  assert.equal((await noura.get('/reference/facilities')).status, 403);
  assert.equal((await noura.post('/requests', { destinationType: 'ExternalKSA' })).status, 403);

  const comment = await noura.post(`/requests/${row.id}/comments`, { text: 'We can take morning sessions.' });
  assert.equal(comment.status, 201);

  const form = new FormData();
  form.append('outcome', 'Approved');
  form.append('confirmedStart', detail.body.travelStart);
  form.append('confirmedEnd', detail.body.travelEnd);
  form.append('replyFile', new Blob([Buffer.from('%PDF-1.4 reply')], { type: 'application/pdf' }), 'reply.pdf');
  const rec = await noura.upload(`/requests/${row.id}/provider-response`, form);
  assert.equal(rec.status, 200, JSON.stringify(rec.body));
  assert.equal(rec.body.status, 'Confirmed');
  const letter = await noura.get(`/requests/${row.id}/letter.pdf`);
  assert.equal(letter.status, 200);

  const pending = await mohamad.get('/requests?kpi=toemail');
  const waiting = pending.body.rows.find((r) => r.destinationType === 'ExternalKSA');
  if (waiting) assert.equal((await noura.get(`/requests/${waiting.id}`)).status, 404, 'provider cannot see a request before it is sent');
});

test('portal provider can propose other dates with treatment days', async () => {
  const laila = await as(1);
  const mohamad = await as(10);
  const noura = await as(11);
  const pts = await laila.get('/reference/patients?q=248211');
  assert.equal(pts.status, 200);
  const facilities = await laila.get('/reference/facilities?destinationType=ExternalKSA');
  const jeddah = (Array.isArray(facilities.body) ? facilities.body : facilities.body.rows || []).find((f) => f.code === 'DV-JED' || f.name === 'DaVita Jeddah');
  assert.ok(jeddah?.id, 'DaVita Jeddah is listed for External KSA');
  const travelStart = addDays(T, 22);
  const travelEnd = addDays(T, 31);
  const draft = await laila.post('/requests', {
    patient: { id: pts.body[0].id }, patientMobile: '0501234567', relativeMobile: '0559876543', relativeName: 'Test relative (son)',
    destinationType: 'ExternalKSA', destinationCity: 'Jeddah', receivingFacilityId: jeddah.id,
    travelStart, travelEnd,
    sessionPlan: [{ date: travelStart, shift: 'Morning' }, { date: addDays(travelStart, 2), shift: 'Morning' }, { date: addDays(travelStart, 4), shift: 'Afternoon' }],
  });
  assert.equal(draft.status, 201, JSON.stringify(draft.body));
  const id = draft.body.id;
  for (const t of ['MOHApproval', 'MedicalReport', 'IDCopy']) {
    assert.equal((await laila.upload(`/requests/${id}/documents`, pdfForm(t))).status, 201, `upload ${t}`);
  }
  const sub = await laila.post(`/requests/${id}/submit`, { confirm: true });
  assert.equal(sub.status, 200, JSON.stringify(sub.body));
  const sent = await mohamad.post(`/requests/${id}/send-to-provider`, { facilityId: jeddah.id, rowVersion: sub.body.rowVersion });
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  assert.equal(sent.body.status, 'SentToProviderAwaitingResponse');

  const detail = await noura.get(`/requests/${id}`);
  assert.equal(detail.status, 200);
  const start = addDays(detail.body.travelStart, -3);
  const end = addDays(detail.body.travelStart, 1);
  const form = new FormData();
  form.append('outcome', 'Alternative');
  form.append('options', JSON.stringify([{
    start, end, note: 'Morning chairs free',
    sessionPlan: [{ date: start, shift: 'Morning' }, { date: addDays(start, 2), shift: 'Afternoon' }],
  }]));
  form.append('notes', 'We can take the earlier week.');
  const rec = await noura.upload(`/requests/${id}/provider-response`, form);
  assert.equal(rec.status, 200, JSON.stringify(rec.body));
  assert.equal(rec.body.status, 'AlternativeDatesProposed');
  assert.equal(rec.body.proposals?.[0]?.options?.[0]?.sessionPlan?.length, 2);
});

test('confirmed request can be marked completed before travel ends', async () => {
  const laila = await as(1);
  const omar = await as(2);
  const pts = await laila.get('/reference/patients?q=hu');
  const clinics = await laila.get('/reference/facilities?destinationType=Internal&city=Jeddah');
  const draft = await laila.post('/requests', {
    patient: { id: pts.body[0].id }, patientMobile: '0501234567', relativeMobile: '0559876543', relativeName: 'Test relative (son)',
    destinationType: 'Internal', destinationCity: 'Jeddah', receivingFacilityId: clinics.body[0].id,
    travelStart: addDays(T, 12), travelEnd: addDays(T, 19),
    sessionPlan: [{ date: addDays(T, 12), shift: 'Morning' }, { date: addDays(T, 14), shift: 'Afternoon' }],
  });
  assert.equal(draft.status, 201, JSON.stringify(draft.body));
  const id = draft.body.id;
  for (const t of ['MOHApproval', 'MedicalReport', 'IDCopy']) {
    assert.equal((await laila.upload(`/requests/${id}/documents`, pdfForm(t))).status, 201, `upload ${t}`);
  }
  const sub = await laila.post(`/requests/${id}/submit`, { confirm: true });
  assert.equal(sub.status, 200, JSON.stringify(sub.body));
  const seen = await omar.get(`/requests/${id}`);
  const appr = await omar.post(`/requests/${id}/approve`, { confirmedStart: sub.body.travelStart, confirmedEnd: sub.body.travelEnd, rowVersion: seen.body.rowVersion });
  assert.equal(appr.status, 200, JSON.stringify(appr.body));
  assert.equal(appr.body.status, 'Confirmed');
  assert.ok(appr.body.travelEnd > T, 'travel has not ended');
  assert.ok(appr.body.allowedActions.includes('complete') || (await omar.get(`/requests/${id}`)).body.allowedActions.includes('complete'));
  const done = await omar.post(`/requests/${id}/complete`, { rowVersion: appr.body.rowVersion });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.status, 'Completed');
});

test('portal provider can attach a document after confirmation; others cannot', async () => {
  const laila = await as(1);
  const mohamad = await as(10);
  const noura = await as(11);
  const pts = await laila.get('/reference/patients?q=248211');
  const facilities = await laila.get('/reference/facilities?destinationType=ExternalKSA');
  const jeddah = (Array.isArray(facilities.body) ? facilities.body : facilities.body.rows || []).find((f) => f.code === 'DV-JED' || f.name === 'DaVita Jeddah');
  assert.ok(jeddah?.id, 'DaVita Jeddah is listed for External KSA');
  const travelStart = addDays(T, 24);
  const travelEnd = addDays(T, 33);
  const draft = await laila.post('/requests', {
    patient: { id: pts.body[0].id }, patientMobile: '0501234567', relativeMobile: '0559876543', relativeName: 'Test relative (son)',
    destinationType: 'ExternalKSA', destinationCity: 'Jeddah', receivingFacilityId: jeddah.id,
    travelStart, travelEnd,
    sessionPlan: [{ date: travelStart, shift: 'Morning' }, { date: addDays(travelStart, 2), shift: 'Afternoon' }],
  });
  assert.equal(draft.status, 201, JSON.stringify(draft.body));
  const id = draft.body.id;
  for (const t of ['MOHApproval', 'MedicalReport', 'IDCopy']) {
    assert.equal((await laila.upload(`/requests/${id}/documents`, pdfForm(t))).status, 201, `upload ${t}`);
  }
  const sub = await laila.post(`/requests/${id}/submit`, { confirm: true });
  assert.equal(sub.status, 200, JSON.stringify(sub.body));
  const sent = await mohamad.post(`/requests/${id}/send-to-provider`, { facilityId: jeddah.id, rowVersion: sub.body.rowVersion });
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  const form = new FormData();
  form.append('outcome', 'Approved');
  form.append('confirmedStart', sent.body.travelStart);
  form.append('confirmedEnd', sent.body.travelEnd);
  const rec = await noura.upload(`/requests/${id}/provider-response`, form);
  assert.equal(rec.status, 200, JSON.stringify(rec.body));
  assert.equal(rec.body.status, 'Confirmed');
  assert.ok(rec.body.allowedActions.includes('attachDocument'));

  const attached = await noura.upload(`/requests/${id}/documents`, pdfForm('OtherApproved', 'lab-note.pdf'));
  assert.equal(attached.status, 201, JSON.stringify(attached.body));
  assert.equal(attached.body.type, 'OtherApproved');
  const bad = new FormData();
  bad.append('file', new Blob([Buffer.from('not a safe type')], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), 'note.docx');
  assert.equal((await noura.upload(`/requests/${id}/documents`, bad)).status, 422);

  const providerView = await noura.get(`/requests/${id}`);
  assert.ok(providerView.body.documents.some((d) => d.type === 'OtherApproved' && d.fileName === 'lab-note.pdf'));
  const coordView = await mohamad.get(`/requests/${id}`);
  const doc = coordView.body.documents.find((d) => d.type === 'OtherApproved' && d.fileName === 'lab-note.pdf');
  assert.ok(doc, 'coordinator sees the attached document');
  assert.equal((await mohamad.get(`/requests/${id}/documents/${doc.id}`)).status, 200);
  const clinicView = await laila.get(`/requests/${id}`);
  assert.ok(clinicView.body.documents.some((d) => d.id === doc.id), 'requesting clinic sees the attached document');
  assert.equal((await laila.upload(`/requests/${id}/documents`, pdfForm('OtherApproved', 'clinic.pdf'))).status, 422);
  assert.equal((await mohamad.upload(`/requests/${id}/documents`, pdfForm('OtherApproved', 'coord.pdf'))).status, 422);
});

test('role boundaries: IT admin has no request access; clinic staff no admin access', async () => {
  const ziad = await as(6);
  const laila = await as(1);
  assert.equal((await ziad.get('/requests')).body.total, 0);
  assert.equal((await ziad.get('/admin/users')).status, 200);
  assert.equal((await laila.get('/admin/users')).status, 403);
  assert.equal((await laila.put('/admin/clinic-coordinators', { assignments: [] })).status, 403);
  assert.equal((await laila.get('/reports/summary')).status, 200);
  assert.equal((await ziad.get('/reports/summary')).status, 403);
});
