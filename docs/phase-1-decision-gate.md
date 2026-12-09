# Phase 1 — Accounting decision gate

Version 2 (2026-12-09, business requirements update). Version 1 (2026-12-09). Decisions C-1…C-7 (`docs/15-open-questions.md`) mapped against the Phase 1 brief.
Detailed owner questionnaire: `docs/phase-1-questionnaire-gu.md`. The short list in §3 is the minimum needed now.

**Rule.** Nothing below that is marked "owner" or "CA" is assumed in code. Until it is answered, the capability is built as a mechanism, left switched off (policy key with no value), and the entry point is not shown.

## 1. Already confirmed by the owner (2026-12-09 brief)
- One contractor now; later a commercial multi-tenant SaaS. Strict tenant isolation now; no billing, plans or public sign-up in Phase 1.
- All four legal structures are supported as **product capability**. The actual structure is chosen per organization.
- GST-registered and non-GST businesses are both supported; GST is never enabled automatically. Tax settings are FY-specific and effective-dated. TDS is later.
- Labour (later phases): direct and thekedar; daily, hourly, piece-rate, monthly and contract wages.
- Business and personal books are separate. Personal spending never affects business P&L.
- Old business data will be migrated. The format is not assumed; nothing unverified is imported.

## 1a. Answer status (business requirements update, 2026-12-09)

The first contractor answered part of the questionnaire. The question identifiers Q1–Q10 are the rows of the matrix in §2 (the same numbering as §3); no remapping was needed.

| Q | Topic | Answer received | Status | Still open |
|---|---|---|---|---|
| Q1 | Legal structure | "Unknown" | **Unresolved** | The actual registered form. The wizard stores an explicit *Not decided yet* state; it is never read as proprietorship or partnership. |
| Q2 | Owners | "Multiple owners" | **Partially resolved** | Exact count, roles, legal ownership %, capital, profit and loss sharing, authorities, and the allocation policy. Multiple owners do **not** imply a partnership. |
| Q3 | GST | "Unknown" | **Unresolved** | Registration status, GSTIN, scheme. The wizard stores *Not decided yet*; it is never read as registered or unregistered. |
| Q4 | Accounting basis / revenue recognition | — | **Unresolved** | CA answer. |
| Q5 | Owner-paid business expenses | — | **Unresolved** | Reimbursable (payable) or capital. The owner-paid entry stays disabled. |
| Q6 | Financial year and cutover date | — | **Unresolved** | The April–March suggestion is shown as a suggestion only. |
| Q7 | Historical records | "Mixed sources" | **Partially resolved** | Which sources actually exist, their formats, years covered, and sample files. |
| Q8 | Opening balances | — | **Unresolved** | Source and responsible person. |
| Q9 | Labour settlement | — | **Unresolved** | Phase 4. |
| Q10 | Hosting, retention, key custody | — | **Unresolved** | Before Phase 2 staging. |

**No gate changed.** G1 (needs Q1 + Q2 + CA), G3 (Q5), G4 (Q3), G6 (Q6–Q8 + samples) all remain closed. Product support for a configurable option never closes a gate.
Consequences built into the product: a legal-form chart template cannot be created while the structure is *Not decided yet*; GST tax accounts cannot be created while GST is *Not decided yet*; stakeholders can be recorded as drafts with role *To be confirmed* before the structure is known (docs/stakeholder-model.md); historical sources can be registered and staged but not posted (docs/migration-foundation.md).

## 2. Decision matrix

Legend:
- **Kind:** P = confirmed product capability · O = organization-specific configuration · OW = needs business-owner confirmation · CA = needs Chartered Accountant confirmation.
- **When:** P1 = before the dependent Phase 1 item can be switched on · Pn = before a later phase · GL = before production launch.

| # | Decision (brief §4) | Ref | Kind | Needed | What Phase 1 builds meanwhile | What stays switched off |
|---|---|---|---|---|---|---|
| 1 | Actual legal form of the first business | C-1a | O · OW · CA | P1 (G1) | Legal-form selector, 4 draft CoA templates, snapshot tests | Provisioning the real CoA; owner-equity postings |
| 2 | Number of owners/partners, profit/capital shares, fixed vs fluctuating capital, interest/remuneration, director money | C-1b–d | O · OW · CA | P1 (G1) for owner accounts; Pn (FY close) for appropriation | Owner register; share-total validation; per-owner accounts in templates | Capital/drawings/director postings for the real org; FY-close appropriation |
| 3 | Actual GST registration status, GSTIN, state, rates, ITC, RCM | C-4 | O · OW · CA | P1 (G4) for tax accounts; Phase 5/6 for calculations | GST registration fields (status "not configured"); effective-dated tax-setting storage | Tax accounts; any GST calculation |
| 4 | Accounting basis and revenue recognition (invoice vs POC, WIP, expected loss) | C-2 | CA | Phase 6 (G2) | Policy key `revenue.wipAccrual` (no value); invoice basis already confirmed as default | WIP accrual postings |
| 5 | Owner-paid business expense: reimbursable vs capital | C-3 | OW | Phase 3 (G3); also gates scenario D for the real org | Per-owner policy key `owner.paidExpenseCredit` (no value) | Owner-paid intent for the real org |
| 6 | Financial year and opening-balance (cutover) date | C-6 | OW (FY start: O, proposal April) | P1 for FY setup; GL for cutover | FY/period engine; FY start month chosen in the wizard | Real cutover date and opening voucher |
| 7 | Historical data: source (Tally / Excel / books), years covered, quality | C-6 | OW | Before choosing migration strategy A/B/C (G6) | Import staging, mapping, validation, dry run, templates | Strategy choice; any real import |
| 8 | Existing cash, bank, receivable, payable balances at cutover | C-6 | OW · CA | GL (G6) | Opening-balance template + reconciliation report | Posting real opening balances |
| 9 | Thekedar settlement models (a–d) | C-5 | OW | Phase 4 | Nothing (labour is out of scope) | — |
| 10 | Hosting, backup retention, key custody, domain | C-7 | OW | Phase 2 (staging) / GL | Nothing new (Phase 0 backup and encryption exist) | Staging and production deployment |

