import { Icon } from './Icon.jsx';
import { fmtTS } from '../lib/format.js';

function decisionMilestone(r, find, internal, proposed) {
  const dec = find(['Confirmed', 'Rejected']);
  const approved = internal ? 'Clinic approved' : 'Provider approved';
  const agreed = dec?.action === 'acceptProposedDates' ? 'Other dates agreed' : approved;
  const declined = internal ? 'Clinic rejected' : 'Provider declined';
  const decidedLabel = dec?.to === 'Confirmed' ? agreed : declined;
  const response = internal ? 'Clinic response' : 'Provider response';
  const openLabel = r.status === 'AlternativeDatesProposed' ? 'Other dates proposed' : response;
  const label = dec ? decidedLabel : openLabel;
  const otherWait = internal ? 'Receiving clinic' : 'Provider';
  const wait = r.status === 'AlternativeDatesProposed' ? 'Requesting clinic' : otherWait;
  const askedOf = internal ? 'receiving clinic' : 'provider';
  const asked = `Waiting: ${askedOf} (other dates asked)`;
  const pending = proposed && !dec ? asked : undefined;
  const sub = r.status === 'AlternativeDatesProposed' ? 'Waiting: requesting clinic to choose' : pending;
  return { label, ev: dec, bad: dec?.to === 'Rejected', wait, sub };
}

/** Milestones derived from the append-only status history (spec §7 "Status timeline"). */
export function milestones(r) {
  const H = r.history || [];
  const find = (tos) => H.find((h) => tos.includes(h.to));
  const internal = r.destinationType === 'Internal';
  if (r.status === 'Draft') return [{ label: 'Draft', cur: true, sub: 'Not submitted' }];
  const ms = [{ label: 'Submitted', ev: find(['PendingClinicResponse', 'PendingProviderEmail']) }];
  if (!internal) ms.push({ label: 'Emailed to provider', ev: find(['SentToProviderAwaitingResponse']), wait: 'Coordination team' });
  const proposed = H.some((h) => h.to === 'AlternativeDatesProposed');
  const decision = decisionMilestone(r, find, internal, proposed);
  ms.push(decision);
  let completeWait = 'Coordination team';
  if (internal && !r.hasActiveInternalCoordinator) completeWait = 'Receiving clinic';
  else if (!internal && r.selectedFacilityPortalAccess) completeWait = 'Coordination team or provider';
  if (decision.ev?.to !== 'Rejected') ms.push({ label: 'Completed', ev: find(['Completed']), wait: completeWait });
  const wd = find(['Withdrawn']);
  if (wd) {
    const i = ms.findIndex((m) => !m.ev);
    const out = ms.slice(0, i < 0 ? ms.length : i);
    out.push({ label: 'Withdrawn', ev: wd, bad: true });
    return out;
  }
  const i = ms.findIndex((m) => !m.ev);
  if (i >= 0) ms[i].cur = true;
  return ms;
}

export function Timeline({ request }) {
  return (
    <ul className="tl">
      {milestones(request).map((m) => {
        const idle = m.cur ? 'cur' : '';
        const tone = m.ev ? 'done' : idle;
        const stepClass = m.bad ? 'bad' : tone;
        const mark = m.ev ? <Icon name="check" size={12} /> : null;
        const icon = m.bad ? <Icon name="x" size={12} /> : mark;
        const waiting = m.sub || `Waiting: ${m.wait || ''}`;
        const when = m.cur ? waiting : '';
        const detail = m.ev ? <>{fmtTS(m.ev.at).split(',')[0]}<br />{m.ev.byName}</> : when;
        return (
          <li key={m.label} className={`tl-s ${stepClass}`}>
            <span className="n">{icon}</span>
            <b>{m.label}</b>
            <small>{detail}</small>
          </li>
        );
      })}
    </ul>
  );
}
