# KIU Smart Card System: User Guide

This guide explains how to use the live system: the **admin console** (staff), the **student wallet** (students) and the **reader** (gates, halls, desks). It also gives a checklist you can follow to test every section yourself. For who-gets-in-how and the end-to-end flow with screenshots of every screen, see [WORKFLOW.md](WORKFLOW.md). Every app also has a built-in help assistant (**Ask KIU Assistant**, bottom right): see [ASSISTANT.md](ASSISTANT.md). All three apps keep working without internet and sync automatically when it returns: see [OFFLINE.md](OFFLINE.md).

| App | Live address | Who uses it |
|---|---|---|
| Admin console | https://kiu-uscas-admin.vercel.app | Staff: administrators, Registry, Finance, card office, security, wardens… |
| Student wallet | https://kiu-uscas-wallet.vercel.app | Students, on their phones |
| Reader | https://kiu-uscas-reader.vercel.app | A tablet or phone at a gate, exam hall, library desk, hostel door or cafeteria |

> Fees, fines, meal times and the other policy values are **placeholders** until the university confirms its real policy. Change them in **Settings**. Face verification is a clearly labelled **prototype**, not real face recognition.

---

## 1. How the system works in one minute

Every student has **one virtual smart card** on their phone. It shows a **QR code that changes every 30 seconds**, so a screenshot or photo of it stops working almost straight away.

When the student shows the QR code at a reader, the system checks the student against the **rules for that place** and answers **GRANT** or **DENY**. A refusal always comes with a reason and the office to visit, for example *"Examination clearance has not been granted by Finance."*

Staff keep the facts behind those rules up to date: Registry (registration and course enrolments), Finance (fees, exam clearance, hostel fees, meal plan), Library (loans and fines), Wardens (hostel rooms). **The very next scan uses the new facts.** Every staff change asks for a reason and goes into a tamper-evident **audit trail**.

```
 Student phone (rotating QR) ──► Reader at a door ──► rules for that service ──► GRANT / DENY + reason
                                                          ▲
               Registry · Finance · Library · Hostels ────┘  (facts kept up to date by staff)
```

---

## 2. Signing in

### Staff (admin console)
1. Open the admin console and sign in with your email and password.
2. **First sign-in for administrators:** you must set up an **authenticator app**:
   * Install **Google Authenticator** or **Microsoft Authenticator** on your phone.
   * In the app tap **+** → **Scan a QR code** and point the camera at the QR code on the screen.
   * Type the **6-digit code** the app shows and press **Turn on MFA**.
   * **Save the recovery codes** (write them down). Each one gets you in once if you lose your phone.
   * Signing in on the same phone? Tap **Open in your authenticator app**, or choose **Enter a setup key** in the app and type the key shown.
3. If you were given a **temporary password** (new staff, or after a reset), the console asks you to **choose your own password** (at least 12 characters).
4. From then on: email + password (+ the 6-digit code for administrators).

### Department portals and colours
The sign-in page shows the **KIU Smart Card System** seal and a row of **department portals** (All staff, Super Administrator, ICT, Card Office, Finance, Registry, Library, Security, …). Picking one only changes the colours; everyone signs in the same way. Each office can bookmark its own portal, for example `https://kiu-uscas.vercel.app/?role=finance-officer`. After sign-in the console wears **your role's colours** (the badge at the top of every page names your role).

**Colour mode** (the swatch button at the top of every page, on the sign-in page and under Settings → Appearance, and Account → Appearance in the wallet): **Warm cream** (default), **Soft light**, **Sage calm**, **Twilight** and **Obsidian** (dark). The choice is remembered on that device. A Super Administrator can preview all 13 role colour schemes under **Settings → Appearance → Role theme previewer**.

### Students (wallet)
Students create their own account (see section 5.1). They need their **registration number** and, if Registry recorded one, **the same email address** Registry has.

---

## 3. Setting up the university (do this once, in this order)

Do these steps as the super administrator. Each step needs the one before it.

