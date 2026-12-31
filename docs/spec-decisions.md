# Spec decisions and open questions

The build follows *Holiday Dialysis Portal — Screen-by-Screen Functional Specification* (v5).
Where the spec was silent or contradicted itself, this file records what the code does, so the requirements workshop can
confirm or change it. Each item names where to change it.

## Contradictions and gaps resolved in code

| # | Spec says | What the code does | Change it in |
|---|---|---|---|
| 1 | Step 3 "Next" needs MOH, Medical Report **and ID Copy**, but no ID Copy upload field is defined | ID Copy is a required upload | `domain/constants.js` `DOC_TYPES`, `validation.js` `validateAttachmentsStep` |
| 2 | MOD approval "required only if MOD applies", but the MOD flag was removed from Step 2 | Checkbox "MOD approval applies to this patient" on Step 3 (`mod_applies` column) | `WizardPage.jsx`, `validation.js` |
| 3 | §7 says only the Coordination Team marks Completed; §11 matrix also gives it to Clinic Staff | Coordination team that owns the destination type. Internal is different on purpose: the owning Internal coordinator or an Internal supervisor when a coordinator is assigned; the receiving clinic when the home clinic has no Internal coordinator | `workflow.js` `RULES.complete`, `isCoordinatorFor` |
| 4 | Status "Pending Provider Email" is used in §6.4/§7 but missing from §3 diagram and §5 filter; "Withdrawn" also missing from the filter | Both are full statuses and appear in filters | `constants.js` `STATUS_ORDER` |
| 5 | Login screen has a password field; §13/§14 say Active Directory SSO and no password table | Dev sign-in now (pick a user); Entra ID SSO is the target (`AUTH_MODE=entra`) | `routes/auth.js`, `docs/next-steps.md` #1 |
| 6 | Confirmed session dates must "reasonably match" travel dates — no tolerance given | Within requested dates ± 2 days | `constants.js` `CONFIRMED_DATES_TOLERANCE_DAYS` |
| 7 | Withdraw notifies the Coordination Team only | Internal: Coordination – Internal **and** the receiving clinic; External: Coordination – International | `services/requests.js` `withdraw` |
| 8 | Dashboard date filter = travel start; Reports date filter unspecified | Reports filter by **submission** date (last 90 days default) | `services/reports.js` |
| 9 | One field for "National ID / Iqama / Passport" — a 9-digit value is ambiguous | ID-type selector next to the field; validation per type | `validation.js` `validateIdentifier` |
| 10 | "Save as Draft" must work with empty fields, but uploads need a stored request | Draft is saved when the user moves to Step 3 or uploads; Cancel on a draft created in this session deletes it | `WizardPage.jsx` |
| 11 | Excel/PDF export | CSV (opens in Excel, UTF-8 BOM) with masked identifiers; PDF export not built yet | `next-steps.md` #5 |
| 12 | Receiving clinic for Internal requests | Your own clinic is never offered; inactive facilities are hidden | `services/reference.js`, `requests.js` `checkFacilityForDraft` |
| 13 | Unlisted international facility | "Not listed — enter name" free text; coordination team types the recipient email when sending | `SendPanel` in `RequestDetailPage.jsx` |
| 14 | Patient master search | Searches patients registered at the user's own clinic(s) (Phase 1 local table; Phase 2 = d.care API) | `services/reference.js` |
| 16 | Which service sends email (§13.3) | IT configures the company SMTP server in Admin Settings → Email (SMTP): SSL/TLS, STARTTLS or relay; sender name/address, reply-to; test connection and test email; delivery log with retry | `services/emailSettings.js`, `EmailSettingsPage.jsx` |
| 17 | Login (§4): AD/SSO, account lockout after 5 attempts | All methods are **off until IT activates them** (nothing changes on install). Admin-configurable Microsoft (Entra ID) sign-in, directory (LDAP/AD) user name + password, and local passwords side by side; lockout N attempts / M minutes; optional auto-create users and role sync from groups; break-glass command | `services/authentication.js`, `AuthSettingsPage.jsx` |
| 21 | Patient contact numbers (not in spec) | Patient & Destination step: **Patient mobile** (required to submit), **Relative's mobile** and **Relative's name and relationship** (optional). Saudi numbers can be typed locally (05X…); others need the country code; stored as +country numbers, **encrypted** (pgcrypto) on the request, shown in full on the request detail to everyone who can open the request, not in lists or exports, and not in the provider email (can be added as a merge field later) | `domain/validation.js` (normalizeMobile), migration 010, `WizardPage.jsx` |
| 20 | Receiving clinic / provider can't take the requested dates (not in spec) | New status **Other Dates Proposed – Awaiting Requester**. Internal: the receiving clinic proposes 1–3 date options instead of rejecting. External: the coordination team records "Other dates" from the provider's reply. The requesting clinic accepts one option (request confirmed, travel dates updated, letter generated; must confirm the MOH/MOD approval covers the new dates or attach an updated MOH approval) or asks for other dates with a reason (back to the receiving clinic, or to the coordination team to contact the provider). Max 3 rounds; SLA stage 'Answer to Proposed Dates' (2 days). Withdraw still possible. External acceptance notifies the coordination team to tell the provider | `domain/workflow.js`, `services/requests.js` (proposeDates, acceptProposedDates, requestOtherDates), migration 009 |
| 19 | Which clinic a user acts for (spec: home clinic submits, receiving clinic confirms) | User name + password sign-in has a **Clinic** field. After the user name is entered, the list shows only the active clinics assigned to that account. Staff linked to several clinics must choose one; one clinic is picked automatically; coordination / IT (and an unknown user name) see an empty list and leave it empty. The session then covers that clinic only (lists, approvals, new requests). Microsoft and dev sign-in keep all of the person's clinics | `domain/auth.js` `resolveSignInClinic`, `services/users.js` `clinicsForSignIn`, `middleware/auth.js`, `LoginPage.jsx` |
| 18 | Company branding (not in spec) | Admin Settings → Branding: logo, company / clinic name, portal title, sign-in text, contact details on the sign-in page, header and Help. Off until IT switches it on | `services/branding.js`, `BrandingPage.jsx`, `components/Brand.jsx` |
| 15 | Manual patient entry | On submit, matched by MRN + home clinic; if the MRN exists with a different ID number the submit is refused (no silent duplicates — §13.3 "do not create a new patient automatically" spirit) | `requests.js` `resolveManualPatient` |
| 22 | Which coordinator owns a clinic (not in the original spec) | Each network clinic has at most one Coordination Team – Internal coordinator and one Coordination Team – International coordinator. One person may cover several clinics. Scope is the requesting (home) clinic. Internal requests go to the Internal owner; External KSA and International requests go to the International owner. A supervisor of that team sees every request of the team, and is notified only when the clinic has no active owner. IT Admin sets this on Admin Settings → Coordinator assignments | `domain/access.js`, `clinic_coordinator`, `clinic_internal_coordinator`, `AdminPage.jsx` |
| 23 | External providers had no portal accounts | IT can turn on **Allow access to portal** per External KSA branch or listed International facility. Provider Staff linked to that facility can see requests sent to them, read the allowed attachments, reply (approve, decline, other dates) with an optional reply file, comment, attach further documents, and download the confirmation letter after confirmation. Facilities without the option keep the email flow. The coordinator still sends the request and can still record a reply. Patient mobiles stay hidden from providers; lists stay masked; MRN is masked on the provider detail | `facility.allow_portal_access`, `user_provider_scope`, `domain/access.js`, `workflow.js`, migration 023 |
| 24 | Completion waited until travel ended | A confirmed request can be marked completed at any time. It stays a manual action by the same roles as before (see item 3). There is no automatic completion job. The Completion SLA, “Ready to complete”, and completion reminders now start at confirmation rather than after travel ends | `workflow.js` `RULES.complete`, `pendingInfo`, `jobs/reminders.js` |
| 25 | Portal providers could attach a file only with a reply | Provider Staff at the sent facility can attach documents at any point they can see the request, including after confirmation. Any document kind is stored as Other document. Files stay within the existing safe limits: PDF, JPG, PNG or EML, up to 10 MB. Upload goes through `runAction`, is audited, and is visible to the provider, the coordination team, and the requesting clinic that already sees attachments | `workflow.js` `RULES.attachDocument`, `requests.js` `uploadDocument` |

