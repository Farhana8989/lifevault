# LifeVault

**Never miss a document renewal again.** LifeVault is a private, browser-only dashboard for every important personal document: NID, passport, driving licence, insurance, vehicle papers and bills. It tracks expiry dates, reminds you before they're due, and keeps scanned copies safe.

> 🚧 **Status:** in development. Phase 0 (planning) is complete. See [PLAN.md](PLAN.md) for the full build plan.

## The problem

People forget renewal dates for their important documents. They find out at the last minute, pay late fees, or can't find a scanned copy when they need it.

## Planned features

- 📋 All documents in one place, with categories and expiry status (expired, due soon, valid)
- ⏰ Reminders 30, 7 and 1 day before expiry, plus an "add to calendar" (.ics) export
- 📎 Scanned copies stored offline on your device
- 🔒 PIN lock with AES-GCM encryption, so data never leaves your device
- 💾 Encrypted backup and restore, and an emergency pack to share with family
- 📱 Installable PWA that works offline
- 🌐 English and Bangla (বাংলা)

## Tech stack

HTML, CSS, vanilla JavaScript (ES modules) · IndexedDB (Dexie.js) · Web Crypto API · Service Worker / PWA · Chart.js · GitHub Pages

## Privacy

LifeVault has no server, no account and no tracking. Everything is stored in your browser's IndexedDB and encrypted with your PIN.

## Author

**Farhana Akter** · [Portfolio](https://farhana8989.github.io) · [LinkedIn](https://www.linkedin.com/in/farhana-akter-nusrat)
