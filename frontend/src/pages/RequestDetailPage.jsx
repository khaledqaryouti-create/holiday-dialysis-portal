// Screen 4 — Request Detail & Tracking (spec §7). One screen for every role; the API's allowedActions decides which
// panels render, so buttons can never appear out of sequence.
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, qs, ApiError } from '../api.js';
import { useAuth, roleHelpers } from '../auth.jsx';
import { Icon } from '../components/Icon.jsx';
import { Timeline } from '../components/Timeline.jsx';
import DateRangePicker, { addDaysIso } from '../components/DateRangePicker.jsx';
import { useUi, StatusPill, DestChip, Loading, FieldError, Modal, fmtSize } from '../components/ui.jsx';
import { CONFIRMED_DATES_TOLERANCE_DAYS, DEST, DOC_TYPES, REASON_MAX, MAX_DATE_OPTIONS } from '@domain/constants.js';
import { validateConfirmedDates, validateReason, isEmail, validateFile, validateDateOptions } from '@domain/validation.js';
import { fmtRange, fmtTS, daysBetween } from '../lib/format.js';
import { t, destLabel } from '../terms.jsx';
import TreatmentDaysPicker, { shortDay, shiftLabel } from '../components/TreatmentDaysPicker.jsx';

export default function RequestDetailPage() {
  const { id } = useParams();
  const { user, refresh: refreshMe } = useAuth();
  const { toast, confirm } = useUi();
  const nav = useNavigate();
  const [r, setR] = useState(null);
  const [error, setError] = useState(null);
  const [comment, setComment] = useState('');

  const load = () => api.get(`/requests/${id}`).then((x) => { setR(x); setError(null); }).catch(setError);
  useEffect(() => { setR(null); void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [id]);

  /** Run an action; on success replace the request with the server's fresh copy. */
  async function act(fn, success) {
    try {
      const next = await fn();
      if (next) setR(next);
      if (success) toast(success);
      void refreshMe();
      return true;
    } catch (error_) {
      if (error_ instanceof ApiError && ['STALE', 'INVALID_STATE'].includes(error_.code)) { toast(error_.message, 'bad'); void load(); return false; }
      if (error_ instanceof ApiError && Object.keys(error_.fields).length) throw error_; // forms show field errors
      toast(error_.message, 'bad');
      return false;
    }
  }

  if (error) {
    return (
      <div className="card pad stack" style={{ maxWidth: 560, margin: '40px auto', textAlign: 'center', alignItems: 'center' }}>
        <Icon name="shield" size={28} /><h2>{error.status === 404 ? 'You don’t have access to this request' : 'Could not load this request'}</h2>
        <p className="muted">{error.status === 404 ? 'Requests are visible only to the clinics and coordination team involved.' : error.message}</p>
        <Link className="btn" to="/">Back to requests</Link>
      </div>
    );
  }
  if (!r) return <Loading />;

  const h = roleHelpers(user);
  const can = (a) => r.allowedActions.includes(a);
  const waitText = r.pendingActions.find((p) => p.action === 'complete')?.reason;
  const facility = r.selectedFacilityName || r.receivingFacilityName || r.freeTextFacility || '—';
  const kv = (rows) => <dl className="kv">{rows.map(([k, v]) => <Frag key={k} k={k} v={v} />)}</dl>;
  const activity = [
    { at: r.createdAt, title: 'Request created', who: r.createdByName, text: 'Draft started.', k: '' },
    ...r.history.map((x) => ({ at: x.at, title: x.title, who: x.byName, text: x.note, k: ['Rejected', 'Withdrawn'].includes(x.to) ? 'bad' : '' })),
    ...r.comments.map((c) => ({ at: c.at, title: 'Comment', who: c.byName, text: c.text, k: 'c' })),
    ...r.communications.filter((c) => c.type === 'Resend').map((c) => ({ at: c.at, title: 'Email resent to provider', who: c.byName, text: `To ${c.to}`, k: '' })),
  ].sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const panels = actionPanels({ r, can, nav, confirm, toast, act, waitText, load });
  const showWaiting = !panels.some((p) => ['clinic', 'send', 'record', 'answer'].includes(p.key));

  return (
    <>
      <RequestHeader h={h} r={r} facility={facility} />

      <div className="detail-grid">
        <div className="stack">
          <div className="card"><Timeline request={r} /></div>

          <details className="sec" open><summary><Icon name="user" />Patient & Destination<Icon name="chev" className="chev" /></summary>
            <div className="body">{kv([
              [t('field.patientName'), r.patientName], ['MRN', r.mrn],
              ['ID number', r.identifierMasked ? `${r.identifierMasked} (${r.identifierType === 'Passport' ? 'Passport' : 'National ID / Iqama'})` : '—'],
              ...(h.isProvider && r.destinationType !== DEST.INCOMING ? [] : [
                ['Patient mobile', r.contacts?.patientMobile ? <a href={`tel:${r.contacts.patientMobile}`} dir="ltr">{fmtPhone(r.contacts.patientMobile)}</a> : '—'],
                ['Relative', r.contacts?.relativeMobile || r.contacts?.relativeName
                  ? <>{r.contacts.relativeName}{r.contacts.relativeName && r.contacts.relativeMobile ? ' · ' : ''}{r.contacts.relativeMobile && <a href={`tel:${r.contacts.relativeMobile}`} dir="ltr">{fmtPhone(r.contacts.relativeMobile)}</a>}</> : '—'],
              ]),
              [t('field.homeClinic'), r.requestingFacilityName], [t('field.requestingStaff'), r.createdByName], [t('field.destinationType'), destLabel(r.destinationType)],
            ])}</div></details>

          <details className="sec" open><summary><Icon name="plane" />Clinical & Travel Details<Icon name="chev" className="chev" /></summary>
            <div className="body">{kv([
              ['Destination', [r.destinationCity, r.destinationType === DEST.INTERNATIONAL ? r.destinationCountryName : 'KSA'].filter(Boolean).join(', ')],
              [t('field.receivingFacility'), <>{r.receivingFacilityName || r.freeTextFacility || '—'}{r.selectedFacilityId && r.selectedFacilityId !== r.receivingFacilityId && <span className="muted"> (emailed to {r.selectedFacilityName})</span>}</>],
              ['Travel dates', r.travelStart ? <>{fmtRange(r.travelStart, r.travelEnd)} <span className="muted">({daysBetween(r.travelStart, r.travelEnd)} days)</span></> : '—'],
              ['Sessions requested', r.sessionsRequired],
              ...(r.sessionPlan?.length ? [[t('field.treatmentDays'), <ul className="plan-list">{r.sessionPlan.map((x) => <li key={x.date}>{shortDay(x.date)} — <b>{shiftLabel(x.shift)}</b></li>)}</ul>]] : []), ['Modality', r.modality], ['MOD approval applies', r.modApplies ? 'Yes' : 'No'],
              ...(r.decision ? [[r.decision.type === 'Approved' ? 'Confirmed sessions' : 'Reason', r.decision.type === 'Approved' ? fmtRange(r.decision.confirmedStart, r.decision.confirmedEnd) : r.decision.reason],
                ...(r.decision.notes ? [['Provider notes', r.decision.notes]] : [])] : []),
            ])}</div></details>

          {r.proposals?.length > 0 && (
            <details className="sec" open><summary><Icon name="clock" />Proposed Dates <span className="muted small" style={{ fontWeight: 500 }}>({r.proposals.length} round{r.proposals.length === 1 ? '' : 's'})</span><Icon name="chev" className="chev" /></summary>
              <div className="body stack" style={{ gap: 14 }}>{r.proposals.slice().reverse().map((p) => <ProposalCard key={p.id} p={p} />)}</div></details>
          )}

          <details className="sec" open><summary><Icon name="clip" />Attachments <span className="muted small" style={{ fontWeight: 500 }}>({r.documents.length})</span><Icon name="chev" className="chev" /></summary>
            <div className="body" style={{ padding: '0 0 4px' }}>
              {r.documents.length ? (
                <div className="table-wrap"><table className="att stack-sm"><thead><tr><th>File name</th><th>Type</th><th>Uploaded</th><th>Actions</th></tr></thead><tbody>
                  {r.documents.map((x) => (
                    <tr key={x.id}><td data-label="File name"><span className="fn"><Icon name="pdf" />{x.fileName}</span></td><td data-label="Type">{DOC_TYPES[x.type]?.label || x.type}</td><td className="num" data-label="Uploaded">{fmtTS(x.uploadedAt)}<span className="sub">{fmtSize(x.size)}</span></td>
                      <td data-label="Actions"><div className="row" style={{ gap: 14, flexWrap: 'wrap' }}>
                        <a className="textlink" href={`/api/requests/${r.id}/documents/${x.id}`} target="_blank" rel="noreferrer"><Icon name="eye" />View</a>
                        <a className="textlink" href={`/api/requests/${r.id}/documents/${x.id}?download=1`}><Icon name="dl" />Download</a>
                      </div></td></tr>
                  ))}
                </tbody></table></div>
              ) : <div className="empty">No attachments yet.</div>}
              {r.status !== 'Draft' && !can('attachDocument') && <p className="small muted" style={{ padding: '10px 18px 6px' }}>Attachments are locked after submission. Every view and download is recorded.</p>}
              {can('attachDocument') && <p className="small muted" style={{ padding: '10px 18px 6px' }}>Use Attach a document in the panel to add a file. Every view and download is recorded.</p>}
            </div></details>

          {r.communications.length > 0 && (
            <details className="sec" open><summary><Icon name="mail" />Provider Email History<Icon name="chev" className="chev" /></summary>
              <div className="body"><div className="log">
                {r.communications.map((c) => (
                  <div key={c.id} className="log-i"><span className="dot" />
                    <div><b>{c.type === 'Send' ? 'Sent' : c.type === 'Resend' ? 'Resent' : 'Reply recorded'}</b><small>{fmtTS(c.at)}<br />{c.byName}</small></div>
                    <p>{c.direction === 'Outbound' ? `To: ${c.to}${c.cc ? `\nCC: ${c.cc}` : ''}\n${c.subject}${c.deliveryStatus === 'Logged' ? '\n(development: email logged, not sent)' : ''}` : c.body}</p>
                  </div>
                ))}
              </div></div></details>
          )}

          <details className="sec" open><summary><Icon name="chat" />Activity & Comments<Icon name="chev" className="chev" /></summary>
            <div className="body">
              <div className="log">
                {activity.map((a) => (
                  <div key={`${a.at}|${a.title}|${a.who}`} className={`log-i ${a.k}`}><span className="dot" /><div><b>{a.title}</b><small>{fmtTS(a.at)}<br />{a.who}</small></div><p>{a.text}</p></div>
                ))}
              </div>
              {can('comment') && (
                <div className="stack" style={{ gap: 8, marginTop: 14 }}>
                  <label htmlFor="d-comment" className="small" style={{ fontWeight: 600 }}>Add a comment</label>
                  <textarea id="d-comment" className="input" maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Visible to everyone with access to this request" />
                  <div><button className="btn sm" disabled={!comment.trim()} onClick={async () => {
                    if (await act(() => api.post(`/requests/${r.id}/comments`, { text: comment }), 'Comment added')) setComment('');
                  }}><Icon name="chat" />Add comment</button></div>
                </div>
              )}
            </div></details>

          {can('withdraw') && (
            <div className="row small muted"><Icon name="info" /><span>{r.destinationType === DEST.INCOMING ? 'Only the submitting provider can withdraw this request.' : 'Only the requesting clinic can withdraw this request.'}</span>
              <button className="textlink danger" onClick={async () => {
                if (await confirm({ title: 'Withdraw this request?', body: 'The request will be closed as Withdrawn and the coordination team told that no action is needed. This cannot be undone.', ok: 'Withdraw request', tone: 'danger' })) {
                  void act(() => api.post(`/requests/${r.id}/withdraw`, { rowVersion: r.rowVersion }), 'Request withdrawn');
                }
              }}>Withdraw request</button></div>
          )}
        </div>

        <aside className="panel"><div className="card"><div className="pad">
          {panels.map((p, i) => <div key={p.key}>{i > 0 && <hr style={{ border: 0, borderTop: '1px solid var(--line)', margin: '4px 0 14px' }} />}{p}</div>)}
          {showWaiting && <>{panels.length > 0 && <hr style={{ border: 0, borderTop: '1px solid var(--line)', margin: '4px 0' }} />}
            <h2>What happens next</h2><div className="waiting"><Icon name="info" /><span>{r.waitingOn}</span></div></>}
        </div></div></aside>
      </div>
      <div className="foot-note"><Icon name="shield" />{h.isProvider ? 'You can see requests sent to your facility and requests your facility submitted. You can reply, attach documents, comment, and download the confirmation letter after Coordination Team – Internal sends it.' : 'Facilities with portal access can reply in the portal and submit requests to network clinics. Other providers stay on email. MOH and MOD do not access the portal.'}</div>
    </>
  );
}
function RequestHeader({ h, r, facility }) {
  return (
    <>
      <div className="crumbs"><Link className="textlink" to="/">{h.isClinicStaff ? t('nav.myRequests') : t('nav.workQueue')}</Link><span>/</span><span className="mono">{r.requestNumber}</span></div>
      <div className="detail-head">
        <div>
          <div className="row" style={{ gap: 12 }}><h1>Request <span className="mono" style={{ fontSize: '.95em' }}>{r.requestNumber}</span></h1>{r.destinationType && <DestChip type={r.destinationType} />}</div>
          <div className="meta"><span>{r.patientName || 'Patient not set'}</span><span>MRN {r.mrn ? `***${String(r.mrn).slice(-4)}` : '—'}</span><span>{r.requestingFacilityName} → {facility}</span></div>
        </div>
        <div className="st">
          <StatusPill status={r.status} />
          {r.pending && (
            <span className="row small" style={{ gap: 6, color: r.pending.overdue ? 'var(--bad-fg)' : 'var(--pend-fg)' }}>
              <Icon name="clock" /><b>{r.pending.days} day{r.pending.days === 1 ? '' : 's'}</b> {r.pending.kind === 'completion' ? 'since confirmation' : 'pending'}{r.pending.overdue ? ` · over the ${r.pending.target}-day target` : ''}
            </span>
          )}
        </div>
      </div>
    </>
  );
}

function actionPanels({ r, can, nav, confirm, toast, act, waitText, load }) {
  const panels = [];
  if (can('attachDocument')) panels.push(<ProviderAttach key="attach" r={r} toast={toast} load={load} />);
  if (can('editDraft')) panels.push(<DraftPanel key="draft" r={r} nav={nav} confirm={confirm} toast={toast} />);
  if (can('dispatchToClinic') || can('returnForDocuments') || can('closeInbound')) panels.push(<DispatchPanel key="dispatch" r={r} act={act} confirm={confirm} can={can} />);
  if (can('sendConfirmation')) panels.push(<SendConfirmationPanel key="confirm" r={r} act={act} confirm={confirm} />);
  if (can('approve')) panels.push(<ClinicResponsePanel key="clinic" r={r} act={act} confirm={confirm} toast={toast} nav={nav} canPropose={can('proposeDates')} proposeBlocked={r.pendingActions.find((p) => p.action === 'proposeDates')?.reason} />);
  if (can('acceptProposedDates')) panels.push(<AnswerProposalPanel key="answer" r={r} act={act} confirm={confirm} canAskAgain={can('requestOtherDates')} askBlocked={r.pendingActions.find((p) => p.action === 'requestOtherDates')?.reason} />);
  if (can('sendToProvider')) panels.push(<SendPanel key="send" r={r} act={act} />);
  if (can('recordProviderApproved')) panels.push(<RecordPanel key="record" r={r} act={act} confirm={confirm} canPropose={can('recordProviderAlternative')} canResend={can('resendToProvider')} portalReply={!can('resendToProvider')} />);
  if (can('complete') || waitText) {
    panels.push(
      <div key="complete" className="stack" style={{ gap: 12 }}>
        <div><h2>Completion</h2><p className="hint">{can('complete') ? 'Mark the request as completed to close it.' : waitText}</p></div>
        <button className="btn brand block" disabled={!can('complete')} onClick={async () => {
          if (await confirm({ title: 'Mark as completed?', body: 'The request becomes read-only. Comments can still be added.', ok: 'Mark as completed', tone: 'brand' })) {
            void act(() => api.post(`/requests/${r.id}/complete`, { rowVersion: r.rowVersion }), 'Request completed');
          }
        }}><Icon name="flag" />Mark as completed</button>
      </div>,
    );
  }
  if (can('downloadLetter')) {
    panels.push(
      <div key="letter" className="stack" style={{ gap: 12 }}>
        <div><h2>Confirmation Letter</h2><p className="hint">Generated {fmtTS(r.letterGeneratedAt || r.confirmedAt)} when sessions were confirmed.</p></div>
        <a className="btn block" href={`/api/requests/${r.id}/letter.pdf?download=1`}><Icon name="dl" />Download confirmation letter</a>
      </div>,
    );
  }
  return panels;
}

const Frag = ({ k, v }) => <><dt>{k}</dt><dd>{v ?? '—'}</dd></>;

// ---------------------------------------------------------------- Draft
function DraftPanel({ r, nav, confirm, toast }) {
  const returned = r.status === 'ReturnedForDocuments';
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div><h2>{returned ? 'Documents needed' : 'Draft'}</h2><p className="hint">{returned ? 'Coordination Team – Internal asked for documents. Update the files and submit the request again.' : 'Only you can see and edit this draft until it is submitted.'}</p></div>
      <Link className="btn primary block" to={`/requests/${r.id}/edit`}><Icon name="edit" />{returned ? 'Update documents' : 'Continue editing'}</Link>
      {!returned && <button className="btn danger block" onClick={async () => {
        if (!(await confirm({ title: 'Discard this draft?', body: `Draft ${r.requestNumber} and its files will be deleted. This cannot be undone.`, ok: 'Discard draft', tone: 'danger' }))) return;
        try { await api.del(`/requests/${r.id}`); toast('Draft discarded'); nav('/'); } catch (error_) { toast(error_.message, 'bad'); }
      }}>Discard draft</button>}
    </div>
  );
}

