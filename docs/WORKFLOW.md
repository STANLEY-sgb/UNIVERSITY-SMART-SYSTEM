# KIU Smart Card System: Who Uses What, and How It All Flows

This document explains, with screenshots of every screen, how each group of people gets into the system and how a student's virtual smart card moves from registration to a GRANT or DENY at a gate, library, exam hall, hostel or cafeteria.

For page-by-page reference and a test checklist see [USER_GUIDE.md](USER_GUIDE.md).

> **About the screenshots.** They were taken automatically by `pnpm docs:shots` (script: `e2e/docs/workflow.shots.ts`). It runs the real system on a throw-away database filled with **fictional demo data**. Each screen is saved at three widths: `-desktop` (1440 px), `-tablet` (820 px) and `-phone` (390 px). All files are in [`docs/screenshots/`](screenshots/). Re-run the command at any time to refresh them.

---

## 1. Three apps, one system

| App | Address | Who opens it | How they get in |
|---|---|---|---|
| **Admin console** | https://kiu-uscas-admin.vercel.app | All staff: administrators, IT, Registry, Finance, card office, library, wardens, security, invigilators, cafeteria, management | A **staff account** created by an administrator (section 2) |
| **Student wallet** | https://kiu-uscas-wallet.vercel.app | Students, on their own phone | The student **creates their own account**, but only if Registry has already registered them (section 3) |
| **Reader** | https://kiu-uscas-reader.vercel.app | A tablet or phone fixed at a gate, library desk, exam hall, hostel door, lab or cafeteria | **Device credentials** created by an administrator for that one door (section 5) |

There is **one** admin console for all staff. Nobody gets a separate "finance app" or "library app". Each person signs in to the same console and sees only the pages their **role** allows (section 2.3).

```
                       ┌───────────────── ADMIN CONSOLE (staff) ──────────────────┐
                       │ Registry · Finance · Library · Wardens · Card office · IT │
                       └──────┬──────────────────────┬──────────────────────┬──────┘
             registers student│        issues card   │   provisions reader  │
                              ▼                      ▼                      ▼
                     STUDENT RECORD ──► activation code ──► STUDENT WALLET    READER at a door
                     (facts: registered,              (rotating QR on phone) ──scan──► rules for that service
                      fees cleared, loans,                                              │
                      hostel, meal plan…) ◄──────────── the rules read these facts ─────┘
                                                                                        ▼
                                                                         GRANT / DENY + reason + office
```

---

## 2. Staff: how the console is reached

### 2.1 Who creates staff accounts
1. The **Super Administrator** (you) signs in first.
2. Open **Staff & roles → Add staff member**.
3. Enter the person's email and full name, choose their **role** (Finance Officer, Librarian, ICT Administrator…) and type a **temporary password** (at least 12 characters).
4. Give the person the console address, their email and the temporary password.
5. At their first sign-in the console makes them **choose their own password**.
6. Administrators (Super Administrator and ICT Administrator) must also set up an **authenticator app**: they scan the QR code shown and type the 6-digit code.

| Add a staff member | Staff list |
|---|---|
| ![Add staff member](screenshots/65-add-staff-desktop.jpg) | ![Staff & roles](screenshots/10-admin-users-desktop.jpg) |

**IT staff** get the **ICT Administrator** role. Their menu: Overview, Students, Cards, Readers, Rules, Face verification, Settings, Data imports, Reports, Access logs, Alerts, Audit trail, Staff & roles. They do not see the office pages (Finance, Library, Hostels, Academic structure). Like the Super Administrator, they must use an authenticator app.

### 2.2 Signing in

| Sign-in page | First sign-in of an administrator: scan the QR with an authenticator app |
|---|---|
| ![Sign in](screenshots/01-admin-login-desktop.jpg) | ![MFA setup](screenshots/02-admin-mfa-setup-desktop.jpg) |

On a phone the menu folds behind the ☰ button:

| Phone: page | Phone: menu open |
|---|---|
| ![Students on a phone](screenshots/10-admin-students-phone.jpg) | ![Phone menu](screenshots/11-admin-phone-menu-phone.jpg) |

### 2.3 What each role sees after signing in
Every screenshot below is the **same console** after signing in with a different demo role. The left menu only lists the pages that role is allowed to use, and signing in opens the first of them. The server also refuses any action the role is not allowed to do, even if someone types the address by hand.