| # | Where (console menu) | What to do | Why it matters |
|---|---|---|---|
| 1 | **Settings → Academic calendar** | Add the academic session (e.g. 2026/2027; typing 2026-27 or just 2026 also works), add its semesters, press **Make current**. Dates are typed as **Day**, **Month** and **Year** in separate boxes. Every session and semester has **Edit** (dates, number, name) and **Delete** in its ⋮ menu. | Registration, enrolments, Finance and status records all belong to the *current semester*. Nothing works without one. |
| 2 | **Settings → Venues** | Add each real place: gates, exam halls, lecture rooms, library, cafeteria, labs (code, name, kind, capacity, optional opening hours). Codes are tidied as you type (`lh 2` → `LH-2`). | Readers and exams are attached to venues. **With opening hours set, cards are refused at that venue outside them** ("… is closed now"); examinations follow their own timetable. |
| 3 | **Settings → Access policy values** | Set the library fine limit (UGX) and minimum fees % for exam clearance. | Used by the rules. Placeholders until confirmed. |
| 4 | **Academic structure** | Add **Departments** (code, name, faculty) → **Programmes** (code, name, department, duration) → **Course units** (code, title, department, credit units). | Students belong to a programme; exams and lectures use course units. |
| 5 | **Hostels** | **Add hostel** (code, name, beds). This also creates the hostel's door venue. | Needed before allocating rooms and installing a hostel door reader. |
| 6 | **Staff & roles** | **Add staff member** for each person (email, full name, role, temporary password). | Each person sees only the pages their role allows (section 7). |
| 7 | **Students** | **Register student** one at a time, or **Data imports → New students** for a whole class (CSV/Excel). | Creates the student and their status for the current semester. |
| 8 | **Rules** | Review the default rule for each service. Use **Run test** with a registration number before publishing changes. | Rules decide GRANT/DENY. Defaults are sensible starting points. |
| 9 | **Readers** | **Provision reader** for each door/desk (section 6.1). | Readers are the devices that scan. |

### Importing data in bulk (Data imports)
Pick the kind, upload a **CSV or Excel (.xlsx)** file or paste CSV text, review the **preview** (nothing changes yet), then **Apply**.

| Kind | Columns | Who can import |
|---|---|---|
| New students | `reg_no, full_name, programme_code, year_of_study, email (optional), phone (optional)` | Registry |
| Course enrolments (current semester) | `reg_no, course_code` | Registry |
| Registration | `reg_no, semester_registered` (yes/no) | Registry |
| Finance clearance | `reg_no, fees_paid_percent, exam_cleared` (yes/no) | Finance |
| Library fines | `reg_no, fine_ugx` | Librarian |

Example (new students):
```
reg_no,full_name,programme_code,year_of_study,email
2026-BCS-0001,Jane Doe,BCS,1,jane.doe@kiu.ac.ug
```

---

## 4. The admin console, page by page

| Page | What you do there |
|---|---|
| **Overview** | Live counters (students, cards, readers online, grants/denials today), traffic by hour, top denial reasons, recent decisions and admin actions. Updates by itself. |
| **Academic structure** | Departments, programmes, course units. Open a course to see its **roster** (enrolled students), enrol a student by registration number, or remove an enrolment (reason required). |
| **Students** | Search and filter; **Register student**. Click a registration number to open the student: programmes, enrolled courses, hostel, eligibility facts, cards, recent access. From there: **Issue card**, **Mark registered / Withdraw registration** for this semester, and **Suspend / Reactivate** the student (reason required). |
| **Cards** | Issue a card by registration number; **Block / Unblock**, **Report lost**, **Replace** (new card number + code), **New phone** (re-bind the card to a new device). |
| **Readers** | **Provision reader**, see which are online, **Rotate key**, **Disable / Enable**, **Revoke**. |
| **Rules** | One rule per service. Edit, **Save as draft**, **Run test** against a registration number, **Publish**, **Roll back** to an earlier version. |
| **Finance** | Per student: fees paid %, **cleared for examinations**, **hostel fees paid**, **meal plan active**. Each change needs a reason; the student is notified of exam clearance changes. |
| **Library** | Record a loan (item reference, title), **Mark returned**, see overdue items. Fines come from Library imports. |
| **Hostels** | Add hostels, allocate a student to a room, change the allowed entry window, **End allocation**. |
| **Meal sittings** | Breakfast/lunch/supper times. A student gets one meal per sitting. |
| **Timetable** | Lectures: course, room, start and end time. Lecture readers admit only students enrolled in the course on the timetable. |
| **Face verification** | Prototype. Read the notice to the student, enrol their face, see who still has to enrol, grant **exemptions** (with a real reason), set the **enforcement date**. |
| **Overrides** | After a rule-based refusal, a trusted officer can admit the student with a written reason. Lost cards, suspended accounts and missing face enrolment can never be overridden. |
| **Examinations** | Schedule a paper (course, venue, time window), **Seats** to allocate seats, **Attendance** after the exam, **Cancel** with a reason. |
| **Settings** | Calendar, venues and policy values (section 3). |
| **Data imports** | Bulk CSV/Excel (section 3). Recent imports are listed with results. |
| **Reports** | Pick dates, **Run report**: decisions per day, by service, top denial reasons, busiest readers, office reports. **Download CSV** (audited). |
| **Access logs** | Every scan: who, where, result, reason, online or offline. Filter by registration number. |
| **Alerts** | Security alerts (lost-card use, replayed codes, suspicious readers). **Acknowledge** with a note. |
| **Audit trail** | Every staff change with before and after values and the reason. Tamper-evident (hash-chained). |
| **Staff & roles** | Add staff; per account: **Edit name**, **Change roles**, **Suspend** (sessions end at once), **Disable** (staff who have left), **Reactivate**, **Delete**. Only a Super Administrator can change or delete a Super Administrator account. See each role's permissions. |