function DispatchPanel({ r, act, confirm, can }) {
  const { user } = useAuth();
  const [facilities, setFacilities] = useState([]);
  const [clinicsLoaded, setClinicsLoaded] = useState(false);
  const [sel, setSel] = useState('');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState({});
  useEffect(() => {
    api.get('/reference/dispatch-clinics').then((list) => {
      setFacilities(list);
      setSel(list.some((f) => f.id === r.receivingFacilityId) ? r.receivingFacilityId : '');
      setClinicsLoaded(true);
    }).catch(() => setClinicsLoaded(true));
  }, [r.receivingFacilityId]);
  const noAssignedClinics = clinicsLoaded && !user?.coordinationSupervisor && facilities.length === 0;
  const send = async () => {
    if (!sel) return setErr({ facilityId: 'Choose the network clinic that will receive this request.' });
    if (!(await confirm({ title: 'Send to this clinic?', body: 'The clinic will see the request, the dates and the documents.', ok: 'Send to clinic', tone: 'brand' }))) return;
    try { await act(() => api.post(`/requests/${r.id}/dispatch-to-clinic`, { facilityId: sel, rowVersion: r.rowVersion }), 'Request sent to the clinic'); } catch (error_) { setErr(error_.fields || {}); }
  };
  const back = async () => {
    const e = validateReason(reason, 'reason'); if (e) return setErr({ reason: e });
    if (!(await confirm({ title: 'Return for documents?', body: 'The provider will be asked to update the documents and submit again.', ok: 'Return for documents', tone: 'brand' }))) return;
    try { await act(() => api.post(`/requests/${r.id}/return-for-documents`, { reason, rowVersion: r.rowVersion }), 'Returned for documents'); } catch (error_) { setErr(error_.fields || {}); }
  };
  const close = async () => {
    const e = validateReason(reason, 'reason'); if (e) return setErr({ reason: e });
    if (!(await confirm({ title: 'Close this request?', body: 'The provider will be told the request was not accepted.', ok: 'Close request', tone: 'danger' }))) return;
    try { await act(() => api.post(`/requests/${r.id}/close-inbound`, { reason, rowVersion: r.rowVersion }), 'Request closed'); } catch (error_) { setErr(error_.fields || {}); }
  };
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div><h2>Send to a clinic</h2><p className="hint">The provider asked for {r.destinationCity || 'a city'}. The provider named {r.receivingFacilityName || 'no preferred clinic'}. Choose one clinic you are allowed to send to.</p></div>
      {can('dispatchToClinic') && clinicsLoaded && (noAssignedClinics
        ? <p className="hint">No clinics are assigned to you. Ask IT to assign clinics before you send this request.</p>
        : <>
        <select className="select input" value={sel} onChange={(e) => { setSel(e.target.value); setErr({}); }} aria-label="Network clinic">
          <option value="">Choose clinic</option>
          {facilities.map((f) => <option key={f.id} value={f.id}>{f.city ? `${f.name} — ${f.city}` : f.name}</option>)}
        </select>
        <FieldError msg={err.facilityId} />
        <button className="btn brand block" onClick={send}><Icon name="send" />Send to clinic</button>
      </>)}
      <div>
        <label htmlFor="in-reason" className="small" style={{ fontWeight: 600 }}>Reason</label>
        <textarea id="in-reason" className="input" style={{ marginTop: 6 }} maxLength={REASON_MAX} value={reason} onChange={(e) => { setReason(e.target.value); setErr({}); }}
          placeholder="Required to return for documents or close — at least 10 characters." />
        <FieldError msg={err.reason} />
      </div>
      {can('returnForDocuments') && <button className="btn block" disabled={reason.trim().length < 10} onClick={back}>Return for documents</button>}
      {can('closeInbound') && <button className="btn danger block" disabled={reason.trim().length < 10} onClick={close}>Close request</button>}
    </div>
  );
}

