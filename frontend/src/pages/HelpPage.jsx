import { StatusPill } from '../components/ui.jsx';
import { hasContact } from '@domain/branding.js';
import { useBranding } from '../branding.jsx';
import { ContactList } from '../components/Brand.jsx';
import { STATUS_ORDER } from '@domain/constants.js';

const MEANING = {
  Draft: 'Saved but not submitted. Only the creator can see it.',
  PendingInternalDispatch: 'A provider submitted this request. Coordination Team – Internal sends it to a network clinic.',
  ReturnedForDocuments: 'Internal asked the provider to attach or replace documents, then submit again.',
  PendingClinicResponse: 'Waiting for the receiving clinic.',
  PendingProviderEmail: 'External request waiting for the coordination team to email the provider.',
  SentToProviderAwaitingResponse: 'Emailed to the provider; waiting for their reply.',
  AlternativeDatesProposed: 'The receiving clinic or provider offered other dates. The requester accepts one or asks for others.',
  PendingInternalConfirmation: 'Coordination Team – Internal checks the clinic approval and sends the confirmation to the provider.',
  Confirmed: 'Sessions confirmed. Confirmation letter available.',
  Completed: 'Travel finished and the request is closed.',
  Rejected: 'Not accepted. For a request a provider submitted, this is set only when Coordination Team – Internal closes it.',
  Withdrawn: 'Cancelled by the requesting clinic or the submitting provider.',
};

export default function HelpPage() {
  const brand = useBranding();
  return (
    <>
      <div className="page-head"><div><h1>Help & Support</h1><p>How requests move through the portal, and who does what.</p></div></div>
      <div className="help-grid">
        {brand.enabled && hasContact(brand.contact) && (
          <div className="card pad"><h3>Contact {brand.companyName}</h3>
            {brand.clinicName && <p className="muted small" style={{ marginTop: 2 }}>{brand.clinicName}</p>}
            <div style={{ marginTop: 12 }}><ContactList c={brand.contact} /></div></div>
        )}
        <div className="card pad"><h3>Creating a request</h3><ul>
          <li>Get MOH approval (and MOD approval if it applies) before you start.</li>
          <li>Use <b>New Request</b> and complete the four steps. Save as draft at any time.</li>
          <li>Files: PDF, JPG or PNG up to 10 MB. Approvals can also be EML.</li>
          <li>Drafts are visible only to you until submitted.</li></ul></div>
        <div className="card pad"><h3>Where a request goes</h3><ul>
          <li><b>Internal:</b> straight to the receiving network clinic, which approves or rejects in the portal.</li>
          <li><b>External KSA / International:</b> to the matching coordination team. If the facility has portal access, the coordinator sends the request in the portal. The provider can read the allowed attachments, attach documents from the panel on the request, reply and attach a reply file, comment, mark a confirmed request completed, and download the confirmation letter after confirmation. Otherwise the coordinator emails the provider and records the reply.</li>
          <li><b>Provider to a network clinic:</b> a facility with portal access can submit a request. Coordination Team – Internal sends it to one clinic assigned to them, in any city. A supervisor can send it to any active network clinic. The clinic approves the dates, shifts and documents. Internal then checks the approval and sends the confirmation. The provider is told only after that. After the patient finishes treatment, Clinic Staff at the receiving clinic mark the request completed.</li>
          <li>MOH and MOD have no portal accounts. A provider facility has accounts only when IT turns on Allow access to portal.</li></ul></div>
        <div className="card pad"><h3>Use the portal on a phone</h3><ul>
          <li><b>iPhone:</b> open the portal in Safari, tap Share, then Add to Home Screen. Open Holiday Dialysis from the new icon. Then go to Notifications and turn on phone notifications.</li>
          <li><b>Android:</b> open the portal in Chrome, tap the menu, then Install app or Add to Home screen. Open it from the icon and turn on phone notifications on the Notifications page.</li>
          <li>Phone notifications use the same text as this portal’s notification list. They do not include patient names or ID numbers.</li></ul></div>
        <div className="card pad"><h3>After a decision</h3><ul>
          <li>Confirmed requests get a confirmation letter you can download.</li>
          <li>A confirmed request can be marked completed at any time. For a request a provider submitted to a network clinic, Clinic Staff at the receiving clinic mark it completed. For other requests, the coordination team can do this. For an External KSA or International request sent to a facility with portal access, Provider Staff at that facility can also mark it completed. For an Internal request whose home clinic has no Internal coordinator, the receiving clinic marks it completed.</li>
          <li>You can withdraw a request any time before it is confirmed.</li>
          <li>If a request is rejected, submit a new one to rebook.</li></ul></div>
      </div>
      <div className="card pad" style={{ marginTop: 16 }}><h3 style={{ marginBottom: 14 }}>Status meanings</h3>
        <div className="status-defs">{STATUS_ORDER.map((s) => <Row key={s} s={s} />)}</div></div>
    </>
  );
}
const Row = ({ s }) => <><StatusPill status={s} /><span>{MEANING[s]}</span></>;