| Role | Menu they see | Screenshot |
|---|---|---|
| Card Issuance Officer | Students, Cards, Access logs | [70-role-card-officer](screenshots/70-role-card-officer-desktop.jpg) |
| Biometric Enrollment Officer | Students, Face verification | [70-role-biometric-officer](screenshots/70-role-biometric-officer-desktop.jpg) |
| Finance Officer | Overview, Students, Finance, Data imports, Reports | [70-role-finance-officer](screenshots/70-role-finance-officer-desktop.jpg) |
| Academic Registry Officer | Overview, Academic structure, Students, Timetable, Examinations, Data imports, Reports | [70-role-registry-officer](screenshots/70-role-registry-officer-desktop.jpg) |
| Librarian | Overview, Students, Library, Reports | [70-role-librarian](screenshots/70-role-librarian-desktop.jpg) |
| Security Officer | Overview, Students, Readers, Overrides, Reports, Access logs, Alerts | [70-role-security-officer](screenshots/70-role-security-officer-desktop.jpg) |
| Exam Invigilator | Overview, Students, Overrides, Examinations, Reports | [70-role-invigilator](screenshots/70-role-invigilator-desktop.jpg) |
| Hostel Warden | Overview, Students, Hostels, Reports, Access logs | [70-role-hostel-warden](screenshots/70-role-hostel-warden-desktop.jpg) |
| Cafeteria Operator | Meal sittings | [70-role-cafeteria-operator](screenshots/70-role-cafeteria-operator-desktop.jpg) |
| University Management | Overview, Reports, Access logs, Alerts, Audit trail (read only) | [70-role-management](screenshots/70-role-management-desktop.jpg) |

Example, the Finance Officer:

![Finance officer view](screenshots/70-role-finance-officer-desktop.jpg)

---

## 3. Students: how they get an account and a card

A student cannot invent an account. The chain is **Registry → student signs up → card office → student activates**.

### Step 1: Registry registers the student (console)
Do this one at a time with **Students → Register student**, or for a whole class with **Data imports → New students** (CSV or Excel).

There is **no automatic link to another university system** (such as an HR, admissions or student-records system) yet. Student data enters only through Registry, either typed in or imported from a file exported from those systems. A new student starts with **nothing cleared**: Finance and Registry must confirm fees and semester registration before exams, labs and similar services open.

| Register a student | Bulk import (CSV/Excel) |
|---|---|
| ![Register student](screenshots/20-register-student-desktop.jpg) | ![Data imports](screenshots/10-admin-imports-desktop.jpg) |

### Step 2: The student creates their wallet account (phone)
1. The student opens the wallet address and taps **New here? Create an account**.
2. They enter their **registration number** and **university email**, then choose a password.
3. The system accepts this only if:
   * the registration number exists and is **active**;
   * the email matches the one Registry recorded, if Registry recorded one;
   * no account exists yet for that student.

| Wallet sign-in | Create account | Home after sign-up |
|---|---|---|
| ![Wallet login](screenshots/30-wallet-login-phone.jpg) | ![Create account](screenshots/31-wallet-create-account-phone.jpg) | ![Wallet home](screenshots/32-wallet-home-phone.jpg) |

### Step 3: The card office issues the card (console)
**Students → open the student → Issue card** (or **Cards → Issue card**). The console shows a one-time **activation code**, valid for 72 hours. It is handed to the student in person, which proves the right person gets the card.

| Student record | One-time activation code |
|---|---|
| ![Student detail](screenshots/21-student-detail-desktop.jpg) | ![Activation code](screenshots/22-activation-code-desktop.jpg) |

### Step 4: The student activates the card on their phone
**My card** → type the activation code → **Activate on this device**. The card is now **bound to that phone**. It shows a **QR code that changes every 30 seconds** and can be used only once, so a screenshot or photo of it is useless.

| Activate | Active card with rotating QR |
|---|---|
| ![Activate](screenshots/33-wallet-activate-phone.jpg) | ![My card](screenshots/34-wallet-card-phone.jpg) |

### The rest of the wallet

| My access (why each service is open or closed) | History | Alerts | Account (report lost, face data) |
|---|---|---|---|
| ![Access](screenshots/35-wallet-access-phone.jpg) | ![History](screenshots/36-wallet-history-phone.jpg) | ![Alerts](screenshots/37-wallet-alerts-phone.jpg) | ![Account](screenshots/38-wallet-account-phone.jpg) |

**Lost phone:** the student signs in from any device → **Account → Report my card lost**. The card stops working at once. The card office then issues a replacement.

![Report lost](screenshots/39-wallet-report-lost-phone.jpg)

---

## 4. How a card is checked at each place

When the student shows the QR code, the reader sends it to the server. The server:
1. **checks the code itself:** genuine signature, not expired, not used before, and the card is not lost or blocked;
2. runs **the rule for that reader's service** against the student's current **facts**;
3. answers **GRANT** or **DENY**, giving the reason in words and the office to visit;
4. writes the decision to the **access log**.

The whole check takes about 50 ms.

Each office keeps its own facts up to date in the console. **The very next scan uses the new value**, so there is no batch job and no waiting.