function SendConfirmationPanel({ r, act, confirm }) {
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div><h2>Send confirmation</h2><p className="hint">The clinic approved{r.decision?.confirmedStart ? ` ${fmtRange(r.decision.confirmedStart, r.decision.confirmedEnd)}` : ''}. Check the dates and documents, then send the confirmation. The provider is not told until you send it.</p></div>
      <button className="btn brand block" onClick={async () => {
        if (!(await confirm({ title: 'Send the confirmation?', body: 'The request will be confirmed, the letter created, and the provider told.', ok: 'Send confirmation', tone: 'brand' }))) return;
        void act(() => api.post(`/requests/${r.id}/send-confirmation`, { rowVersion: r.rowVersion }), 'Confirmation sent');
      }}><Icon name="checkc" />Send confirmation</button>
    </div>
  );
}

// ---------------------------------------------------------------- Internal: receiving clinic
function ClinicResponsePanel({ r, act, confirm, toast, nav, canPropose, proposeBlocked }) {
  const [proposing, setProposing] = useState(false);
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState({});
  const approve = async () => {
    const e = validateConfirmedDates(r, start, end);
    if (e) return setErr({ confirmedDates: e });
    const inbound = r.destinationType === DEST.INCOMING;
    if (!(await confirm({ title: inbound ? 'Approve these sessions?' : 'Approve and confirm sessions?', body: inbound ? `Sessions ${fmtRange(start, end)} at ${r.receivingFacilityName} will be sent to Coordination Team – Internal to check. The provider is not told yet.` : `Sessions ${fmtRange(start, end)} at ${r.receivingFacilityName} will be confirmed, a confirmation letter generated and ${r.createdByName} notified.`, ok: 'Approve', tone: 'brand' }))) return;
    try { await act(() => api.post(`/requests/${r.id}/approve`, { confirmedStart: start, confirmedEnd: end, rowVersion: r.rowVersion }), inbound ? 'Approval sent to Internal' : 'Request approved and confirmed'); } catch (error_) { setErr(error_.fields); }
  };
  const reject = async () => {
    const e = validateReason(reason, 'rejection reason');
    if (e) return setErr({ reason: e });
    if (!(await confirm({ title: 'Reject this request?', body: r.destinationType === DEST.INCOMING ? 'The request will return to Coordination Team – Internal. The provider is not told unless Internal closes it.' : `The request will be closed as Rejected and ${r.createdByName} will see your reason. This cannot be undone.`, ok: 'Reject request', tone: 'danger' }))) return;
    try {
      const next = await api.post(`/requests/${r.id}/reject`, { reason, rowVersion: r.rowVersion });
      toast('Request rejected');
      if (next?.leftClinic) nav('/');
      else await act(async () => next, null);
    } catch (error_) { setErr(error_.fields); }
  };
  if (proposing) {
    return (
      <div className="stack" style={{ gap: 14 }}>
        <div><h2>Propose Other Dates</h2><p className="hint">Instead of rejecting, offer dates when {r.receivingFacilityName} can take the patient.</p></div>
        <ProposeDatesForm r={r} act={act} confirm={confirm} onCancel={() => setProposing(false)} />
      </div>
    );
  }
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div><h2>Clinic Response</h2><p className="hint">To be completed by {r.receivingFacilityName}.</p></div>
      <div>
        <label className="small" htmlFor="clinic-sessions" style={{ fontWeight: 600 }}>Confirmed session dates <span style={{ color: 'var(--bad-fg)' }}>*</span></label>
        <div style={{ marginTop: 6 }}><SessionsPicker id="clinic-sessions" r={r} start={start} end={end} invalid={!!err.confirmedDates} onChange={(v) => { setStart(v.start); setEnd(v.end); setErr({}); }} /></div>
        <p className="hint" style={{ marginTop: 4 }}>Requested: {fmtRange(r.travelStart, r.travelEnd)}. The calendar shades them.</p>
        <FieldError msg={err.confirmedDates} />
      </div>
      <button className="btn brand block" disabled={!start || !end} onClick={approve}><Icon name="checkc" />Approve (confirm sessions)</button>
      <div className="alt-box">
        <b className="small">Can't take these dates?</b>
        {canPropose
          ? <><span className="small muted">Offer up to {MAX_DATE_OPTIONS} other periods. The requester chooses one before anything is declined.</span>
            <button className="btn block" onClick={() => setProposing(true)}><Icon name="clock" />Propose other dates</button></>
          : <span className="small muted">{proposeBlocked || 'Proposing other dates isn’t available.'}</span>}
      </div>
      <div>
        <label htmlFor="cr-reason" className="small" style={{ fontWeight: 600 }}>Rejection reason</label>
        <textarea id="cr-reason" className="input" style={{ marginTop: 6 }} maxLength={REASON_MAX} value={reason} onChange={(e) => { setReason(e.target.value); setErr({}); }}
          placeholder="Required if rejecting — at least 10 characters. Shown to the requester." />
        <div className="counter"><span>Minimum 10 characters</span><span>{reason.length} / {REASON_MAX}</span></div>
        <FieldError msg={err.reason} />
      </div>
      <button className="btn danger block" disabled={reason.trim().length < 10} onClick={reject}><Icon name="x" />Reject request</button>
    </div>
  );
}

