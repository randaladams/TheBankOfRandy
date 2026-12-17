# The Bank of Randy

A private Android app for a family bank: children's savings you hold, and loans they owe you.

**This repo is public. Never commit the family's spreadsheet, names, balances or a backup file.**
All data stays on the phone. `.gitignore` blocks the usual file types, but check before you push.

## What it does

- Savings and loan accounts for each child, with a running balance
- Monthly house expenses (rent, phones, food and so on): each child's share is added on its due date, and any month can be corrected
- Deposits, withdrawals, loan payments, interest and fees, each with where the money came from
- Regular due dates with a grace period: on time, partly paid, late or skipped
- Phone reminders when money is due or late
- Each child's payday, with the full amount, half or a quarter of the house expenses due each time
- Skipped payments, kept on record with the reason and, for house expenses, the new due date
- Bank transfers, and how much of the kids' savings is in the bank
- Import from Google Sheets by pasting rows or choosing a CSV, with a preview and duplicate skipping
- Balances, reminders and monthly statements opened in WhatsApp, ready to send
- Backup and restore

## Getting the app

Each push to `main` builds an APK under **Actions > Build Android app > bank-of-randy**.

The latest test build is always at
https://github.com/randaladams/TheBankOfRandy/releases/download/test-build/Bank-of-Randy-test.apk

Until a signing key is set up, that build is **Bank (test)**. Use it only to try things out: each test
build has a new signature, so the next one can't update it and its data is lost when you uninstall.

For the real app, make a key once, keep a copy somewhere safe, and add two repository secrets,
`KEYSTORE_BASE64` and `KEYSTORE_PASSWORD`:

    keytool -genkeypair -keystore release.jks -alias bankofrandy -keyalg RSA -keysize 4096 -validity 10000
    base64 -w0 release.jks

## Working on it

Needs Node 24. Building the APK locally also needs Android Studio.

    npm ci
    npm run dev       # in a browser
    npm test
    npm run android   # build and copy into android/

Built with TypeScript, Preact and Capacitor. Money is stored as whole cents, dates as plain
`YYYY-MM-DD`, and balances are always worked out from the entries.
