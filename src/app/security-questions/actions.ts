"use server";

import { redirect } from "next/navigation";
import { db } from "@/lib/server/db";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { requireSignedIn } from "@/lib/auth/session";
import { writeAuditLog } from "@/lib/server/audit";
import { lockedMessage, passwordAccepted, passwordRejected, takePasswordAttempt } from "@/lib/server/attempts";
import { MIN_ANSWER_LENGTH, normalizeAnswer, SECURITY_QUESTIONS } from "@/lib/domain/securityQuestions";
import { AuditAction } from "@/generated/prisma/enums";

export type QuestionsState = { error?: string };

export async function saveQuestionsAction(_prev: QuestionsState, form: FormData): Promise<QuestionsState> {
  const sessionUser = await requireSignedIn();
  if (sessionUser.forcePasswordReset) redirect("/change-password");

  const text = (key: string) => String(form.get(key) ?? "");
  const questions = [text("question1"), text("question2")] as const;
  const answers = [normalizeAnswer(text("answer1")), normalizeAnswer(text("answer2"))] as const;
  if (!questions.every((q) => Object.hasOwn(SECURITY_QUESTIONS, q))) return { error: "Choose two questions." };
  if (questions[0] === questions[1]) return { error: "Choose two different questions." };
  if (answers.some((a) => a.length < MIN_ANSWER_LENGTH || a.length > 100)) {
    return { error: `Each answer needs ${MIN_ANSWER_LENGTH} to 100 characters.` };
  }
  if (answers[0] === answers[1]) return { error: "Give a different answer to each question." };

  // The password is asked for, so a screen left unlocked can't be used to
  // plant answers and take the account over later.
  const user = await db.user.findUniqueOrThrow({ where: { id: sessionUser.id } });
  const attempt = await takePasswordAttempt(user.id);
  if (!attempt.allowed) return { error: lockedMessage(attempt.minutes) };
  if (!(await verifyPassword(user.passwordHash, text("password")))) {
    await passwordRejected(user.id);
    return { error: "Your password is incorrect." };
  }
  await passwordAccepted(user.id);

  const [hash1, hash2] = await Promise.all(answers.map(hashPassword));
  await db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: {
        securityQuestion1: questions[0],
        securityAnswer1Hash: hash1,
        securityQuestion2: questions[1],
        securityAnswer2Hash: hash2,
      },
    });
    await writeAuditLog(tx, {
      entityType: "User",
      entityId: user.id,
      action: AuditAction.UPDATE,
      actor: sessionUser,
      reasonForChange: "Security questions set",
    });
  });

  redirect("/dashboard");
}
