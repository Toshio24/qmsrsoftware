#!/usr/bin/env node
// PERMANENTLY erases every table in the database at DATABASE_URL: documents,
// records, users, signatures and the audit trail. There is no undo.
//
//   npm run db:wipe -- <database-host>
//
// The host must be typed out, so the command can't hit the wrong database by
// accident. Afterwards run `npx prisma migrate deploy` and `npm run db:seed`.
import "dotenv/config";
import pg from "pg";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}
const { hostname, pathname } = new URL(url);
if (process.argv[2] !== hostname) {
  console.error(`This would erase everything in "${pathname.slice(1)}" on ${hostname}.`);
  console.error(`To confirm, run: npm run db:wipe -- ${hostname}`);
  process.exit(1);
}

const client = new pg.Client({ connectionString: url });
await client.connect();
await client.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
await client.end();
console.log(`Erased ${pathname.slice(1)} on ${hostname}.`);
