# Working offline

All three apps keep working when the internet drops. Each device keeps its own copy of what it needs, and **synchronises automatically** when the connection returns. Nobody has to press anything; a yellow banner says when you are offline, how old the information on screen is, and how many changes are waiting to be sent.

| App | Works offline | Needs a connection |
|---|---|---|
| **Student wallet** (phone) | Opens, shows the card and a **fresh QR code every 30 seconds** (it is signed on the phone itself), My access, History, Alerts, Account. Marking alerts as read is saved and sent later. | Signing in for the first time on a phone, creating an account, **activating** a card, **reporting a card lost** (it must reach the server at once to stop the card; use any online device or call the card office), the assistant. |
| **Reader** (gate, hall, desk) | Keeps **deciding GRANT or DENY** from a signed, short-lived list of valid cards it downloads every few minutes. Every decision is queued and uploaded when the connection returns (*"3 queued"*). | Services set to *never decide offline* (examinations by default) refuse everyone until the connection returns: that is a deliberate security choice, changeable per service. Face verification. |
| **Admin console** (staff) | Opens; every page **already opened on that computer in the last 7 days** shows its saved copy. These everyday changes are **kept on the device and sent automatically**: Finance updates, Mark registered / withdraw, Suspend / reactivate, Register student, course enrolments, hostel allocations, library loans and returns, alert acknowledgements, meal-sitting times, timetable lectures. | Anything that must be answered on the spot: issuing or replacing a card (the activation code comes from the server), reader set-up and keys, overrides at a gate, rules, staff accounts, data imports, reports, the assistant, searching for something not opened before. The screen says so plainly. |

## How synchronisation works

```
 OFFLINE                                          BACK ONLINE (automatic)
 ───────                                          ───────────────────────
 Wallet  : card + QR signed on the phone   ──►   refreshes card, access, history
 Reader  : decides from signed list, queues ──►  uploads queued decisions, downloads a fresh list
 Console : change saved in the device outbox ──► sends each change in order, once, then reloads the page
```

* **Each change is applied exactly once.** Every console change carries a unique *Idempotency-Key*. If the connection drops after the server applied a change but before the answer arrived, the console sends it again and the server returns the first answer instead of applying it twice (the library would otherwise record the same loan twice). Readers' offline uploads have the same protection.
* **Order is kept.** Changes are sent in the order they were made.
* **Refused changes are not lost silently.** If the server refuses a saved change (for example, the student was suspended by someone else meanwhile, or the person no longer has permission), the banner lists it as *"Not saved: Finance update … The server refused it: … Please make this change again."*
* **The server stays the source of truth.** Every saved change is checked again on arrival: permissions, validation, the audit trail with the reason. Nothing offline can bypass a rule.
* **When it syncs:** as soon as the device reports the network is back, every 30 seconds while changes are waiting, and when any page loads successfully. Staff can also press **Sync now**.

## Privacy and safety on shared devices

* Saved copies belong to **one signed-in person**. Signing out **deletes them from the device**. Unsent changes stay, and are sent the next time the same person signs in.
* The console ignores saved copies older than **7 days**, the wallet older than **30 days**.
* The wallet's signing key cannot be read even by the app itself (non-extractable WebCrypto key), so a copied phone backup cannot produce valid QR codes.
* A reader that has been offline cannot learn about a card blocked meanwhile. That is why its offline list expires after 30 minutes and lost cards are refused once it syncs. See `SECURITY_MODEL.md`.

## What "offline" does not mean

The central database stays on the server (Supabase). Devices work from their **own copies** and send changes later; two devices cannot see each other's offline changes until both are back online. If the whole campus loses its internet link but the local network still works, the university can also run the complete system on a campus server (`docs/DEPLOYMENT.md`, Docker), and every device keeps working against it.

## Installing the apps

All three are installable web apps (no app store needed). Open the address once while online, then:

* **Android (Chrome):** menu ⋮ → **Add to Home screen** / **Install app**.
* **iPhone (Safari):** Share → **Add to Home Screen**.
* **Computer (Chrome/Edge):** the install icon in the address bar.

After the first visit the app opens even with no connection.

## Tests

* `e2e/tests/offline.spec.ts` cuts the network in a real browser:
  * **Wallet:** the app reloads with no connection; the card shows a new QR code made on the phone; My access and History open; reporting a card lost explains that it needs a connection; the banner disappears when the connection returns.
  * **Console:** the console reloads with no connection. A Finance change made offline is kept and survives a reload, and does not reach the server while offline. When the connection returns it is sent automatically, the value changes on the server, and the audit trail shows it exactly once.
* `apps/api/src/test/idempotency.e2e.ts`: a repeated request creates one library loan and one audit entry; a refused change frees its key; a key reused for another request is refused.
* `e2e/tests/reader.spec.ts` (TC-07): reader offline decisions, queue, reload while offline, reconciliation.
