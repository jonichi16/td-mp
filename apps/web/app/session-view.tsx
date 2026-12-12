"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { Button } from "../components/ui/button";
import { readProblem, type Session, signOut } from "../lib/session";
import { SignupForm } from "./account-link-request-form";
import { HistoryPanel } from "./history-panel";
import { useBrowserSession } from "./session-boundary";
import { SessionCheck } from "./session-check";
import { TimeZoneForm } from "./time-zone-form";
import { TimerPanel } from "./timer-panel";
import { createTrackingStore } from "./tracking-store";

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
  const { getCsrfToken, authenticationChanged, recoverAuthentication } =
    useBrowserSession();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsId = useId();

  async function leaveAccount() {
    setError("");
    setPending(true);
    try {
      const expectedSession = {
        state: "signedIn",
        accountSignal: signal,
      } as const;
      const token = await getCsrfToken(expectedSession);
      try {
        await signOut(token, signal);
        if (!signal.aborted) authenticationChanged("sign-out-confirmed");
      } catch (failure) {
        const message = await recoverAuthentication(
          expectedSession,
          readProblem(failure)?.type,
        );
        if (message && !signal.aborted) setError(message);
      }
    } catch {
      if (!signal.aborted) setError("Couldn’t check your session. Try again.");
    } finally {
      if (!signal.aborted) setPending(false);
    }
  }

  return (
    <section className="space-y-2">
      <h2 className="font-semibold text-xl">
        {session.state === "setupRequired"
          ? "Set up your time zone"
          : "Time tracking"}
      </h2>
      <p>{session.email}</p>
      {session.state === "setupRequired" ? (
        <TimeZoneForm signal={signal} />
      ) : (
        <>
          <Button
            aria-controls={settingsId}
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen(!settingsOpen)}
            variant="outline"
          >
            Account settings
          </Button>
          <div className="max-w-sm" hidden={!settingsOpen} id={settingsId}>
            <TimeZoneForm savedTimeZone={session.timeZone} signal={signal} />
          </div>
          <TrackingScreen signal={signal} timeZone={session.timeZone} />
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <Button disabled={pending} onClick={leaveAccount}>
        {pending ? "Signing out…" : "Sign out"}
      </Button>
    </section>
  );
}

function TrackingScreen({
  signal,
  timeZone,
}: {
  signal: AbortSignal;
  timeZone: string;
}) {
  const [store] = useState(createTrackingStore);
  return (
    <>
      <p>{timeZone}</p>
      <div
        className="grid items-start gap-4 lg:grid-cols-[minmax(0,19rem)_minmax(0,1fr)]"
        data-layout="tracking"
      >
        <TimerPanel signal={signal} store={store} />
        <HistoryPanel signal={signal} store={store} timeZone={timeZone} />
      </div>
    </>
  );
}