### 4.1 Working with many students at once, automation and tasks

**Batch finance update** (Finance page, **Batch update…**). Choose who:

* **ticked rows**: tick students in the list; the box in the header ticks the whole page. Show 15, 30, 50 or 100 rows per page;
* **pasted registration numbers**: one per line, or separated by commas (up to 5,000 per run); or
* **everyone matching the current search and filter**, for example every `2026-BCS` student who is *Not cleared*. There is no upper limit.

Then pick one change (**Fees fully paid (100%)**, **Clear for examinations**, **Withdraw examination clearance**, **Hostel fees paid**, **Meal plan active**) and give a reason. The console works through the students in groups and shows a progress bar with a **Stop** button. Each student is updated and audited individually, exactly as with a single update. Unknown registration numbers are listed as *skipped*.

**Issue cards in bulk** (Cards page, **Issue in bulk…**). Either paste registration numbers, or issue a card to **everyone without one** whose registration number or name contains a filter, optionally only students Finance has cleared. Students who already hold an active card are skipped. When it finishes, press **Download codes (CSV)**: the activation codes are shown only this once. Give each student their own code in person.

**Automation** (switch on or off in **Settings → Access policy values → Automation**; both are on by default):

1. When Finance records fees at or above the policy minimum (*Minimum fees paid for exam clearance*), the student is **cleared for examinations automatically**. If Finance unticks *Cleared for examinations* on purpose, that always wins.
2. When a student who has no card becomes cleared, a **card is issued automatically** and the student is told in their wallet to collect the activation code. The card office gets a **Card ready** task. If automatic issuance is off, the card office gets an **Issue a card** task instead.
3. If the student is not yet registered this semester, the Registry gets a **Confirm registration** task.

**Tasks (the bell at the top of the console).** The bell shows how many tasks are waiting **for your office only**: card hand-overs and cards to issue for the card office, and registrations to confirm for the Registry. Each task has a button that opens the right page for that student. A task **disappears for everyone** as soon as the work is done, wherever it is done: the code is handed over (**Hand over code** on the card), the student activates the card, a card is issued, or the registration is confirmed. It also disappears when someone in the office presses the **✓** button. The KIU Assistant can tell you how many tasks are waiting and explain each step.

**Updates while the system is running.** A new version goes live without stopping the system. A page that is already open shows **"A new version of KIU is available. Reload now"**. Work saved on the device is kept.

### 4.2 Correcting mistakes: edit, rename, delete

Every list row that you are allowed to change has a **⋮** button (on a wide screen the most common action, such as **Edit**, is also shown next to it). On a phone the menu opens as a sheet from the bottom of the screen.

* **Edit / rename**: the form opens pre-filled. Change what was wrong, give a **reason** (recorded in the audit trail) and press **Save changes**. A short "Changes saved successfully" message confirms it.
* **Delete** is for records **created by mistake**. You confirm and give a reason. If anything still depends on the record, the system **refuses** and tells you what to do instead, with a button for it:

