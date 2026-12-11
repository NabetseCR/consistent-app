# ConsistentApp: v1 Specification

**Status:** Draft v1, December 2026
**Owner:** Esteban (solo developer, about 10 hrs/week)

---

## 1. What we're building, and for whom

ConsistentApp is a personal life tracker and helper, built as an installable Progressive Web App (PWA). It covers four areas of one person's life:

1. **Finances:** income, expenses, budgets, savings goals and debts
2. **Trips:** planning, itinerary, budget, packing and bookings
3. **Health:** activity and habits, plus care (appointments, medications, dental)
4. **Gospel:** scripture study and a spiritual journal

On top of those areas, a **helper layer** has three parts: a home dashboard that summarizes today, charts that show trends, and push reminders for the things that can't be missed.

**v1 user:** one person (the owner). There's no sharing.
**Future direction:** a family or household of several members. v1 doesn't build this, but the data model must allow it without a rewrite (see §5).

**v1 goal:** a working proof of concept that covers all four areas end to end. It should be deployed, used daily by the owner on phone and desktop, and solid enough to build on rather than throw away.

---

## 2. Core features (v1)

### 2.1 Cross-cutting

- **Home dashboard** shows, on one screen:
  - today's medications and any appointments in the next 7 days
  - habits still pending today
  - this month's spending against budget, with categories over budget highlighted
  - the scripture study streak and today's reading-plan item
  - the next upcoming trip, with a countdown
- **Charts and insights.** Each area has at least one trend chart (listed per area below).
- **Push reminders**, limited to medications and appointments. Everything else appears only as alerts on the dashboard.
- **Multi-currency.**
  - Every money amount stores its original currency and amount.
  - The user picks a home (reporting) currency in settings.
  - Exchange rates are entered and edited by hand. Each entry can override the rate.
  - Budgets, totals and charts all report in the home currency.
- **English UI.** Dates and numbers follow the browser's locale.
- **Installable PWA.** It installs to the home screen on Android, iOS and desktop. It needs a connection to load and save data. Offline editing is out of scope.

### 2.2 Finances

- Log income and expenses, each with amount, currency, date, category, an optional note and an optional trip link.
- Manage categories. A starter set is provided and the user can add, rename and archive categories.
- Set a monthly budget per category. The app shows budget against actual for the current and past months.
- **Savings goals:** a target amount, a target date, and contributions logged over time. Progress shows as a percentage.
- **Debts:** a starting balance and payments logged over time. The app shows the remaining balance.
- **Charts:** spending by category for a chosen month, budget against actual, and progress toward each goal or debt.

### 2.3 Trips

- Trip list with name, destination(s), start and end dates, and a status (planning, upcoming, in progress or past).
- **Day-by-day itinerary:** ordered items per day, each with a time, a title, a location and notes.
- **Trip budget:**
  - a planned amount per category
  - an actual amount pulled from Finances expenses linked to the trip
  - expenses can be in the trip's local currency
- **Packing checklist:**
  - reusable templates (for example "Beach" or "Business")
  - a template can be copied onto a trip
  - items are checked off per trip
- **Bookings,** stored as text only: type (flight, lodging, car or other), provider, confirmation code, dates and times, an optional link, and notes. No file uploads.

### 2.4 Health

Health is merged into two sections to keep v1 small.

**Health Log (activity and habits)**
- **Exercise entries:** type, date, duration, an optional intensity and notes.
- **Habits:** user-defined daily habits that are either a yes/no check-in or a count (for example glasses of water). The user checks them in each day.
- **Charts:** exercise minutes per week, and a calendar showing how often each habit was completed.

**Care (appointments, medications, dental)**
- **Appointments:** date and time, provider, category (medical, dental or other), reason and notes.
- **Medications:** name, dose, schedule (times per day or specific days), and start and end dates. Each dose can be marked taken or skipped.
- **Dental view:** a dedicated screen filtered to dental. It shows dental appointment history, the date of the last cleaning, when the next cleaning is due (from an interval the user sets, for example 6 months) and treatment notes.
- **Reminders:** push notifications for medication doses and upcoming appointments (configurable, for example 1 day before and 1 hour before).

### 2.5 Gospel

- **Scripture study log:** date, scripture reference (book, chapter and verses), time spent and notes or insights.
- **Reading plans:**
  - a plan is a list of readings in order (for example one chapter a day through a book)
  - the user marks items done
  - progress shows as a percentage
- **Study streak:** consecutive days with at least one study entry.
- **Spiritual journal:** dated entries with free text and optional tags. Entries can be searched by text and tag.
- **Charts:** a calendar of study days and the current and longest streak.

