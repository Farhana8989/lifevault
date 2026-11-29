# LifeVault: Project Plan

LifeVault is a browser-only web app that tracks personal documents (NID, passport, driving licence, insurance, vehicle papers, bills) and their expiry dates, reminds the user before renewals, and stores scanned copies, all encrypted on the user's own device.

This file is the single source of truth for the build. Each phase is done in its own Claude Code session that starts with: *"Read PLAN.md. We are on Phase N."*

---

## 1. Principles

1. **Browser-only.** No server, no accounts, no tracking. Data never leaves the device unless the user exports it.
2. **No build step.** Plain HTML, CSS and ES modules. Open `index.html` through any static server and it works.
3. **Privacy by default.** From Phase 7, every record and file is encrypted at rest with a key derived from the user's PIN.
4. **Mobile-first.** Designed for a 360–420 px phone screen first, then scaled up.
5. **Small phases.** Each phase ends with something that works and is committed. A phase changes only the files listed for it.

## 2. Tech stack

| Concern | Choice | Notes |
| --- | --- | --- |
| UI | HTML + CSS custom properties + vanilla JS (ES modules) | No framework |
| Storage | IndexedDB via [Dexie.js](https://dexie.org) 4.x (CDN, pinned version) | Records + file blobs |
| Encryption | Web Crypto API: PBKDF2-SHA-256 → AES-GCM 256 | Phase 7 |
| Reminders | In-app banner + Notification API + `.ics` export | Works without a server |
| Charts | Chart.js 4.x (CDN, pinned version) | Dashboard only |
| Offline / install | Web App Manifest + service worker | Phase 9 |
| Hosting | GitHub Pages | `https://farhana8989.github.io/lifevault/` |

External scripts load only from `cdn.jsdelivr.net` with an exact version.

## 3. Folder structure

```
lifevault/
├── index.html               app shell (single page)
├── manifest.webmanifest     PWA manifest                  (Phase 9)
├── sw.js                    service worker                (Phase 9)
├── css/
│   └── styles.css           design tokens, layout, components
├── js/
│   ├── app.js               entry point: boot, router, global events
│   ├── router.js            hash router (#/dashboard, #/documents, #/add, #/doc/:id, #/settings)
│   ├── db.js                Dexie schema + data access functions (Phase 2)
│   ├── status.js            expiry status + countdown helpers (Phase 4)
│   ├── reminders.js         due-reminder checks, notifications, .ics (Phase 5)
│   ├── files.js             attach, compress, preview files (Phase 6)
│   ├── crypto.js            key derivation, encrypt/decrypt (Phase 7)
│   ├── lock.js              PIN setup, lock screen, idle lock (Phase 7)
│   ├── backup.js            export/import, emergency pack (Phase 8)
│   ├── i18n.js              English + Bangla strings, number/date format (Phase 10)
│   └── ui/
│       ├── dashboard.js     dashboard view
│       ├── documents.js     list view with search/filter
│       ├── form.js          add/edit form
│       ├── detail.js        single document view
│       └── settings.js      settings view
├── assets/
│   ├── icons/               app icons (192, 512, maskable)
│   └── screenshots/         README screenshots
├── PLAN.md
└── README.md
```

**Module rule:** UI modules never touch IndexedDB directly. They call `db.js` (and, from Phase 7, `db.js` calls `crypto.js` internally), so encryption can be added without rewriting the UI.

## 4. Data model

Dexie database name: `lifevault`. Schema version 1:

```js
db.version(1).stores({
  documents: 'id, category, expiryDate, updatedAt',
  files:     'id, docId',
  family:    'id',
  settings:  'key'
});
```

### documents

| Field | Type | Required | Example / rule |
| --- | --- | --- | --- |
| `id` | string (UUID, `crypto.randomUUID()`) | yes | |
| `title` | string, ≤ 80 chars | yes | `Passport` |
| `category` | enum (see §5) | yes | `passport` |
| `number` | string | no | shown masked: `A0•••••89` |
| `issuer` | string | no | `Department of Immigration & Passports` |
| `issueDate` | `YYYY-MM-DD` | no | `2021-03-15` |
| `expiryDate` | `YYYY-MM-DD` or `null` | no | `null` = never expires; must be after `issueDate` |
| `reminderDays` | number[] | yes | default from category, e.g. `[30, 7, 1]` |
| `fileIds` | string[] | yes | `[]` by default |
| `notes` | string, ≤ 1000 chars | no | |
| `createdAt`, `updatedAt` | number (ms timestamp) | yes | |

### files

`id`, `docId`, `name`, `mimeType`, `size` (bytes), `blob`. Images are resized to max 1600 px on the long edge and saved as JPEG at quality 0.8. PDFs are stored as-is. Max 10 MB per file.

### family

`id`, `name`, `relation`, `phone`, `sharedDocIds` (string[]).

### settings (key/value)

| key | value |
| --- | --- |
| `language` | `en` or `bn` |
| `theme` | `dark` or `light` |
| `pinSalt`, `pinCheck` | for PIN verification (Phase 7) |
| `lockMinutes` | default `5` |
| `lastBackupAt` | timestamp |
| `notifiedLog` | `{ "<docId>:<day>": timestamp }`, so each reminder is shown only once |

## 5. Categories and default reminders

| key | Label (EN) | Label (BN) | Default reminder days |
| --- | --- | --- | --- |
| `nid` | National ID | জাতীয় পরিচয়পত্র | 30, 7 |
| `passport` | Passport | পাসপোর্ট | 180, 90, 30 |
| `licence` | Driving licence | ড্রাইভিং লাইসেন্স | 60, 30, 7 |
| `vehicle` | Vehicle papers | গাড়ির কাগজপত্র | 30, 7, 1 |
| `insurance` | Insurance | বীমা | 30, 7, 1 |
| `bill` | Bill / subscription | বিল / সাবস্ক্রিপশন | 7, 3, 1 |
| `certificate` | Certificate | সনদপত্র | 30 |
| `other` | Other | অন্যান্য | 30, 7, 1 |

Passports get early reminders because many countries require 6 months of validity for travel.

## 6. Expiry status rules (Phase 4)

`daysLeft = expiryDate − today` (whole days, local time).

| Status | Rule | Colour |
| --- | --- | --- |
| Expired | `daysLeft < 0` | red |
| Due soon | `0 ≤ daysLeft ≤ max(reminderDays)` | amber |
| Valid | `daysLeft > max(reminderDays)` | green |
| No expiry | `expiryDate === null` | grey |

The dashboard sorts by `daysLeft` ascending (expired first, no-expiry last).

## 7. Reminder logic (Phase 5)

On app open, and every 60 minutes while it's open:

1. For each document with an expiry date, for each `d` in `reminderDays`: if `daysLeft ≤ d` and `notifiedLog["<id>:<d>"]` is missing → it's due.
2. Show due items in the dashboard banner.
3. If notification permission is granted, show one notification per due item, then write `notifiedLog`.
4. "Add to calendar" downloads an `.ics` file with one `VEVENT` on the expiry date and one `VALARM` per reminder day, so the phone's calendar alerts even when the app is closed.

## 8. Security design (Phase 7)

- **Key:** `PBKDF2(PIN, salt, 310 000 iterations, SHA-256)` → AES-GCM 256-bit key. A random 16-byte salt is stored in `settings.pinSalt`.
- **PIN check:** encrypt a known string and store it as `pinCheck`. A PIN is correct if `pinCheck` decrypts.
- **At rest:** each `documents` row stores `{ id, category, expiryDate, updatedAt, iv, data }`, where `data` is the AES-GCM ciphertext of the full record. `category` and `expiryDate` stay in clear so the indexes still work; they reveal no personal details. File blobs are encrypted the same way.
- **In memory:** the key is held only in a module variable, never stored. It's cleared on lock, and the app locks after `lockMinutes` of inactivity.
- **Forgotten PIN:** can't be recovered by design. The UI must warn the user and encourage an encrypted backup.
- PIN is 8 digits minimum (raised from 6 in Phase 8; existing 6-digit PINs still unlock). After 5 wrong attempts, add a 30-second delay.
- The PIN can be changed from Settings. Changing it re-encrypts all data with the new key in one transaction.
- A forgotten PIN cannot be recovered. The recovery path is an encrypted backup (section 9): clear this site's data, set a new PIN, then restore.

## 9. Backup format (Phase 8)

`lifevault-backup-YYYY-MM-DD.lvault`: a JSON file `{ app: "lifevault", version: 1, createdAt, salt, iv, data }`, where `data` is the AES-GCM encryption of `{ documents, files (base64), family, settings }`. It's encrypted with a backup password that the user enters at export time. The password must be at least 12 characters (raised from 8 in Phase 9): the file can be attacked offline, so it needs more strength than the PIN. The emergency pack uses the same format, restricted to the selected documents.

## 10. Pages and navigation

| Route | View | Contents |
| --- | --- | --- |
| `#/dashboard` | Dashboard | Reminder banner, status counts, "next to expire" list, status chart |
| `#/documents` | Documents | Search, category filter, sort, document cards |
| `#/add`, `#/edit/:id` | Form | Add/edit document |
| `#/doc/:id` | Detail | All fields, attachments, calendar button, edit/delete |
| `#/settings` | Settings | Language, theme, PIN, backup/restore, family, about |

On phones: a bottom navigation bar (Dashboard, Documents, Add, Settings). On wider screens: a left sidebar.

## 11. Phases

| # | Phase | Model | Files touched | Done when |
| --- | --- | --- | --- | --- |
| 0 | Plan and architecture | Opus | `PLAN.md`, `README.md` | This plan is committed |
| 1 | UI shell and theme | Haiku | `index.html`, `css/styles.css`, `js/app.js`, `js/router.js`, `js/ui/*` (empty views) | Every page is reachable on a phone-sized screen; dark/light toggle works |
| 2 | Data layer | Sonnet | `js/db.js` | 5 sample documents survive a reload |
| 3 | Document form | Sonnet | `js/ui/form.js`, `js/ui/detail.js` | Add, edit and delete work and the list updates |
| 4 | Dashboard | Sonnet | `js/status.js`, `js/ui/dashboard.js`, `js/ui/documents.js` | Every sample document shows the correct status and countdown |
| 5 | Reminders | Sonnet | `js/reminders.js` | A doc expiring in 7 days shows a banner, a notification and a valid `.ics` |
| 6 | Scanned copies | Sonnet | `js/files.js`, `js/ui/detail.js` | A photo can be attached, viewed and downloaded offline |
| 7 | PIN lock and encryption | Opus | `js/crypto.js`, `js/lock.js`, `js/db.js` | IndexedDB contents are unreadable without the PIN |
| 8 | Backup and family share | Sonnet | `js/backup.js`, `js/ui/settings.js` | A backup restores fully in a fresh browser profile |
| 9 | PWA and offline | Haiku | `manifest.webmanifest`, `sw.js`, `assets/icons/*` | Installs on Android and opens with no internet |
| 10 | Bangla / English | Haiku | `js/i18n.js`, all views | Every screen reads correctly in both languages |
| 11 | Testing and review | Sonnet, then Opus | any (fixes only) | No known bugs; review findings addressed |
| 12 | Deploy and showcase | Haiku | `README.md`, `assets/screenshots/*` | Live on GitHub Pages; portfolio card added |

## 12. Conventions

- **Code:** ES modules, `const`/`let`, small pure functions, no global variables except the app instance. 2-space indent.
- **Dates:** stored as `YYYY-MM-DD` strings; compared in local time with a single helper in `status.js`.
- **IDs:** `crypto.randomUUID()`.
- **Accessibility:** every input has a `<label>`, buttons are real `<button>`s, focus is visible, colour is never the only signal (status also has a text label).
- **Commits:** `Phase N: <what changed>`, one or more per phase.
- **Testing:** before each commit, test the phase's "done when" check in Chrome desktop and in Chrome's mobile emulator (360 × 800).

## 13. Future (v2, out of scope)

Cloud sync (Supabase or Firebase), email/SMS reminders through a server, OCR to read expiry dates from photos, shared family vaults.
