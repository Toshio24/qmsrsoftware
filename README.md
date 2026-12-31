# Quality System

In-house medical device QMS: the Design Development File (ISO 13485 §7.3) as
collaborative controlled documents with review and electronic approval, linked
design-control and risk records, and quality operations (CAPA, nonconformance,
complaints, audits, management review, suppliers, training, equipment).

## Run locally

```sh
cp .env.example .env            # set DATABASE_URL and SESSION_SECRET
docker compose up -d db
npm install
npx prisma migrate deploy
npm run db:seed                 # prints the temporary admin password
npm run dev                     # web on :3000, sync server on :1234
```

## How documents work

1. **Design Development File** lists every roadmap record for the selected product. Device
   traits set what applies; Quality can override with a recorded justification.
2. A document is written together in real time. The sync server saves each change,
   with the signed-in author, before applying it. **History** replays that log.
3. The author picks reviewers and one final approver and signs with their
   password. The content is frozen and hashed (SHA-256).
4. Reviewers sign or send it back. The approver, who can't have written in that
   revision, approves or rejects.
5. An approved revision never changes. New work starts the next revision letter.

A test report can't be submitted until its protocol is approved.

## Records and the trace matrix

Records can be seen as a table or a board, and the trace matrix as a map, a
table or document by document. A document's **Links** tab can build links from
its tables: give each row an ID and fill in "Traces to" or "Satisfies", then
preview and **Sync to trace matrix**.

## Vendors

Candidate CMOs, CDMOs and suppliers are compared on a weighted scorecard, with
their questionnaire answers, audits and quality agreement, and a list of what is
still missing. They are the same supplier records used elsewhere. Every save of
an assessment is kept. Auditing a vendor means rating each line of a
checklist (`src/lib/domain/auditChecklist.ts`), which gives the audit's score.

The tracking list shows each candidate's stage, contact, follow-up date and
contact log, and downloads as CSV.

## Timeline

One Gantt chart per product, with lanes, plus a company-wide view. Drag to move
or stretch events and drag from an event's dot to make another follow it.
Deleted events are hidden but kept in the history.

## Deploy

Two processes share one Postgres database:

- **Web app** (Vercel): `DATABASE_URL`, `SESSION_SECRET`, `COLLAB_URL`.
- **Sync server** (any always-on host; see `collab/Dockerfile`): `DATABASE_URL`,
  `SESSION_SECRET`, `PORT`. It must be served over TLS (`wss://`).

`npm run build` applies pending migrations.

### Starting from an empty database

The 2026-12 rewrite replaced the old migrations, so a database from before it
must be erased before the first deploy. This is permanent:

```sh
DATABASE_URL="<that database>" npm run db:wipe -- <its host>
DATABASE_URL="<that database>" npx prisma migrate deploy
DATABASE_URL="<that database>" npm run db:seed
```

## Before relying on it for regulated records

Software alone doesn't make a system compliant. ISO 13485 §4.1.6 and FDA require
you to validate it for your intended use, and 21 CFR 11.100(c) requires a
certification to FDA before using electronic signatures. Also set up and test
database backups, and run the app with a database role that doesn't own the
tables, so the protective triggers can't be dropped by the application.

## Tests

- `npm run test:suggestions`: fuzzes Suggesting mode (no server needed).
- `npm run test:e2e`: the whole workflow in a real browser. Needs `npm run dev` and an empty local database.
- `node e2e/records.mjs`: every record type, signatures, status rules, hostile input. Run after `test:e2e`.
- `node e2e/failures.mjs`: permissions, forged requests, outages, numbering and traceability. Run after `test:e2e`; set `SYNC_PID_FILE` to include the sync-server outage.
- `node e2e/security.mjs`: password guessing, sessions, forged signatures, exports, paste and drop. Run after `test:e2e`.
- `node e2e/recovery.mjs`: lockout, security questions and the administrator's controls. Run after `test:e2e`.
- `node e2e/trace.mjs`: building links from document tables, and the trace map. Run after `test:e2e`.
- `node e2e/vendors.mjs`: adding, scoring and comparing vendors and their documents. Run after `test:e2e`.
- `node e2e/timeline.mjs`: events, moving and stretching, links between events. Run after `test:e2e`.
- `node e2e/crawl.mjs`: clicks every link and button as each role. Slow (over 10 minutes).
- `node e2e/audit.mjs`: every page per role at phone to desktop widths, light and dark. Run last.
- `node e2e/browsers.mjs`: two people suggesting at once, in Chromium and WebKit. Run after `test:e2e`.

`patches/` holds fixes to two libraries, applied on `npm install`. Re-run these tests before upgrading either one.