---

## 3. Tech stack and why

| Layer | Choice | Why |
|---|---|---|
| Frontend | **React + Vite + TypeScript** | It's the owner's strongest frontend stack. Vite builds fast and has first-class PWA tooling. TypeScript catches data-shape bugs across four modules. |
| PWA | **vite-plugin-pwa (Workbox)** | It's the standard way to get a manifest, service worker, install prompt and push handling in Vite with little configuration. |
| Server state | **TanStack Query** | It handles caching, refetching and loading states for API calls, so there's no hand-written fetch logic per module. |
| UI | **Tailwind CSS + shadcn/ui** | It gives accessible, mobile-friendly components quickly, and the owner owns the code rather than depending on a heavy library. This is a default and can be swapped. |
| Forms and validation | **react-hook-form + Zod** | Every module is form-heavy. Zod schemas double as the shared validation rules. |
| Charts | **Recharts** | It's simple, built for React, and enough for bar, line and progress charts. |
| Backend | **Supabase (managed Postgres, Auth, Row-Level Security, Edge Functions, pg_cron)** | It removes the most time-consuming plumbing for a 10 hrs/week project: auth, hosting the database, backups and scheduled jobs. Row-Level Security enforces per-user isolation inside the database, and the same mechanism extends to households later. Underneath it's plain Postgres, which limits lock-in. |
| Push notifications | **Web Push (VAPID), sent by a Supabase Edge Function on a pg_cron schedule** | It needs no extra server. The scheduled job finds medication doses and appointments that are due and sends the pushes. |
| Hosting | **Vercel** | It gives a free tier, a preview deploy per pull request, and production on `main` with no configuration. |
| CI | **GitHub Actions** | It runs type-checks, tests and database migrations on every pull request and merge. |

**Tradeoffs accepted:**
- Business rules are split between SQL (Row-Level Security policies, a few database functions) and TypeScript.
- The project uses less .NET.
- The project depends on Supabase as a vendor.

---

## 4. Security and privacy

The app holds health and financial data, so these rules are requirements, not nice-to-haves.

- **Authentication:**
  - sign-in is Google OAuth only, with no passwords stored by the app
  - authenticator-app MFA (TOTP) is required
  - every data access policy requires an MFA-verified session (Supabase `aal2`), so a session without MFA can read or write nothing
- **Authorization:**
  - Row-Level Security is enabled on every table, with no exceptions
  - every row carries an owner, and policies limit reads and writes to rows the signed-in user owns
  - a table created without Row-Level Security fails CI
- **Secrets:**
  - only the public anon key is shipped to the browser
  - the service-role key and the VAPID private key exist only in Edge Functions and CI secrets
  - no secrets are committed to the repo
- **Transport and headers:** HTTPS only, plus a Content Security Policy, `X-Frame-Options`/`frame-ancestors`, and `Referrer-Policy` set on Vercel.
- **Data minimization:**
  - push notification text is generic (for example "Medication reminder"), because notifications can appear on a lock screen
  - medication names, amounts and journal text never appear in notification text, URLs or logs
- **Backups:** a scheduled, encrypted database dump to storage the owner controls, independent of the Supabase plan tier. A restore must be tested once before v1 is called done.
- **Environments:** separate Supabase projects for dev and prod. Real personal data lives only in prod.

---

## 5. Future-proofing for family (design rule, not a feature)

- Every user-owned row carries an owner reference, and the model is designed so that a household reference can be added later.
- Row-Level Security policies are written as "rows I'm allowed to see", which can later grow to "rows of my household".
- None of this is built in v1. The rule is only that v1 doesn't make it harder.

---

## 6. Testing strategy

- **Unit tests (Vitest)** cover all calculation logic:
  - budget against actual
  - currency conversion and home-currency totals
  - trip budget totals
  - goal and debt progress
  - habit completion rate
  - study streaks (including gaps and time zones)
  - next-dental-cleaning date
  - medication schedule expansion into individual doses
- **Row-Level Security tests:** automated tests that act as user A and confirm they can't read, insert, update or delete user B's rows in every table, and that a session without MFA is denied.
- **End-to-end smoke tests (Playwright):** sign in (against a test project), plus one happy-path flow per area:
  - log an expense and see the budget change
  - create a trip with an itinerary item
  - log exercise and check off a habit
  - add a study entry and see the streak increase
- **CI gate:** type-check, lint, unit tests and Row-Level Security tests must pass before a merge to `main`. Playwright runs against the Vercel preview deploy.