**What Phase 1 can finish without any answer:** M2 (except choosing the real values), M4, M5, M6 (generic vouchers), M7, M8 (pipeline only), M9, M10–M13.
**What waits:** real-org CoA provisioning (G1), owner intents (G1/G3), tax accounts (G4) and opening-balance activation (G6).

## 3. Minimum questions now (simple Gujarati)

Each question carries a practical example. Where a recommendation is safe, it is marked **ભલામણ** (recommendation). For the rest, the answer must come from your papers or your CA.

**પ્રશ્ન 1 — પેઢીનું સ્વરૂપ (C-1)** 🧾 CA
આજે તમારો ધંધો કયા નામે અને કયા સ્વરૂપમાં નોંધાયેલો છે: માલિકી પેઢી, ભાગીદારી, LLP કે પ્રાઇવેટ લિમિટેડ?
*ઉદાહરણ:* "શ્રી ગણેશ કન્સ્ટ્રક્શન — ભાગીદારી પેઢી".
આના પરથી નક્કી થાય છે કે ખાતામાં "માલિકની મૂડી", "ભાગીદારની મૂડી" કે "શેર મૂડી" આવશે. અહીં કોઈ ભલામણ નથી, કારણ કે આ તમારા કાગળોની હકીકત છે.

**પ્રશ્ન 2 — માલિકો અને ભાગ (C-1)** 🧾 CA
કેટલા માલિક / ભાગીદાર / ડિરેક્ટર છે, અને દરેકનો નફામાં ભાગ કેટલો?
*ઉદાહરણ:* "રમેશભાઈ 60%, સુરેશભાઈ 40%". ભાગીદારીમાં મૂડી ખાતું સ્થિર (fixed) છે કે બદલાતું (fluctuating)? ખતમાં મૂડી પર વ્યાજ કે ભાગીદારને પગાર લખેલો છે?

**પ્રશ્ન 3 — GST (C-4)** 🧾 CA
GST નોંધણી છે? હોય તો નિયમિત કે કમ્પોઝિશન, GSTIN અને રાજ્ય કયું?
*ઉદાહરણ:* "નિયમિત, 24XXXXXXXXXXXZX, ગુજરાત".
નોંધણી ન હોય તો "નથી" લખો. સિસ્ટમ GST જાતે ચાલુ નહીં કરે.

**પ્રશ્ન 4 — આવક ક્યારે ગણવી (C-2)** 🧾 CA
તમારા CA વર્ષના હિસાબમાં "કામ કેટલા ટકા થયું" પ્રમાણે આવક ગણે છે, કે ફક્ત બિલ પ્રમાણે?
*ઉદાહરણ:* માર્ચમાં ₹5,00,000 નું કામ થયું, પણ બિલ એપ્રિલમાં બન્યું. તો આ આવક માર્ચમાં ગણવી કે એપ્રિલમાં?
**ભલામણ:** CA બીજું ન કહે ત્યાં સુધી આવક બિલ પ્રમાણે ગણો, અને બાકી કામ ફક્ત રિપોર્ટમાં બતાવો. આ જવાબ Phase 6 પહેલાં જોઈએ.

**પ્રશ્ન 5 — માલિકે ખિસ્સામાંથી ભરેલો ધંધાનો ખર્ચ (C-3)**
*ઉદાહરણ:* સુરેશભાઈએ સાઇટની ₹10,000 ની રેતી પોતાના પૈસાથી ચૂકવી. ધંધાએ આ પૈસા સુરેશભાઈને **પાછા આપવાના** ગણવા, કે તેમની **વધારાની મૂડી** ગણવી?
**ભલામણ:** પાછા આપવાના ("માલિકને ચૂકવવાપાત્ર"). એનાથી દરેક માલિકને કેટલું ચૂકવવાનું બાકી છે તે સીધું દેખાય છે. બંને રીતે ધંધાનો નફો એટલો જ રહે છે, અને ધંધાની રોકડ ઘટતી નથી.

