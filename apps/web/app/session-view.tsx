"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "../components/ui/button";
import { readProblem, type Session, signOut } from "../lib/session";
import { useBrowserSession } from "./session-boundary";
import { SessionCheck } from "./session-check";
import { SignupForm } from "./signup-form";

export function SessionView() {
  const { session, account, status } = useBrowserSession();

  return (
    <>
      <SessionCheck />
      {session?.state === "signedOut" && (
        <>
          {status === "available" && <p role="status">You’re signed out.</p>}
          <Link className="block underline" href="/sign-in">
            Sign in
          </Link>
          <SignupForm />
        </>
      )}
      {session && session.state !== "signedOut" && account && (
        <div hidden={status !== "available"}>
          <PrivateAccount
            key={account.revision}
            session={session}
            signal={account.signal}
          />
        </div>
      )}
    </>
  );
}

function PrivateAccount({
  session,
  signal,
}: {
  session: Exclude<Session, { state: "signedOut" }>;
  signal: AbortSignal;
}) {
  const { writeToken, refreshCsrf, authenticationChanged } =
    useBrowserSession();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function leaveAccount() {
    setError("");
    setPending(true);
    try {
      const token = await writeToken(signal);
      try {
        await signOut(token, signal);
        if (!signal.aborted) authenticationChanged({ signedOut: true });
      } catch (failure) {
        if (signal.aborted) return;
        const problem = readProblem(failure);
        if (problem?.type === "/api/problems/csrf-rejected") {
          const refreshed = await refreshCsrf();
          if (refreshed && !signal.aborted) {
            setError("Your session was refreshed. Try signing out again.");
          }
        } else {
          setError("Couldn’t confirm sign-out. Try signing out again.");
          authenticationChanged();
        }
      }
    } catch {
      if (!signal.aborted) setError("Couldn’t check your session. Try again.");
    } finally {
      if (!signal.aborted) setPending(false);
    }
  }

  return (
    <section className="space-y-2">
      {session.state === "setupRequired" && (
        <h2 className="font-semibold text-xl">Set up your time zone</h2>
      )}
      <p>{session.email}</p>
      {error && <p role="alert">{error}</p>}
      <Button disabled={pending} onClick={leaveAccount}>
        {pending ? "Signing out…" : "Sign out"}
      </Button>
    </section>
  );
}