| Record | Can be edited | Deleted only when… | Otherwise |
|---|---|---|---|
| Department | name, faculty | it has no programmes or course units | rename it |
| Programme | name, department, duration | no student is on it | rename it |
| Course unit | title, department, credit units | no enrolments, exams or lectures | rename it |
| Hostel | name, beds | it never had a resident | rename it |
| Venue | name, kind, capacity, opening hours | no readers, exams, lectures, hostel or access history | rename it |
| Academic session | name (e.g. 2026/2027), start and end dates (its semesters must still fit) | it has no semesters and is not current | edit it |
| Semester | number, start and end dates (inside the session, no overlap) | it is not current and has no enrolments, exams or student status records | edit its dates |
| Lecture | room, day, times (clash-checked) | (Remove, as before) | |
| Examination | hall, start, end (before anyone is admitted; the entry window moves with it; a new hall clears seats) | (Cancel, as before) | |
| Library loan | item, title, due date (overdue status recalculated) | (Mark returned) | |
| Student | reg. no. (only until a card is issued), name, programme, year, email, phone | no card and no access history; the record is kept hidden for the audit trail | **Suspend** |
| Staff account | name, roles, status | the person never signed in and made no changes | **Disable** |

**Roles never edit beyond their office.** University Management is strictly read-only. Hiding a button is not the protection: the server refuses any change a role is not allowed to make.

---

## 5. The student wallet

### 5.1 First time: create an account and activate the card
**Before you start:** Registry must have registered you (you have a registration number), and you need a smartphone with Chrome (Android) or Safari (iPhone). Nothing to download from an app store.

1. On the phone, open **https://kiu-uscas-wallet.vercel.app** and choose **Create your account**.
2. Enter the **registration number**, the **university email** (the one Registry has, if any) and a password (12+ characters).
3. **Install it on the home screen** so it opens like an app, even offline: Android Chrome → menu ⋮ → **Add to Home screen**; iPhone Safari → Share → **Add to Home Screen**.
4. Go to the **card office** in person. Staff press **Issue card** and give you an **activation code** (valid 72 hours, works once).
5. Open **My card**, type the activation code and press **Activate on this device**. The card is now tied to this phone.
6. The card appears with a **QR code that changes every 30 seconds**. Show it at any reader. Done.

Stuck at any step? Press **Ask KIU Assistant** (bottom right): it knows your records and tells you exactly what to do and which office to visit.

**No internet?** The wallet still opens, shows your card and makes fresh QR codes; readers can check them offline too. See [OFFLINE.md](OFFLINE.md) for what works offline in each app.

### 5.2 Everyday use
| Tab | What it shows |
|---|---|
| **Home** | Greeting, today's access summary and notifications. |
| **My card** | The card and the live QR code. Show it at a reader. **Copy code** gives a text version for readers without a camera. |
| **My access** | Every service (gate, library, exam, hostel, cafeteria…) with **Eligible** or the exact reason you are not, and which office to visit. |
| **History** | Your own scans: when, where, result and why. |
| **Alerts** | Messages from staff (for example *"Examination clearance granted"*). |
| **Account** | **Report my card lost** (disables it at once), **My face** (see or delete your face data), sign out. |

**Lost phone?** Sign in on any device → Account → **Report my card lost**, then visit the card office for a replacement.

---

## 6. The reader (gate, hall, desk)

### 6.1 Connect a device once
1. In the console: **Readers → Provision reader**. Choose a code and display name, the **service** (Campus Gate, Library Entry, Library Borrowing, Examination Hall, Lecture Attendance, Hostel Access, Cafeteria, Computer Laboratory, Health Centre, Sports, Transport, Graduation) and the **venue**.
2. The console shows **Reader ID, Key ID and Secret once**. Keep that window open.
3. On the tablet/phone at the door, open the reader address. The **Server address** is already filled in. Enter the Reader ID, Key ID and Secret, and connect.
4. The secret is stored on the device as a key that cannot be read back. If a device is lost, **Revoke** or **Rotate key** in the console.

### 6.2 Scanning
* **SCAN QR**: press **Start camera** and hold the student's phone in front of it. Or type/paste the code shown under the student's QR and press **Verify**.
* **SCAN FACE** (prototype, face-capable readers only): enter the registration number and look at the camera.
* **ENTRY / EXIT** (gates): choose the direction; the system prevents passing the same direction twice (anti-passback).
* The answer fills the screen: green **GRANTED** with the student's name, or red **DENIED** with the reason in words and the office to visit. The virtual door opens for 3 seconds on GRANT.
* **No internet?** The reader keeps deciding from a signed, short-lived offline list and queues the events. They upload when the connection returns (the **QUEUED** counter shows how many).