---

## 7. Deployment

- **GitHub repo:**
  - pull requests get a Vercel preview deploy pointed at the dev Supabase project
  - a merge to `main` deploys to production
- **Database migrations** are version-controlled and applied by CI: to dev on pull requests and to prod on merge to `main`. The prod schema is never edited by hand.
- **Edge Functions and the push schedule** are deployed by CI along with migrations.

---

## 8. Out of scope for v1

- Family or household accounts, sharing, and roles
- Bank sync and CSV import
- File attachments (booking documents, receipts, medical files)
- An AI assistant or chat over the user's data
- Offline editing and sync
- Spanish UI or other translations
- Automatic exchange rates
- Body metrics (weight, blood pressure, sleep)
- Food or nutrition logging beyond count-based habits
- Tithing and offerings tracking, church callings, ministering and talks
- Recurring or scheduled transactions
- Push reminders for anything other than medications and appointments
- Native iOS or Android apps
- In-app data export or import (the backup in §4 covers data safety)

---

## 9. Done criteria (v1 is done when all of these hold)

**Platform**
1. The app is live on a production URL over HTTPS. It installs to the home screen on Android and iOS (16.4 or later) and runs standalone, without the browser address bar.
2. A Lighthouse PWA audit of the production build shows the app as installable with no errors.
3. Signing in requires Google plus a TOTP code. With the MFA step skipped, every data request returns no rows or is denied, and an automated test proves it.
4. The Row-Level Security test suite passes for every table: user A can't read or change any of user B's rows.

**Finances**
5. With a 100,000 food budget in the home currency, logging expenses of 30,000 in the home currency and 50 USD at a rate of 500 shows 55,000 spent and 45,000 remaining, both on the dashboard and on the budget screen.
6. A savings goal with a target of 1,000 and contributions of 250 shows 25% progress. A debt of 5,000 with one 500 payment shows 4,500 remaining.
7. The month view shows a spending-by-category chart that matches the summed transactions.

**Trips**
8. A trip can be created with dates, at least two itinerary days, a booking and a packing list copied from a template. Checking off packing items persists after a reload.
9. An expense linked to a trip appears in that trip's actual spending, converted to the home currency, and the trip budget shows planned against actual.

**Health**
10. A logged exercise session appears in the weekly-minutes chart for the correct week.
11. A count habit with a goal of 8 that's checked in 8 times today is marked complete for today, and the calendar view reflects it.
12. A medication scheduled for 08:00 sends a push notification to an installed device within 5 minutes of 08:00, and the dose can be marked taken from the app.
13. An appointment produces a push reminder at the configured lead time and appears on the dashboard within 7 days of it.
14. The dental view shows only dental appointments. After a cleaning is logged with a 6-month interval, the next-cleaning-due date is 6 months later.
15. No notification text contains a medication name or appointment reason.

**Gospel**
16. Logging study on 3 consecutive days shows a streak of 3. Skipping a day resets it to 0, and the longest streak still shows 3.
17. Marking items done in a 10-item reading plan updates its progress percentage. Today's next item appears on the dashboard.
18. Journal entries can be found by a word in their text and by tag.

**Engineering**
19. CI runs type-check, lint, unit tests and Row-Level Security tests on every pull request and blocks the merge on failure. Playwright smoke tests (one per area) pass against a preview deploy.
20. Migrations deploy dev to prod through CI only. Dev and prod use separate Supabase projects.
21. A scheduled encrypted backup has run successfully, and a restore into a scratch project has been done once.
22. The owner has used the app for 14 consecutive days for real entries in all four areas, which is the proof-of-concept test.

---

## 10. Risks and open questions

- **Time budget.** At about 10 hrs/week, v1 is roughly a 10–14 week effort. Suggested build order, with each step shippable:
  1. auth and security base with Row-Level Security tests
  2. Finances
  3. Gospel, the smallest area and a good daily-use driver
  4. Health
  5. Trips
  6. dashboard and charts
  7. push reminders

  If the schedule slips, cut charts before cutting areas.
- **iOS push** works only for a PWA installed to the home screen, on iOS 16.4 or later. This needs early verification on the owner's device.
- **Supabase free tier** may pause inactive projects and limits backups. Check the current plan terms before relying on the free tier for prod.
- **Time zones** matter for streaks, habits and dose times. Store times in UTC, evaluate "today" in the user's set time zone, and cover this in tests.
- **Open:** the exact starter category list and the default habits are to be decided during the Finances and Health work.
