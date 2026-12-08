"use client";

import { Button } from "../components/ui/button";
import { useBrowserSession } from "./session-boundary";
import { SignupForm } from "./signup-form";

export function SessionView() {
  const { session, status, refreshSession } = useBrowserSession();

  return (
    <>
      {status === "checking" && <p role="status">Checking your session…</p>}
      {status === "unavailable" && (
        <>
          <p role="status">Couldn’t check your session.</p>
          <Button onClick={refreshSession}>Check session again</Button>
        </>
      )}
      {session?.state === "signedOut" && (
        <>
          {status === "available" && <p role="status">You’re signed out.</p>}
          <SignupForm />
        </>
      )}
      {status === "available" && session?.state === "setupRequired" && (
        <section className="space-y-2">
          <h2 className="font-semibold text-xl">Set up your time zone</h2>
          <p>{session.email}</p>
        </section>
      )}
      {status === "available" && session?.state === "ready" && (
        <p>{session.email}</p>
      )}
    </>
  );
}
