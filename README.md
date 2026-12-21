# Saldo
A personal finance tracker for bank accounts, e-wallets, and cash. Create an account with an email verification code or a generated account key. The public application starts each new account with an empty ledger.

## Deployment
Import this repository into Vercel with the Other framework preset. Connect a private Vercel Blob store to the project for authenticated server-side storage. The static application is served from public and the Node function is in api/account.js. Each ledger is scoped to its signed-in session. Conditional writes prevent stale tabs from overwriting newer changes.

Users can sign in with email codes, a passkey, or an account key. Existing users can link a verified email from Account tools while signed in. Anyone with an account key can access its ledger. Email codes use the connected Descope project. Existing browser-only Saldo ledgers on other origins are separate. Transactions are entered manually or imported from CSV.

## Activity Inbox

The Activity Inbox supports transaction alerts from iPhone Shortcuts and local GCash statement review. Add a capture source for each bank or wallet and link it to its Saldo account. Each source has its own revocable key. Existing Shortcut keys keep working.

Use the Notification trigger if available on your iPhone and the bank app provides the transaction message. Use a Message or Email trigger for alerts received that way. Filter on the iPhone before sending the selected transaction alert and sender label to Saldo. The ledger keeps parsed transaction details. Start in review mode. Enable auto-save after you verify the account, sender and alert format. Keep one-time codes and account credentials out of the Shortcut.

GCash statement PDFs and their passwords are handled in your browser. The server receives the transaction rows you confirm for the inbox.
