import "dotenv/config";
import { db } from "../src/lib/server/db";
import { hashPassword } from "../src/lib/auth/password";

async function main() {
  const passwordHash = await hashPassword("E2e-Password-123!");
  for (const [username, fullName, role] of [
    ["e2e.qa", "Quinn Admin", "ADMIN"],
    ["alice", "Alice Author", "AUTHOR"],
    ["bob", "Bob Reviewer", "AUTHOR"],
    ["carol", "Carol Approver", "APPROVER"],
    ["audit", "Audrey Auditor", "AUDITOR_READONLY"],
  ] as const) {
    await db.user.upsert({
      where: { username },
      update: {},
      create: {
        username, fullName, role, email: `${username}@example.test`, passwordHash,
        securityQuestion1: "first_pet", securityAnswer1Hash: await hashPassword("rex the dog"),
        securityQuestion2: "birth_city", securityAnswer2Hash: await hashPassword("springfield"),
      },
    });
  }
  await db.$disconnect();
}
void main();
