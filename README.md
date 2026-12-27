# BorrowCircle (`PDC24_BorrowCircle`)

## 1. Problem Statement
In university hostels, shared labs, and student event teams (such as college fests, cultural nights, and tech clubs), everyday assets—chargers, tripods, cameras, microphones, textbooks, lab kits, and sports gear—are routinely lent on verbal trust. Over a semester, informal lending causes recurring real-world friction:

- **Disputed handovers and returns:** Lenders and borrowers forget exact due dates, leading to awkward arguments over whether an item was ever returned.
- **Identity mismatches:** Entering only a first name or room number makes it easy to mix up clients or log entries against the wrong person.
- **Damage blame games:** Items come back with missing cables or scratches with no recorded condition baseline.
- **Scattered reminders:** Chasing borrowers over chats is manual and repetitive, with no central inbox to track pending alerts or `+2 day` extension requests.
- **Zero visibility for organizers:** Roommates and club leads have no shared pool view, risk heatmap, or audit trail for inspections.

## 2. Live Deployment
- **Vercel URL:** https://pdc-24-borrow-circle.vercel.app/

## 3. Solution
**BorrowCircle** is a full-stack asset lending and trust-ledger web application backed by Express and Neon PostgreSQL. Every registered user receives a permanent **6-digit member code** displayed on their profile. When logging a loan, the server validates the borrower's member code, registered email, and phone number before creating the record. Borrowers can confirm handovers in two steps, request `+2 day` extensions, receive in-app reminders in a dedicated inbox, and return items with condition tags—while organizers get a 7-day due heatmap, borrower karma scores, donut/category charts, printable slips, and CSV export.

## 4. Folder Structure
```text
PDC24_BorrowCircle/
├── api/
│   └── index.js            # Vercel serverless entry exporting the Express app
├── db/
│   ├── schema.sql          # Main PostgreSQL schema (loans, reminders, sessions, extensions)
│   └── users_schema.sql    # User accounts & member_code schema definitions
├── public/
│   ├── assets/             # Static icons, graphics, and visual assets
│   ├── index.html          # Multi-page SPA shell (Home, Ledger, Reminders, Analytics, Profile)
│   ├── styles.css          # Theme variables (dark/light), glass tiles, wave/topo backdrop, print styles
│   └── app.js              # Client routing, auth modal, lookup preview, charts, CSV export, API calls
├── server.js               # Express API, scrypt auth, HttpOnly session cookies, verification & CRUD routes
├── vercel.json             # Vercel routing and build configuration
├── package.json            # Project metadata and runtime dependencies
├── package-lock.json       # Locked dependency tree
├── .env.example            # Example environment variable template
└── .gitignore              # Ignored files (node_modules, .env, OS artifacts)
```
## 5. End-to-End Application Flow
1. **Landing & Navigation:** Opening the site shows the always-visible navbar (`Home`, `Ledger`, `Reminders`, `Analytics`, `Profile`), theme toggle, and animated background. Unauthenticated visitors can browse `Home`; clicking protected tabs or **Login** opens the auth modal.
2. **Account Creation & Unique Code:** Users sign up with their name, email, phone number, and password. The backend hashes the password with `scrypt`, generates a unique 6-digit `member_code`, creates a server-side session in PostgreSQL, and sets an `HttpOnly` `bc_session` cookie.
3. **Profile & Code Sharing:** On the **Profile** page, the user views their permanent 6-digit code (with one-click copy), contact info, trust index gauge, and personal return breakdown.
4. **Verified Loan Card Creation:** On the **Ledger** page, typing a 6-digit code triggers a privacy-safe lookup preview (`masked_email` and `masked_phone`). Submitting the form verifies code + email + phone against `users`, optionally flags **Shared Pool** mode, assigns `category` and `hostel_block`, and inserts the loan card.
5. **2-Step Handover Confirmation:** The borrower sees the card in their ledger and clicks **Confirm Handover** to mark the receipt verified (`VERIFIED`).
6. **In-App Reminders & Extension Requests:** Lenders open the reminder modal, pick a tone (`Polite`, `Hostel Warning`, or `Final Call`), and dispatch an in-app reminder into the borrower's **Reminders → Inbox** (updating the unread badge). Borrowers can mark reminders read or request a **+2d Ext** extension; owners can **Approve Ext** or **Decline**, shifting `due_date` when approved.
7. **Return Condition, Slips & Export:** Returning an item records a `return_condition` tag (`Same Condition`, `Minor Scratch`, `Missing Cable`). Users can print a handover slip via **Print Slip**, export `borrowcircle-ledger.csv`, and inspect live telemetry on **Analytics** (KPI tiles, status donut, category bars, and borrower karma leaderboard).

## 6. Tech Stack
- **Frontend:** HTML5, CSS3 (custom properties, backdrop blur, print media rules, HTML5 Canvas wave animation), Vanilla JavaScript (SVG charts).
- **Backend:** Node.js, Express.js.
- **Database:** Neon Serverless PostgreSQL (`pg` connection pool).
- **Authentication & Security:** `crypto.scryptSync` + `timingSafeEqual`, opaque session tokens stored in `sessions`, `HttpOnly` / `SameSite=Lax` cookies, server-side ownership/borrower checks.
- **Hosting & Integration:** Vercel (Express deployment + Neon integration).

## 7. Dependencies
- **Runtime (`package.json`):**
  - `express` — HTTP server, static asset serving, and REST API routing.
  - `pg` — PostgreSQL client and connection pooling for Neon.
  - `dotenv` — Loads `DATABASE_URL` and `PORT` from `.env` during local development.
- **Node.js Built-ins:** `path`, `crypto` (password hashing, session tokens, 6-digit code generation).