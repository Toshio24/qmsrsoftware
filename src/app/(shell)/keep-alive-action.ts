"use server";

import { getSession, hasSession } from "@/lib/auth/session";

/** Called while someone is actively using an editor; reading the session
 * refreshes its idle timer. Returns false once the session has ended. */
export async function keepAliveAction(): Promise<boolean> {
  return (await getSession()) !== null;
}

export async function sessionStandsAction(): Promise<boolean> {
  return hasSession();
}