| Place (reader service) | Facts the rule checks | Office that sets them (console page) |
|---|---|---|
| Campus gate, library entry, sports, transport | Account active | Registry (Students) |
| Computer lab | Active + **registered this semester** | Registry (Students → Mark registered) |
| Library borrowing | No overdue loans, fines under the limit | Library (Library page, fine imports) |
| Examination hall | Registered, **cleared by Finance**, enrolled in the course, right hall, inside the time window | Registry (registration, enrolment), Finance (clearance), Examinations (schedule) |
| Lecture | Registered, enrolled in the course on the timetable | Registry (Academic structure, Timetable) |
| Hostel door | Allocated to **this** hostel, hostel fees paid | Warden (Hostels), Finance (hostel fees) |
| Cafeteria | Meal plan active, one meal per sitting | Finance (meal plan), Cafeteria (Meal sittings) |
| Graduation clearance | Cleared by Finance | Finance |

### A real example from the screenshot run: the computer lab
1. Jane Achieng (new student, account and card just created) scans at the **lab** reader. Result: **DENY**, *"Not registered for this semester. Visit the Registry."*
2. Registry opens her record and presses **Mark registered**, giving a reason.
3. Her next scan at the same reader: **GRANT**.

| 1. Refused, with the reason | 2. Registry fixes it (reason required, audited) | 3. Next scan granted |
|---|---|---|
| ![Lab before](screenshots/47-reader-lab-before-tablet.jpg) | ![Mark registered](screenshots/48-registry-mark-registered-desktop.jpg) | ![Lab after](screenshots/49-reader-lab-after-tablet.jpg) |

### Example: the library
A demo student with two overdue books scans at the borrowing desk and is refused. Their wallet's **My access** page shows the same reasons before they even reach a reader.

| Reader at the library desk | The student's own view |
|---|---|
| ![Library deny](screenshots/50-reader-library-deny-tablet.jpg) | ![Access with denials](screenshots/51-wallet-access-with-denials-phone.jpg) |

### Finance's switches
Fees paid %, **cleared for examinations**, **hostel fees paid** and **meal plan active**. Each change needs a reason and is recorded in the audit trail.

![Finance edit](screenshots/64-finance-edit-desktop.jpg)

---

## 5. Readers: how a door gets its scanner

1. **ICT Administrator** (or Super Administrator): **Readers → Provision reader**. Enter a code, a display name, the **service** (what this door checks) and the **venue**.
2. The console shows the **Reader ID, Key ID and Secret once**.
3. On the tablet or phone at the door, open the reader address. The server address is already filled in. Type the three values and press **Connect and sync**.
4. The device is now that door's reader. It shows **ONLINE**, and the secret is stored so it cannot be read back. If the device is lost, use **Revoke** or **Rotate key** in the console.

| Provision (console) | Credentials, shown once | Reader setup (device) | Reader ready |
|---|---|---|---|
| ![Provision](screenshots/40-provision-reader-desktop.jpg) | ![Credentials](screenshots/41-reader-credentials-desktop.jpg) | ![Setup](screenshots/42-reader-setup-tablet.jpg) | ![Ready](screenshots/43-reader-ready-tablet.jpg) |

Scanning: **Start camera** and hold the student's phone up, or type the code shown under the QR and press **Verify**.

| First scan at the gate | Same code shown again: refused (replay) | Diagnostics (offline list, queue) |
|---|---|---|
| ![Gate scan](screenshots/44-reader-result-first-scan-tablet.jpg) | ![Replay](screenshots/45-reader-deny-replay-tablet.jpg) | ![Diagnostics](screenshots/46-reader-diagnostics-tablet.jpg) |

If the internet drops, the reader keeps deciding from a **signed offline list** for a limited time and uploads the queued events when the connection returns. Services marked "deny when offline", such as the lab, refuse until the connection is back.

---

## 6. Every console page (desktop · tablet · phone)

Each row shows the page as it looks right after the demo data is loaded, before any of the walkthrough above.