**પ્રશ્ન 6 — નાણાકીય વર્ષ અને શરૂઆતની તારીખ (C-6)**
વર્ષ 1 એપ્રિલ થી 31 માર્ચ ગણવું? SiteLedger માં હિસાબ કઈ તારીખથી શરૂ કરવો?
**ભલામણ:** એપ્રિલ–માર્ચ. શરૂઆત મહિનાની પહેલી તારીખે, શક્ય હોય તો 1 એપ્રિલથી.

**પ્રશ્ન 7 — જૂનો હિસાબ ક્યાં છે? (C-6)**
જૂનો હિસાબ Tally માં છે, Excel માં, કે ચોપડામાં? કેટલાં વર્ષનો છે? બધો પૂરો અને મેળ ખાતો છે?
*ઉદાહરણ:* "2023 થી Tally, તે પહેલાં રોજમેળ ચોપડો".
**ભલામણ:** પહેલાં એક નમૂનાની ફાઇલ (ખાલી અથવા જૂની, ખાનગી માહિતી વગરની) બતાવો. તે જોઈને જ નક્કી કરીશું કે આખો જૂનો હિસાબ લાવવો (A), શરૂઆતની બાકી + નવી એન્ટ્રી (B), કે બંનેનું મિશ્રણ (C). આ નિર્ણય ફાઇલ જોયા વગર નહીં કરીએ.

**પ્રશ્ન 8 — શરૂઆતની બાકી રકમો (C-6)** 🧾 CA
શરૂઆતની તારીખે આ રકમો કોણ આપશે, અને કયા કાગળમાંથી (CA નું બેલેન્સ શીટ, Tally, ચોપડો)?
- રોકડ
- બેંક
- ગ્રાહકો પાસેથી લેવાપાત્ર
- સપ્લાયરોને ચૂકવવાપાત્ર
- માલિકોની મૂડી

**ભલામણ:** CA એ તપાસેલું છેલ્લું બેલેન્સ શીટ. અત્યારે ફક્ત "કોણ આપશે" તે લખો. રકમો હમણાં મોકલવાની નથી.

**પ્રશ્ન 9 — ઠેકેદારને ચુકવણી (C-5)** (Phase 4 પહેલાં)
ઠેકેદારને કઈ રીતે ચૂકવો છો? બધી લાગુ પડતી રીતો લખો.
- (a) મજૂરી + દરેક મજૂર-દિવસ પર કમિશન
- (b) મજૂરી પર ટકા
- (c) દરેક મજૂરનો "બધું મળીને" દર
- (d) આખા કામના ઉચ્ચક

*ઉદાહરણ:* 10 મજૂર × ₹600 + દરેક પર ₹50 કમિશન.

**પ્રશ્ન 10 — સર્વર, બેકઅપ અને ચાવીઓ (C-7)** (Phase 2 પહેલાં)
SiteLedger ક્યાં ચલાવવું (ભારતમાં ભાડાનું સર્વર / AWS મુંબઈ / ઓફિસ કમ્પ્યુટર)? બેકઅપ કેટલો સમય સાચવવો? બેકઅપની ચાવી કોની પાસે રહેશે?
**ભલામણ:** ભારતમાં ભાડાનું સર્વર. દૈનિક બેકઅપ 30 દિવસ સુધી રાખવો (આ ગોઠવણ અત્યારે ચાલુ છે), અને ઉપરાંત દર મહિનાની એક નકલ 12 મહિના સુધી બીજી જગ્યાએ રાખવી. ચાવી માલિક + એક ભરોસાપાત્ર વ્યક્તિ પાસે. કોઈ પણ ખરીદી તમારી મંજૂરી વગર નહીં થાય.

## 4. Gates

> Final verification (2026-12-09): **no gate changed.** The synthetic demo (`docs/runbooks/demo-review.md`) records a partnership, GST "not registered" and a CA approval only as SIMULATED, labelled demo values in its own organization. They answer none of Q1–Q10. The contractor's organization stays undecided and inactive.
| Gate | Opens when | Unlocks |
|---|---|---|
| G1 | Q1 + Q2 answered **and** CA approves the generated CoA for that legal form | Real-org CoA provisioning; owner capital/drawings intents (scenario A for the real org) |
| G2 | Q4 answered by the CA | WIP / expected-loss postings (Phase 6) |
| G3 | Q5 answered | Owner-paid-expense intent for the real org (scenario D) |
| G4 | Q3 answered (+ CA for rates) | Tax accounts in the CoA; GST settings activation |
| G6 | Q6–Q8 answered + sample source file inspected + strategy approved | Real opening balances and historical import |

Phase 1 acceptance scenarios A–L run against **synthetic test organizations** whose test policies are set explicitly in the test fixtures. These fixtures do not approve anything for the real business.