## Items the spec lists as "to confirm before build" (§13.3) — still open
- d.care APIs, identifiers and fields available in Saudi Arabia; snapshot vs on-demand retrieval.
- Which AD security groups map to each portal role; whether AD clinic attributes are reliable for scope.
- Owner and update frequency of the clinic / provider / branch / email reference lists.
- Which service sends provider email (Microsoft 365 SMTP, shared mailbox, Graph API).
- Retention periods; whether data may leave Saudi Arabia for international requests; write-back to d.care (default: none).
- Malware scanning service for uploads.

## Security posture (current)
- Server-side authorisation on every read and action (`domain/access.js`, `domain/workflow.js`); SQL-level row filter
  for lists; same 404 for "missing" and "not yours".
- Session: httpOnly SameSite=Lax cookie (JWT, 8 h); deactivation and role changes apply on the next request.
- CSRF: writes require `X-Requested-With: hdp`.
- Patient national identifiers encrypted (pgcrypto) with HMAC lookup hash; lists/exports/notifications show masked values.
  **Patient names are not yet encrypted** (spec §14.6) — see next-steps #4.
- Append-only audit trail + status history (DB triggers). Supabase REST API locked out with RLS (no policies).
- Documents in a private bucket; downloads stream through the API (permission-checked and audited).
- Not yet: malware scanning (files are marked `NotScanned`), rate limiting, Entra SSO, data-retention jobs.