| Page | Desktop | Tablet | Phone |
|---|---|---|---|
| Overview | [desktop](screenshots/10-admin-overview-desktop.jpg) | [tablet](screenshots/10-admin-overview-tablet.jpg) | [phone](screenshots/10-admin-overview-phone.jpg) |
| Academic structure | [desktop](screenshots/10-admin-academic-desktop.jpg) | [tablet](screenshots/10-admin-academic-tablet.jpg) | [phone](screenshots/10-admin-academic-phone.jpg) |
| Students | [desktop](screenshots/10-admin-students-desktop.jpg) | [tablet](screenshots/10-admin-students-tablet.jpg) | [phone](screenshots/10-admin-students-phone.jpg) |
| Cards | [desktop](screenshots/10-admin-cards-desktop.jpg) | [tablet](screenshots/10-admin-cards-tablet.jpg) | [phone](screenshots/10-admin-cards-phone.jpg) |
| Readers | [desktop](screenshots/10-admin-readers-desktop.jpg) | [tablet](screenshots/10-admin-readers-tablet.jpg) | [phone](screenshots/10-admin-readers-phone.jpg) |
| Rules | [desktop](screenshots/10-admin-rules-desktop.jpg) | [tablet](screenshots/10-admin-rules-tablet.jpg) | [phone](screenshots/10-admin-rules-phone.jpg) |
| Rule editor | [desktop](screenshots/66-rule-editor-desktop.jpg) | [tablet](screenshots/66-rule-editor-tablet.jpg) | [phone](screenshots/66-rule-editor-phone.jpg) |
| Finance | [desktop](screenshots/10-admin-finance-desktop.jpg) | [tablet](screenshots/10-admin-finance-tablet.jpg) | [phone](screenshots/10-admin-finance-phone.jpg) |
| Library | [desktop](screenshots/10-admin-library-desktop.jpg) | [tablet](screenshots/10-admin-library-tablet.jpg) | [phone](screenshots/10-admin-library-phone.jpg) |
| Hostels | [desktop](screenshots/10-admin-hostels-desktop.jpg) | [tablet](screenshots/10-admin-hostels-tablet.jpg) | [phone](screenshots/10-admin-hostels-phone.jpg) |
| Meal sittings | [desktop](screenshots/10-admin-meals-desktop.jpg) | [tablet](screenshots/10-admin-meals-tablet.jpg) | [phone](screenshots/10-admin-meals-phone.jpg) |
| Timetable | [desktop](screenshots/10-admin-timetable-desktop.jpg) | [tablet](screenshots/10-admin-timetable-tablet.jpg) | [phone](screenshots/10-admin-timetable-phone.jpg) |
| Face verification | [desktop](screenshots/10-admin-face-desktop.jpg) | [tablet](screenshots/10-admin-face-tablet.jpg) | [phone](screenshots/10-admin-face-phone.jpg) |
| Overrides | [desktop](screenshots/10-admin-overrides-desktop.jpg) | [tablet](screenshots/10-admin-overrides-tablet.jpg) | [phone](screenshots/10-admin-overrides-phone.jpg) |
| Examinations | [desktop](screenshots/10-admin-exams-desktop.jpg) | [tablet](screenshots/10-admin-exams-tablet.jpg) | [phone](screenshots/10-admin-exams-phone.jpg) |
| Settings | [desktop](screenshots/10-admin-settings-desktop.jpg) | [tablet](screenshots/10-admin-settings-tablet.jpg) | [phone](screenshots/10-admin-settings-phone.jpg) |
| Data imports | [desktop](screenshots/10-admin-imports-desktop.jpg) | [tablet](screenshots/10-admin-imports-tablet.jpg) | [phone](screenshots/10-admin-imports-phone.jpg) |
| Reports | [desktop](screenshots/10-admin-reports-desktop.jpg) | [tablet](screenshots/10-admin-reports-tablet.jpg) | [phone](screenshots/10-admin-reports-phone.jpg) |
| Access logs | [desktop](screenshots/10-admin-logs-desktop.jpg) | [tablet](screenshots/10-admin-logs-tablet.jpg) | [phone](screenshots/10-admin-logs-phone.jpg) |
| Alerts | [desktop](screenshots/10-admin-alerts-desktop.jpg) | [tablet](screenshots/10-admin-alerts-tablet.jpg) | [phone](screenshots/10-admin-alerts-phone.jpg) |
| Audit trail | [desktop](screenshots/10-admin-audit-desktop.jpg) | [tablet](screenshots/10-admin-audit-tablet.jpg) | [phone](screenshots/10-admin-audit-phone.jpg) |
| Staff & roles | [desktop](screenshots/10-admin-users-desktop.jpg) | [tablet](screenshots/10-admin-users-tablet.jpg) | [phone](screenshots/10-admin-users-phone.jpg) |

After the walkthrough the monitoring pages fill up:

| Overview | Access logs | Audit trail | Alerts |
|---|---|---|---|
| ![Overview after](screenshots/60-admin-overview-after-desktop.jpg) | ![Logs after](screenshots/61-admin-logs-after-desktop.jpg) | ![Audit after](screenshots/62-admin-audit-after-desktop.jpg) | ![Alerts after](screenshots/63-admin-alerts-after-desktop.jpg) |

---

## 7. What is not automated yet (honest list)

* **No live link to other university systems** (student records, HR, finance software). Data comes in through the console or CSV/Excel imports. A scheduled import or API connector is the natural next step.
* **No email.** Activation codes and staff passwords are handed over in person. Forgotten-password codes are not delivered by email yet.
* **No physical NFC cards.** The "card" is the phone wallet. The reader's VIRTUAL TAP mode exists only in the simulator.
* **Face verification is a labelled prototype**, not real face recognition.
