// Short-lived signed ticket the web app hands the browser so the sync server can
// tell who is connecting and to which document.

import crypto from "node:crypto";

export type CollabClaims = { documentId: string; userId: string; sessionId: string; exp: number };

function secret(): string {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 32) {
    throw new Error("SESSION_SECRET must be set to at least 32 characters.");
  }
  return value;
}

const sign = (payload: string) =>
  crypto.createHmac("sha256", secret()).update(`collab:${payload}`).digest("base64url");

export function createCollabToken(claims: Omit<CollabClaims, "exp">, ttlSeconds = 60 * 60 * 12): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = Buffer.from(JSON.stringify({ ...claims, exp })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function verifyCollabToken(token: string): CollabClaims | null {
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
  const claims = JSON.parse(Buffer.from(payload, "base64url").toString()) as CollabClaims;
  return claims.exp > Date.now() / 1000 ? claims : null;
}