---

## 7. Roles: who sees what

| Role | Typical person | Console pages |
|---|---|---|
| **Super Administrator** | System owner | Everything. Must use an authenticator app. |
| **ICT Administrator** | IT staff | Overview, Students, Cards, Readers, Rules, Face verification, Settings, Data imports, Reports, Access logs, Alerts, Audit trail, Staff & roles. Must use an authenticator app. |
| **Card Issuance Officer** | Card office | Students, Cards, Access logs |
| **Biometric Enrollment Officer** | Face enrolment desk | Students, Face verification |
| **Finance Officer** | Bursary | Overview, Students, Finance, Data imports (finance), Reports |
| **Academic Registry Officer** | Registry | Overview, Academic structure, Students, Timetable, Examinations, Data imports, Reports |
| **Librarian** | Library | Overview, Students, Library, Reports |
| **Security Officer** | Gate security | Overview, Students, Readers, Overrides, Reports, Access logs, Alerts |
| **Exam Invigilator** | Exam hall | Overview, Students, Overrides, Examinations (attendance), Reports |
| **Hostel Warden** | Hostel | Overview, Students, Hostels, Reports, Access logs |
| **Cafeteria Operator** | Dining hall | Meal sittings |
| **University Management** | Leadership | Overview, Reports (with CSV export), Access logs, Alerts, Audit trail (read-only) |
| **Student** | Students | Wallet only: their own card, access, history and alerts |

The console only *shows* pages a role allows; the server separately refuses anything a role is not allowed to do.

---

## 8. What decides GRANT or DENY (default rules)

| Service | A student is granted when… | Typical refusal → office |
|---|---|---|
| Campus Gate, Library Entry, Health, Sports, Transport | account is active | *Student account is not active* → Registry |
| Library Borrowing | active, no overdue items, fines within the limit | *Return overdue items* / *fines exceed limit* → Library |
| Examination Hall | active, **registered** this semester, **cleared by Finance**, enrolled in the course, right room, inside the time window | *Not cleared by Finance*, *Not enrolled*, *Wrong room*, *Entry not open yet* |
| Lecture Attendance | active, registered, enrolled in the course | *Not enrolled in this course unit* → Registry |
| Hostel Access | active, allocated to **this** hostel, **hostel fees paid** | *Not allocated to this hostel* → Warden; *Hostel fees outstanding* → Finance |
| Cafeteria | active, **meal plan active**, one meal per sitting | *No active meal plan* → Finance |
| Computer Laboratory | active, registered | *Not registered for this semester* → Registry |
| Graduation Clearance | active, cleared by Finance | *Finance clearance is pending* → Finance |

Also always refused, whatever the rule says: a lost, blocked or expired card; a QR code that was already used or is older than its 30-second window; a suspended account.

---

## 9. Test it yourself: a complete walkthrough (about 30 minutes)

Use **two browser windows** (or a computer plus your phone): the console in one, the wallet in a private window, and the reader in a third tab. Use a made-up test student such as `TEST-0001` and keep them as your permanent test student.

