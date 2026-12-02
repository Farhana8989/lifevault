# LifeVault

**Never miss a document renewal again.** LifeVault is a private, browser-only dashboard for your important personal documents: national ID, passport, driving licence, insurance, vehicle papers and bills. It tracks expiry dates, reminds you before they fall due, and keeps scanned copies on your device, encrypted with your PIN.

**Live (beta):** https://farhana8989.github.io/lifevault/

> 🧪 **LifeVault is in beta.** You may find rough edges. Make encrypted backups regularly and keep your original documents or another copy. Feedback is very welcome: [open an issue](https://github.com/Farhana8989/lifevault/issues/new), but never include document numbers or personal details.

<p align="center">
  <img src="assets/screenshots/lifevault-demo.gif" alt="Demo: the dashboard, the document list, and a passport with its number revealed" width="760">
</p>

<p align="center">
  <img src="assets/screenshots/phone-dashboard.jpg" alt="Dashboard on a phone: reminder banner and status summary" width="260">
  <img src="assets/screenshots/phone-passport-detail.jpg" alt="Passport detail with an attached scan" width="260">
  <img src="assets/screenshots/phone-documents.jpg" alt="Document list with search, filters and expiry status" width="260">
</p>

<p align="center">
  <img src="assets/screenshots/desktop-dashboard.jpg" alt="Dashboard on a wide screen with the sidebar" width="760">
</p>

## What it does

- **Documents in one place.** Eight categories, with a status for each: expired, due soon, valid, or no expiry. Search, filter by category, and sort.
- **Reminders.** Each category has sensible defaults (for example 180, 90 and 30 days before a passport expires). The dashboard shows a banner for anything expired or due. Browser notifications are optional and fire once per reminder. Any document with an expiry date can also be exported to your calendar as an `.ics` file.
- **Scanned copies.** Attach photos (resized to 1600 px and stored as JPEG) and PDFs. Files stay on the device and open offline.
- **PIN lock.** The app locks when you're idle, when you choose "Lock now", and on every new visit. Five wrong PINs trigger a 30-second delay. You can change the PIN at any time.
- **Encrypted backups.** A backup is one `.lvault` file, protected by its own password. It can restore everything onto a new device, or after a forgotten PIN.
- **Family emergency packs.** Choose which documents a family member can receive, then create a pack for them. It's encrypted with a password you share separately.
- **Works offline.** A service worker keeps the app and its libraries on the device.
- **English and Bangla.** Every screen, including dates and numbers, switches language without a reload.

## Privacy and security

- **No server, no account, no tracking.** Everything lives in your browser's IndexedDB.
- **Encryption.** Your PIN is run through PBKDF2-SHA-256 (310,000 iterations) to make an AES-GCM 256-bit key. The key is non-extractable, and each record is sealed with a fresh IV.
- **What's readable without the PIN.** Only each document's category, expiry date and last-updated time. Titles, numbers, issuers, notes, family members and file contents are all encrypted.
- **Backups** use a separate password, derived the same way. A full backup holds everything; an emergency pack holds only the documents you choose.

## Tech stack

HTML, CSS and vanilla JavaScript (ES modules, no build step) · IndexedDB via Dexie.js 4.4.7 · Web Crypto API · Service Worker and Web App Manifest · GitHub Pages

## Run it locally

LifeVault is a static site, so any static server works. Service workers and Web Crypto need `localhost` or HTTPS.

```bash
git clone https://github.com/Farhana8989/lifevault.git
cd lifevault
python -m http.server 8000
```

Then open http://localhost:8000. On first run you'll set a PIN, and five sample documents are added so you can try the app. Delete them from their detail pages.

## Tests

The pure logic (expiry rules, countdown wording, sorting, translation coverage and encryption behaviour) has automated tests that run on Node 18 or later:

```bash
node --test tests/
```

## Project structure

```
index.html              app shell
css/styles.css          design tokens, layout and components
js/app.js               entry point: boot, theme, language and lock
js/router.js            hash router
js/db.js                Dexie schema, encryption at rest, data access
js/crypto.js            PBKDF2 and AES-GCM helpers
js/lock.js              PIN setup, lock screen, throttling and auto-lock
js/backup.js            encrypted backups, emergency packs and restore
js/files.js             photo resizing and attachments
js/status.js            expiry status and countdown rules
js/reminders.js         reminder checks, notifications and .ics export
js/i18n.js              English and Bangla strings and formatting
js/ui/                  views: dashboard, documents, form, detail, settings
sw.js                   service worker (offline cache)
manifest.webmanifest    installable app metadata
tests/                  automated tests for the pure logic
PLAN.md                 the build plan, phase by phase
```

## Known limits

- **No account recovery.** A forgotten PIN can't be recovered. The recovery path is an encrypted backup: clear the site's data, set a new PIN, then restore.
- **Existing 6-digit PINs still unlock.** New PINs need at least 8 digits.
- **One device at a time.** There's no sync. Use backups to move data between devices.
- **HEIC photos aren't decoded** in most desktop browsers. Use JPEG or PNG there.
- **Android install is unverified.** The app is installable by manifest and works offline, but I haven't confirmed the install flow on a real Android phone.
- **Bangla wording needs a native-speaker review.**

## Author

**Farhana Akter** · [Portfolio](https://farhana8989.github.io) · [LinkedIn](https://www.linkedin.com/in/farhana-akter-nusrat)