// ---------------------------------------------------------------- External: send to provider
function SendPanel({ r, act }) {
  const [facilities, setFacilities] = useState([]);
  const [sel, setSel] = useState(r.receivingFacilityId || (r.freeTextFacility ? '__free' : ''));
  const [email, setEmail] = useState('');
  const [preview, setPreview] = useState(null);
  const [err, setErr] = useState({});
  useEffect(() => { api.get(`/reference/facilities${qs({ destinationType: r.destinationType })}`).then(setFacilities).catch(() => {}); }, [r.destinationType]);
  const f = facilities.find((x) => x.id === sel);
  const ready = sel && (sel !== '__free' || isEmail(email));
  const body = () => (sel === '__free' ? { recipientEmail: email } : { facilityId: sel });
  const openPreview = async () => {
    try { setPreview(await api.get(`/requests/${r.id}/provider-email${qs(body())}`)); } catch (error_) { setErr(error_.fields || {}); }
  };
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div><h2>Send to Provider</h2><p className="hint">Confirm or change the provider, then send everything in one email.</p></div>
      <div>
        <label htmlFor="prov-sel" className="small" style={{ fontWeight: 600 }}>Provider <span style={{ color: 'var(--bad-fg)' }}>*</span></label>
        <select id="prov-sel" className="select input" style={{ marginTop: 6 }} value={sel} onChange={(e) => { setSel(e.target.value); setErr({}); }}>
          <option value="">Choose provider</option>
          {facilities.map((x) => <option key={x.id} value={x.id}>{x.name}{x.id === r.receivingFacilityId ? ' (requested)' : ''}</option>)}
          {r.freeTextFacility && <option value="__free">{r.freeTextFacility} (requested, not listed)</option>}
        </select>
        <FieldError msg={err.facilityId} />
      </div>
      {f && <div className="recip"><span className="row small" style={{ gap: 6, color: 'var(--good-fg)' }}><Icon name="checkc" />{f.allowPortalAccess ? 'This facility answers in the portal' : 'Provider contact configured'}</span><b>{f.allowPortalAccess ? 'Clinical files stay in the portal' : f.email}</b>{!f.allowPortalAccess && f.cc && <span className="muted">CC: {f.cc}</span>}</div>}
      {sel === '__free' && (
        <div><label htmlFor="prov-email" className="small" style={{ fontWeight: 600 }}>Recipient email <span style={{ color: 'var(--bad-fg)' }}>*</span></label>
          <input id="prov-email" type="email" className="input" style={{ marginTop: 6 }} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@facility.com" />
          <p className="hint" style={{ marginTop: 4 }}>This facility isn’t in the list. Ask IT to add it after sending.</p><FieldError msg={err.recipientEmail} /></div>
      )}
      {!f?.allowPortalAccess && <div className="checklist"><span className="small" style={{ fontWeight: 600 }}>Attachments included</span>
        {r.documents.filter((d) => d.type !== 'ProviderReply').map((d) => <div key={d.id}><span className="ok"><Icon name="checkc" /></span>{DOC_TYPES[d.type]?.label}</div>)}</div>}
      <button className="btn primary block" disabled={!ready} onClick={f?.allowPortalAccess ? async () => {
        const ok = await act(() => api.post(`/requests/${r.id}/send-to-provider`, { ...body(), rowVersion: r.rowVersion }), 'Request sent to the provider portal');
        return ok;
      } : openPreview}><Icon name="send" />Send to Provider</button>
      {preview && (
        <Modal title="Review email to provider" wide onClose={() => setPreview(null)}
          footer={<><button className="btn" onClick={() => setPreview(null)}>Cancel</button>
            <button className="btn primary" onClick={async () => {
              const ok = await act(() => api.post(`/requests/${r.id}/send-to-provider`, { ...body(), rowVersion: r.rowVersion }), 'Email sent to provider').catch((error_) => { setErr(error_.fields || {}); return false; });
              if (ok !== undefined) setPreview(null);
            }}><Icon name="send" />Send email</button></>}>
          <div className="banner warn" style={{ margin: 0 }}><Icon name="alert" /><span>External providers don’t have portal access. This email is sent outside the portal.</span></div>
          <div className="email">
            <dl className="hdr"><dt>To</dt><dd>{preview.to}</dd>{preview.cc && <><dt>CC</dt><dd>{preview.cc}</dd></>}<dt>Subject</dt><dd><b>{preview.subject}</b></dd></dl>
            <pre>{preview.body}</pre>
          </div>
          <div><span className="small" style={{ fontWeight: 600 }}>Attachments ({preview.attachments.length})</span>
            <div className="checklist" style={{ marginTop: 6 }}>{preview.attachments.map((a) => <div key={a.fileName}><Icon name="pdf" />{a.fileName} <span className="muted">· {fmtSize(a.size)}</span></div>)}</div></div>
        </Modal>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- External: record provider reply
function RecordPanel({ r, act, confirm, canPropose, canResend, portalReply }) {
  const [outcome, setOutcome] = useState('Approved');
  const [options, setOptions] = useState([blankOption()]);
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [notes, setNotes] = useState('');
  const [reason, setReason] = useState('');
  const [file, setFile] = useState(null);
  const [err, setErr] = useState({});
  const ready = providerReplyReady({ outcome, options, start, end, reason });
  const save = () => saveProviderReply({ r, outcome, options, start, end, notes, reason, file, confirm, act, setErr });
  return (
    <div className="stack" style={{ gap: 14 }}>
      <RecordPanelHeading portalReply={portalReply} />
      <OutcomePicker outcome={outcome} canPropose={canPropose} setOutcome={setOutcome} setErr={setErr} />
      <OutcomeBranch outcome={outcome} r={r} options={options} setOptions={setOptions} setErr={setErr} err={err} notes={notes} setNotes={setNotes} start={start} end={end} setStart={setStart} setEnd={setEnd} reason={reason} setReason={setReason} />
      <ReplyAttachmentField file={file} setFile={setFile} err={err} setErr={setErr} />
      {outcome === 'Alternative' && !ready && <p className="hint" style={{ margin: 0 }}>Choose the first and last day and the treatment days for each option before sending.</p>}
      <SaveReplyButton outcome={outcome} ready={ready} save={save} />
      {canResend && <ResendProviderButton r={r} act={act} />}
    </div>
  );
}

function providerReplyReady({ outcome, options, start, end, reason }) {
  if (outcome === 'Approved') return Boolean(start && end);
  if (outcome === 'Alternative') {
    const offered = options.filter((o) => o.start || o.end || o.note || o.sessionPlan?.length);
    return offered.length > 0 && offered.every((o) => o.start && o.end && o.sessionPlan?.length);
  }
  return reason.trim().length >= 10;
}

function OutcomePicker({ outcome, canPropose, setOutcome, setErr }) {
  const choices = [['Approved', 'Approved'], ...(canPropose ? [['Alternative', 'Other dates']] : []), ['Declined', 'Declined']];
  return (
    <div className="seg" role="radiogroup">
      {choices.map(([o, l]) => <label key={o}><input type="radio" name="resp" checked={outcome === o} onChange={() => { setOutcome(o); setErr({}); }} />{l}</label>)}
    </div>
  );
}

function OutcomeBranch({ outcome, r, options, setOptions, setErr, err, notes, setNotes, start, end, setStart, setEnd, reason, setReason }) {
  if (outcome === 'Alternative') return <OtherDatesBranch r={r} options={options} setOptions={setOptions} setErr={setErr} err={err} notes={notes} setNotes={setNotes} />;
  if (outcome === 'Approved') return <ApprovedBranch r={r} start={start} end={end} notes={notes} err={err} setStart={setStart} setEnd={setEnd} setNotes={setNotes} setErr={setErr} />;
  return <DeclinedBranch reason={reason} setReason={setReason} err={err} />;
}

function ProviderAttach({ r, toast, load }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div>
        <h2>Attach a document</h2>
        <p className="hint">Add a file to this request at any time, including after confirmation. PDF, JPG, PNG or EML, up to 10 MB.</p>
      </div>
      <label className="btn primary block" htmlFor="provider-attach"><Icon name="clip" />{busy ? 'Uploading…' : 'Choose file'}</label>
      <input type="file" id="provider-attach" hidden accept=".pdf,.jpg,.jpeg,.png,.eml" disabled={busy} onChange={async (e) => {
        const f = e.target.files[0]; e.target.value = '';
        if (!f) return;
        const m = validateFile('OtherApproved', f.name, f.size);
        if (m) { setErr(m); return; }
        setErr('');
        setBusy(true);
        try {
          const form = new FormData();
          form.append('file', f);
          await api.upload(`/requests/${r.id}/documents`, form);
          toast('Document attached');
          await load();
        } catch (error_) {
          toast(error_.message, 'bad');
        } finally {
          setBusy(false);
        }
      }} />
      <FieldError msg={err} />
    </div>
  );
}

function ReplyAttachmentField({ file, setFile, err, setErr }) {
  return (
    <div><span className="small" style={{ fontWeight: 600 }}>Provider reply attachment</span>
      {file ? (
        <div className="up-file" style={{ marginTop: 6 }}><Icon name="doc" /><span><b>{file.name}</b><small>{fmtSize(file.size)}</small></span><button onClick={() => setFile(null)} aria-label="Remove"><Icon name="x" /></button></div>
      ) : (
        <div className="row" style={{ marginTop: 6 }}><label className="btn sm" htmlFor="file-reply"><Icon name="clip" />Attach reply</label>
          <input type="file" id="file-reply" hidden accept=".pdf,.jpg,.jpeg,.png,.eml" onChange={(e) => {
            const f = e.target.files[0]; e.target.value = '';
            if (!f) return; const m = validateFile('ProviderReply', f.name, f.size); if (m) setErr({ replyFile: m }); else { setFile(f); setErr({}); }
          }} /></div>
      )}
      <FieldError msg={err.replyFile} />
    </div>
  );
}

function saveReplyLook(outcome) {
  if (outcome === 'Declined') return { tone: 'danger', icon: 'x', label: 'Save declined response' };
  if (outcome === 'Alternative') return { tone: 'primary', icon: 'clock', label: 'Send other dates to requester' };
  return { tone: 'brand', icon: 'checkc', label: 'Save approved response' };
}

function SaveReplyButton({ outcome, ready, save }) {
  const look = saveReplyLook(outcome);
  return (
    <button className={`btn ${look.tone} block`} disabled={!ready} onClick={save}>
      <Icon name={look.icon} />{look.label}
    </button>
  );
}

function RecordPanelHeading({ portalReply }) {
  return (
    <div>
      <h2>{portalReply ? 'Reply to this request' : 'Record Provider Response'}</h2>
      <p className="hint">{portalReply ? 'Approve, decline, or propose other dates. You can attach a reply file.' : 'Use this when the provider’s email reply arrives. It updates this request; it never creates a new one.'}</p>
    </div>
  );
}

function ResendProviderButton({ r, act }) {
  return (
    <button className="btn ghost sm" onClick={() => { void act(() => api.post(`/requests/${r.id}/resend-to-provider`, { rowVersion: r.rowVersion }), r.selectedFacilityPortalAccess ? 'Reminder sent to the provider' : 'Email resent'); }}>
      <Icon name="send" />{r.selectedFacilityPortalAccess ? 'Remind the provider' : 'Resend email to provider'}
    </button>
  );
}

function providerReplyError({ r, outcome, options, start, end, reason }) {
  if (outcome === 'Alternative') {
    const oe = validateDateOptions(options, todayIso(), { max: MAX_DATE_OPTIONS });
    return Object.keys(oe).length ? oe : null;
  }
  if (outcome === 'Approved') {
    const e = validateConfirmedDates(r, start, end);
    return e ? { confirmedDates: e } : null;
  }
  const e = validateReason(reason, 'decline reason');
  return e ? { reason: e } : null;
}

function providerReplyForm({ r, outcome, options, start, end, notes, reason, file }) {
  const form = new FormData();
  form.append('outcome', outcome);
  form.append('rowVersion', String(r.rowVersion));
  if (outcome === 'Approved') { form.append('confirmedStart', start); form.append('confirmedEnd', end); form.append('notes', notes); }
  else if (outcome === 'Alternative') { form.append('options', JSON.stringify(options)); form.append('notes', notes); }
  else form.append('reason', reason);
  if (file) form.append('replyFile', file);
  return form;
}

function providerReplyDone(outcome) {
  if (outcome === 'Approved') return 'Provider approval recorded';
  if (outcome === 'Alternative') return 'Other dates sent to the requester';
  return 'Provider decline recorded';
}

async function saveProviderReply(args) {
  const { r, outcome, confirm, act, setErr } = args;
  const fields = providerReplyError(args);
  if (fields) { setErr(fields); return; }
  const ok = await confirm(providerReplyConfirm(r, outcome, args.start, args.end));
  if (!ok) return;
  try {
    await act(() => api.upload(`/requests/${r.id}/provider-response`, providerReplyForm(args)), providerReplyDone(outcome));
  } catch (error_) {
    setErr(error_.fields || {});
  }
}

function providerReplyConfirm(r, outcome, start, end) {
  if (outcome === 'Alternative') {
    return { title: 'Save the provider’s other dates?', body: `${r.createdByName} will be asked to accept one option or ask for other dates.`, ok: 'Save other dates', tone: 'brand' };
  }
  if (outcome === 'Approved') {
    return { title: 'Save approved response?', body: `The request will be set to Confirmed for ${fmtRange(start, end)}, a confirmation letter generated and ${r.createdByName} notified.`, ok: 'Save approved response', tone: 'brand' };
  }
  return { title: 'Save declined response?', body: `The request will be closed as Rejected and ${r.createdByName} notified so they can rebook.`, ok: 'Save declined response', tone: 'danger' };
}

function OtherDatesBranch({ r, options, setOptions, setErr, err, notes, setNotes }) {
  return (
    <>
      <p className="hint" style={{ margin: 0 }}>The provider can't take {fmtRange(r.travelStart, r.travelEnd)} but offered other dates. Enter them; the requester chooses.</p>
      <DateOptionsEditor options={options} setOptions={(o) => { setOptions(o); setErr({}); }} err={err} minDate={todayIso()} reference={{ start: r.travelStart, end: r.travelEnd, label: 'Requested' }} />
      <div><label htmlFor="rp-notes-alt" className="small" style={{ fontWeight: 600 }}>Notes from the provider</label>
        <textarea id="rp-notes-alt" className="input" style={{ marginTop: 6, minHeight: 64 }} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Morning shifts only" /></div>
    </>
  );
}

function ApprovedBranch({ r, start, end, notes, err, setStart, setEnd, setNotes, setErr }) {
  return (
    <>
      <div><label className="small" htmlFor="provider-sessions" style={{ fontWeight: 600 }}>Confirmed session dates <span style={{ color: 'var(--bad-fg)' }}>*</span></label>
        <div style={{ marginTop: 6 }}><SessionsPicker id="provider-sessions" r={r} start={start} end={end} invalid={!!err.confirmedDates} onChange={(v) => { setStart(v.start); setEnd(v.end); setErr({}); }} /></div>
        <p className="hint" style={{ marginTop: 4 }}>Requested: {fmtRange(r.travelStart, r.travelEnd)}</p><FieldError msg={err.confirmedDates} /></div>
      <div><label htmlFor="rp-notes" className="small" style={{ fontWeight: 600 }}>Notes from the provider</label>
        <textarea id="rp-notes" className="input" style={{ marginTop: 6, minHeight: 70 }} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. arrive 30 minutes before the first session" /></div>
    </>
  );
}

function DeclinedBranch({ reason, setReason, err }) {
  return (
    <div><label htmlFor="rp-reason" className="small" style={{ fontWeight: 600 }}>Decline reason <span style={{ color: 'var(--bad-fg)' }}>*</span></label>
      <textarea id="rp-reason" className="input" style={{ marginTop: 6 }} maxLength={REASON_MAX} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason given in the provider’s reply — at least 10 characters" />
      <div className="counter"><span>Minimum 10 characters</span><span>{reason.length} / {REASON_MAX}</span></div><FieldError msg={err.reason} /></div>
  );
}

// ---------------------------------------------------------------- Other dates (instead of declining)
const blankOption = () => ({ localId: crypto.randomUUID(), start: '', end: '', sessions: '', note: '', sessionPlan: [] });
function OptionDays({ plan }) {
  if (!plan?.length) return null;
  return <ul className="plan-list">{plan.map((x) => <li key={x.date}>{shortDay(x.date)} — <b>{shiftLabel(x.shift)}</b></li>)}</ul>;
}
const OUTCOME_TEXT = { Open: 'Waiting for the requesting clinic', Accepted: 'Accepted', OtherDatesRequested: 'Other dates requested', Withdrawn: 'Request withdrawn' };

/** Up to 3 date ranges with optional sessions and note. */
function DateOptionsEditor({ options, setOptions, err, minDate, reference }) {
  const set = (i, k, v) => setOptions(options.map((o, j) => (j === i ? { ...o, [k]: v } : o)));
  return (
    <div className="stack" style={{ gap: 10 }}>
      {options.map((o, i) => (
        <div key={o.localId} className="opt-edit">
          <div className="spread"><b className="small">Option {i + 1}</b>
            {options.length > 1 && <button type="button" className="textlink danger small" onClick={() => setOptions(options.filter((_, j) => j !== i))}>Remove</button>}</div>
          <DateRangePicker ariaLabel={`Option ${i + 1} dates`} placeholder="Choose first and last session" months={1} min={minDate} start={o.start} end={o.end}
            reference={reference} invalid={!!err[`option${i + 1}`] && !(o.start && o.end)} clearable={false}
            onChange={(v) => setOptions(options.map((x, j) => (j === i ? { ...x, start: v.start, end: v.end, sessionPlan: (x.sessionPlan || []).filter((d) => d.date >= v.start && d.date <= v.end) } : x)))} />
          {o.start && o.end
            ? <TreatmentDaysPicker compact idPrefix={`opt${i}-`} start={o.start} end={o.end} min={minDate} value={o.sessionPlan || []} invalid={!!err[`option${i + 1}`]} onChange={(plan) => set(i, 'sessionPlan', plan)} />
            : <p className="small muted" style={{ margin: '8px 0 0' }}>Choose the first and last day. The calendar of treatment days then appears here.</p>}
          <input className="input" maxLength={300} aria-label={`Option ${i + 1} note`} placeholder="Note, e.g. evening shift" value={o.note} onChange={(e) => set(i, 'note', e.target.value)} />
          <FieldError msg={err[`option${i + 1}`]} />
        </div>
      ))}
      {options.length < MAX_DATE_OPTIONS && <button type="button" className="btn sm" onClick={() => setOptions([...options, blankOption()])}><Icon name="plus" />Add another option</button>}
      <FieldError msg={err.options} />
    </div>
  );
}

const todayIso = () => new Date().toISOString().slice(0, 10);

/** Receiving clinic (Internal): propose other dates instead of rejecting. */
function ProposeDatesForm({ r, act, confirm, onCancel }) {
  const [options, setOptions] = useState([blankOption()]);
  const [message, setMessage] = useState('');
  const [err, setErr] = useState({});
  const send = async () => {
    const e = validateDateOptions(options, todayIso(), { max: MAX_DATE_OPTIONS });
    setErr(e); if (Object.keys(e).length) return;
    if (!(await confirm({ title: 'Send these dates to the requester?', body: `${r.createdByName} at ${r.requestingFacilityName} will be asked to accept one option or ask for other dates. The request waits for their answer.`, ok: 'Propose dates', tone: 'brand' }))) return;
    try { await act(() => api.post(`/requests/${r.id}/propose-dates`, { options, message, rowVersion: r.rowVersion }), 'Other dates proposed'); } catch (error_) { setErr(error_.fields || {}); }
  };
  return (
    <div className="stack" style={{ gap: 12 }}>
      <p className="hint" style={{ margin: 0 }}>Requested: <b>{fmtRange(r.travelStart, r.travelEnd)}</b>, {r.sessionsRequired} sessions. Offer up to {MAX_DATE_OPTIONS} periods you can take the patient.</p>
      <DateOptionsEditor options={options} setOptions={(o) => { setOptions(o); setErr({}); }} err={err} minDate={todayIso()} reference={{ start: r.travelStart, end: r.travelEnd, label: 'Requested' }} />
      <div><label htmlFor="pd-msg" className="small" style={{ fontWeight: 600 }}>Message to the requester</label>
        <textarea id="pd-msg" className="input" style={{ marginTop: 6, minHeight: 64 }} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="e.g. We are fully booked that week; these slots are free." /></div>
      <div className="row" style={{ gap: 8 }}>
        <button className="btn brand" onClick={send}><Icon name="send" />Propose dates</button>
        <button className="btn ghost" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

/** One round of proposed dates, read-only. */
function ProposalCard({ p }) {
  return (
    <div className="prop-card">
      <div className="spread" style={{ alignItems: 'flex-start' }}>
        <div><b>Round {p.round}: {p.source === 'ExternalProvider' ? 'provider' : 'receiving clinic'}</b>
          <div className="small muted">{fmtTS(p.proposedAt)} · {p.proposedBy}</div></div>
        <span className={`pill ${p.outcome === 'Accepted' ? 't-good' : p.outcome === 'Open' ? 't-pending' : 't-muted'}`}>{OUTCOME_TEXT[p.outcome]}</span>
      </div>
      {p.message && <p className="small" style={{ margin: '8px 0 0', whiteSpace: 'pre-line' }}>{p.message}</p>}
      <ul className="opt-list">{p.options.map((o) => (
        <li key={o.id} className={p.acceptedOptionId === o.id ? 'on' : ''}>
          <span className="opt-no">{p.acceptedOptionId === o.id ? <Icon name="check" size={12} /> : o.no}</span>
          <span><b>{fmtRange(o.start, o.end)}</b>{o.sessionPlan?.length ? <span className="muted"> · {o.sessionPlan.length} sessions</span> : o.sessions ? <span className="muted"> · {o.sessions} sessions</span> : null}{o.note ? <span className="muted"> · {o.note}</span> : null}<OptionDays plan={o.sessionPlan} /></span>
        </li>))}</ul>
      {p.responseNote && p.outcome !== 'Open' && <p className="small muted" style={{ margin: '8px 0 0' }}>{p.respondedBy}: {p.responseNote}</p>}
    </div>
  );
}

/** Requesting clinic: accept one option, or ask for other dates. */
function AnswerProposalPanel({ r, act, confirm, canAskAgain, askBlocked }) {
  const p = (r.proposals || []).find((x) => x.outcome === 'Open');
  const [choice, setChoice] = useState('');
  const [covered, setCovered] = useState(false);
  const [file, setFile] = useState(null);
  const [mode, setMode] = useState('accept');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState({});
  if (!p) return null;
  const opt = p.options.find((o) => o.id === choice);
  const accept = async () => {
    if (!opt) return setErr({ optionId: 'Choose one of the options.' });
    const inbound = r.destinationType === DEST.INCOMING;
    if (!inbound && !covered && !file) return setErr({ approvals: 'Confirm the approval covers the new dates, or attach an updated MOH approval.' });
    const acceptBody = inbound
      ? 'The travel dates will be updated. Coordination Team – Internal will check and send the confirmation. The request is not confirmed yet.'
      : `The request will be confirmed for these dates, the travel dates updated and a confirmation letter generated.${r.destinationType !== 'Internal' ? ' The coordination team will let the provider know.' : ''}`;
    if (!(await confirm({ title: `Accept ${fmtRange(opt.start, opt.end)}?`, body: acceptBody, ok: inbound ? 'Accept dates' : 'Accept and confirm', tone: 'brand' }))) return;
    const form = new FormData();
    form.append('optionId', opt.id); form.append('approvalsConfirmed', String(covered)); form.append('rowVersion', String(r.rowVersion));
    if (file) form.append('approvalFile', file);
    try { await act(() => api.upload(`/requests/${r.id}/accept-proposed-dates`, form), r.destinationType === DEST.INCOMING ? 'Dates accepted. Waiting for Internal to send the confirmation' : 'Dates accepted. Request confirmed'); } catch (error_) { setErr(error_.fields || {}); }
  };
  const askAgain = async () => {
    const e = validateReason(reason, 'reason'); if (e) return setErr({ reason: e });
    if (!(await confirm({ title: 'Ask for other dates?', body: r.destinationType === 'Internal' ? `${r.receivingFacilityName} will be asked to propose other dates, approve or reject.` : 'The coordination team will contact the provider again.', ok: 'Ask for other dates', tone: 'brand' }))) return;
    try { await act(() => api.post(`/requests/${r.id}/request-other-dates`, { reason, rowVersion: r.rowVersion }), 'Other dates requested'); } catch (error_) { setErr(error_.fields || {}); }
  };
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div><h2>Other Dates Proposed</h2>
        <p className="hint">{p.source === 'ExternalProvider' ? (r.selectedFacilityName || r.freeTextFacility || 'The provider') : r.receivingFacilityName} can't take {fmtRange(r.travelStart, r.travelEnd)}. Choose one option, or ask for other dates.</p></div>
      {p.message && <div className="waiting"><Icon name="chat" /><span style={{ whiteSpace: 'pre-line' }}>{p.message}</span></div>}
      <div className="seg" role="radiogroup">
        {[['accept', 'Accept a date'], ['again', 'None work']].map(([k, l]) => <label key={k}><input type="radio" name="ans" checked={mode === k} onChange={() => { setMode(k); setErr({}); }} />{l}</label>)}
      </div>
      {mode === 'accept' ? (
        <>
          <div className="stack" style={{ gap: 8 }} role="radiogroup" aria-label="Proposed options">
            {p.options.map((o) => (
              <label key={o.id} className={`opt-pick ${choice === o.id ? 'on' : ''}`}>
                <input type="radio" name="opt" checked={choice === o.id} onChange={() => { setChoice(o.id); setErr({}); }} />
                <span><b>{fmtRange(o.start, o.end)}</b><small>{daysBetween(o.start, o.end)} days{o.sessionPlan?.length ? ` · ${o.sessionPlan.length} sessions` : o.sessions ? ` · ${o.sessions} sessions` : ''}{o.note ? ` · ${o.note}` : ''}</small><OptionDays plan={o.sessionPlan} /></span>
              </label>))}
            <FieldError msg={err.optionId} />
          </div>
          {r.destinationType !== DEST.INCOMING && <label className="check-row small"><input type="checkbox" checked={covered} onChange={(e) => { setCovered(e.target.checked); setErr({}); }} /> The MOH (and MOD) approval covers these dates</label>}
          {r.destinationType !== DEST.INCOMING && <div><span className="small" style={{ fontWeight: 600 }}>Or attach an updated MOH approval</span>
            {file ? (
              <div className="up-file" style={{ marginTop: 6 }}><Icon name="doc" /><span><b>{file.name}</b><small>{fmtSize(file.size)}</small></span><button onClick={() => setFile(null)} aria-label="Remove"><Icon name="x" /></button></div>
            ) : (
              <div className="row" style={{ marginTop: 6 }}><label className="btn sm" htmlFor="file-approval"><Icon name="clip" />Attach approval</label>
                <input type="file" id="file-approval" hidden accept=".pdf,.jpg,.jpeg,.png,.eml" onChange={(e) => {
                  const f = e.target.files[0]; e.target.value = '';
                  if (!f) return; const m = validateFile('MOHApproval', f.name, f.size); if (m) setErr({ approvalFile: m }); else { setFile(f); setErr({}); }
                }} /></div>
            )}
            <FieldError msg={err.approvalFile || err.approvals} /></div>}
          <button className="btn brand block" disabled={!choice} onClick={accept}><Icon name="checkc" />{r.destinationType === DEST.INCOMING ? 'Accept these dates' : 'Accept and confirm'}</button>
        </>
      ) : canAskAgain ? (
        <>
          <div><label htmlFor="ao-reason" className="small" style={{ fontWeight: 600 }}>Why don't these dates work? <span style={{ color: 'var(--bad-fg)' }}>*</span></label>
            <textarea id="ao-reason" className="input" style={{ marginTop: 6 }} maxLength={REASON_MAX} value={reason} onChange={(e) => { setReason(e.target.value); setErr({}); }}
              placeholder="e.g. The patient's flights are fixed; could you offer 20–27 Nov?" />
            <div className="counter"><span>Minimum 10 characters</span><span>{reason.length} / {REASON_MAX}</span></div><FieldError msg={err.reason} /></div>
          <button className="btn primary block" disabled={reason.trim().length < 10} onClick={askAgain}><Icon name="send" />Ask for other dates</button>
          <p className="hint" style={{ margin: 0 }}>If the trip is no longer needed, withdraw the request instead (link below the details).</p>
        </>
      ) : <div className="waiting"><Icon name="info" /><span>{askBlocked || 'Asking for other dates isn’t available.'} You can still withdraw the request.</span></div>}
    </div>
  );
}

/** Confirmed sessions: limited to the requested dates ± the allowed tolerance, with the requested dates shaded. */
function SessionsPicker({ id, r, start, end, onChange, invalid }) {
  const tol = CONFIRMED_DATES_TOLERANCE_DAYS;
  const min = r.travelStart ? addDaysIso(r.travelStart, -tol) : undefined;
  const max = r.travelEnd ? addDaysIso(r.travelEnd, tol) : undefined;
  return (
    <DateRangePicker id={id} ariaLabel="Confirmed session dates" placeholder="Choose first and last session" months={1} sameDay
      start={start} end={end} min={min} max={max} invalid={invalid} onChange={onChange}
      reference={{ start: r.travelStart, end: r.travelEnd, label: 'Requested' }}
      presets={[{ label: 'Same as requested', start: r.travelStart, end: r.travelEnd }]} />
  );
}

function countryCodeLength(d) {
  const first = d[0];
  const two = d.slice(0, 2);
  if ('17'.includes(first)) return 1;
  if (first === '2') return ['20', '27'].includes(two) ? 2 : 3;
  if ('34'.includes(first)) return ['35', '37', '38', '42'].includes(two) ? 3 : 2;
  if (first === '5') return ['50', '59'].includes(two) ? 3 : 2;
  if (first === '6') return Number(two) <= 66 ? 2 : 3;
  if (first === '8') return ['81', '82', '84', '86'].includes(two) ? 2 : 3;
  if (first === '9') return ['90', '91', '92', '93', '94', '95', '98'].includes(two) ? 2 : 3;
  return 2;
}

/** +966501234567 → +966 50 123 4567; other countries: +CC then groups of 3 (country code length by ITU zone). */
function fmtPhone(v) {
  const s = String(v || '');
  const m = /^\+966(5\d)(\d{3})(\d{4})$/.exec(s);
  if (m) return `+966 ${m[1]} ${m[2]} ${m[3]}`;
  const d = s.replace(/^\+/, '');
  if (!/^\d{8,15}$/.test(d)) return s;
  const len = countryCodeLength(d);
  const rest = d.slice(len); const groups = [];
  for (let i = 0; i < rest.length;) { const left = rest.length - i; const n = left === 4 ? 4 : 3; groups.push(rest.slice(i, i + n)); i += n; }
  return `+${d.slice(0, len)} ${groups.join(' ')}`;
}