| # | Do this | You should see |
|---|---|---|
| 1 | Console → Settings: add a session and a semester, **Make current**. Add venues `GATE-MAIN` (gate) and `HALL-A` (exam hall). | The semester is marked current. |
| 2 | Academic structure: add department `CS`, programme `BCS`, course unit `CSC2201`. | They appear in the lists. |
| 3 | Students → **Register student** `TEST-0001`, programme BCS, year 1, with your own second email. | "Registered TEST-0001". |
| 4 | Open the student → **Issue card**. | A one-time **activation code** and card number. Copy the code. |
| 5 | Wallet (private window/phone) → **Create your account** with `TEST-0001` and that email. | You are signed in. **My access** lists services with reasons. |
| 6 | Wallet → **My card** → enter the activation code. | Card becomes ACTIVE; a QR code that refreshes every 30 s. |
| 7 | Console → Readers → **Provision reader** `GATE-1`, service **Campus Gate**, venue GATE-MAIN. Copy the three values. | Reader ID, Key ID and Secret shown once. |
| 8 | Reader tab → enter the three values → connect. | "KIU Reader · GATE-1 · GATE", status **ONLINE**. |
| 9 | Wallet → **Copy code**; Reader → paste into "enter the code" → **Verify**. | **GRANTED** with the student's name. Overview and Access logs update. |
| 10 | Verify the **same code again**. | **DENIED**: the code was already used. |
| 11 | Provision a reader for **Examination Hall** (venue HALL-A); Examinations → schedule `CSC2201` in HALL-A for now. Scan. | **DENIED** with a reason (not registered / not cleared / not enrolled). |
| 12 | Fix each reason: Student → **Mark registered**; Academic structure → enrol TEST-0001 in CSC2201; Finance → tick **Cleared for examinations**. Scan again after each. | The reason changes each time; finally **GRANTED**. Wallet **Alerts** says "Examination clearance granted". |
| 13 | Cafeteria reader: scan → *No active meal plan*. Finance → tick **Meal plan active** → scan. Scan again in the same sitting. | GRANTED, then DENIED (one meal per sitting). |
| 14 | Wallet → Account → **Report my card lost**, then scan at the gate. | DENIED, and a high-priority entry in **Alerts**. |
| 15 | Console → Cards → **Replace** the card; activate the new code in the wallet. | The new card works; the old one stays refused. |
| 16 | Overrides: after a rule refusal (not a lost card), admit the student with a reason. | Allowed; it appears in the audit trail. Lost/suspended cannot be overridden. |
| 17 | Reports → pick today → **Run report**, **Download CSV**. Audit trail → see every change above with before/after and reasons. | Totals match what you did. |
| 18 | Staff & roles → add a staff member with role **Finance Officer**; sign in as them in another browser. | They see only Overview, Students, Finance, Data imports and Reports. |
| 19 | Students → open TEST-0001 → **Suspend** (reason), scan at the gate, then **Reactivate**. | DENIED *Student account is not active*, then GRANTED again. |
| 20 | Phone sizes: open each app on your phone, or narrow the browser window. | Menus collapse into ☰ (console) or a bottom tab bar (wallet); tables become cards. |

If any step does not behave as described, note the step number and what you saw. The **Access logs** reason code and the **Audit trail** usually show exactly why.

---

## 10. Troubleshooting

| Problem | What to do |
|---|---|
| "No current semester is configured" | Settings → Academic calendar → add a semester and press **Make current**. |
| Student cannot create a wallet account | The registration number must exist and be ACTIVE; the email must match the one Registry recorded (if any); an account may already exist (sign in instead; see *Known limitations* about forgotten passwords). |
| Activation code refused | Codes expire after 72 hours and work once. Open the student → issue again from Cards (**Replace**). |
| Reader says credentials refused | Copy the values again without spaces. If lost, Readers → **Rotate key** gives new ones. |
| Camera does not start on the reader | Allow the camera in the browser's address bar. On the live site (HTTPS) this works on phones and tablets. |
| A scan is refused and you think it is wrong | Students → open the student → **Eligibility facts** shows exactly what the rules see. Rules → **Run test** shows which requirement failed. |
| Locked out of an administrator account | Use a recovery code. If those are gone, another super administrator (or the system owner) can issue a new one-time password. |
| First page load is slow (a few seconds) | The free hosting plan puts the server to sleep when idle; the first request wakes it. Later requests are fast. |

---

## 11. Known limitations (honest list)

* The role names and their permissions are fixed by the system (they cannot be renamed or deleted); staff are moved between roles with **Change roles**.
* The system seal appears in browser tabs, on phone home screens and in link previews at once. Search engines (Google, Bing) show it in results only after they re-crawl the site; registering the domain in Google Search Console speeds that up.

* **The KIU Assistant needs a Gemini API key for AI answers.** Without one it gives basic answers (the person's own situation plus the matching how-to). It explains; it cannot change records. See [ASSISTANT.md](ASSISTANT.md).
* **No email delivery yet.** The system has a "forgot password" step, but no mail server is connected, so reset codes are not delivered. Until one is configured, a forgotten password must be reset by the system owner directly.
* **Face verification is a prototype.** It compares simple brightness patterns. It is not real face recognition and not spoof-proof.
* **Policy values are placeholders** (fees %, fine limit, meal times) until the university confirms them.
* **Free hosting tier.** The first request after a quiet period takes a few seconds; heavy simultaneous use needs the paid tiers (see the deployment guide).
