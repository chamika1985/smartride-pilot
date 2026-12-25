SMARTRIDE PILOT V1.1 - FIREBASE CONNECTION PACKAGE

Files:
- index.html (updated interface)
- app.js (Firebase Authentication + Firestore operations)
- firebase-config.js (your Firebase web configuration)
- firestore.rules (production rules)
- styles.css is intentionally not included; keep the existing repository styles.css.

IMPORTANT BEFORE USE
1. Do not publish the new app until the Firestore rules below are published.
2. Firebase Authentication > Email/Password must be enabled.
3. In Firestore > Rules, replace the default deny-all rules with the contents of firestore.rules and Publish.
4. Register your own SmartRide account through the website.
5. In Firebase Authentication > Users, copy your account UID.
6. In Firestore Data, create collection `admins`, document ID = your exact UID, with a field `createdAt` (string value such as "bootstrap"). This is a one-time manual admin bootstrap. Never allow website users to create admin documents.
7. Sign out and sign back in. The admin panel will then be visible and you can approve pending accounts.

The website is an early pilot build. It does not implement identity-document verification, payments, live GPS, ride matching, booking acceptance, notifications, or production transport safety workflows. Do not collect NIC/passport numbers or use this for paid/public passenger transport yet.

GitHub Pages serves static files. Keep index.html, styles.css, app.js, and firebase-config.js in the repository root. Firebase SDK modules are loaded from Google's CDN.
