import "dotenv/config";
import crypto from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { hashPassword } from "../src/lib/auth/password";

// Creates the first administrator in an empty database. Nothing else is seeded.
async function main() {
  const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
  const db = new PrismaClient({ adapter });

  if (await db.user.findFirst()) {
    console.log("Users already exist — skipping seed.");
    return;
  }

  // Never a fixed default: either yours from ADMIN_PASSWORD or a random one.
  const password = process.env.ADMIN_PASSWORD || crypto.randomBytes(12).toString("base64url");
  await db.user.create({
    data: {
      username: "admin",
      fullName: "System Administrator",
      email: process.env.ADMIN_EMAIL || "admin@example.com",
      role: "ADMIN",
      passwordHash: await hashPassword(password),
      forcePasswordReset: true,
    },
  });

  console.log(`Created administrator "admin" with temporary password: ${password}`);
  console.log("You will be asked to change it at first sign-in.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => process.exit());
