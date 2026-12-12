"use client";

import { useState } from "react";
import { AccountScreen } from "../components/account-screen";
import { AppHeader } from "../components/app-header";
import { Button } from "../components/ui/button";
import { readProblem, type Session, signOut } from "../lib/session";
import { AccountSettings } from "./account-settings";
import { HistoryPanel } from "./history-panel";
import { useBrowserSession } from "./session-boundary";
import { SessionCheck } from "./session-check";
import { SignupScreen } from "./signup-screen";
import { TimeZoneForm } from "./time-zone-form";
import { TimerPanel } from "./timer-panel";
import { createTrackingStore } from "./tracking-store";

export function SessionView() {
  const { session, account, status } = useBrowserSession();

  if (session?.state === "signedOut") {
    return (
      <>
        <AppHeader />
        <SignupScreen>
          <SessionCheck />
          {status === "available" && (
            <p className="sr-only" role="status">
              You’re signed out.
            </p>
          )}
        </SignupScreen>
      </>
    );
  }

  return (
    <>
      {status !== "available" && (
        <>
          <AppHeader pending />
          <AccountScreen>
            <SessionCheck />
          </AccountScreen>
        </>
      )}
      {session && account && (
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

  const signOutControls = (
    <div className="space-y-2 border-line border-t pt-4">
      {error && (
        <p className="feedback" role="alert">
          {error}
        </p>
      )}
      <Button disabled={pending} onClick={leaveAccount} variant="outline">
        {pending ? "Signing out…" : "Sign out"}
      </Button>
    </div>
  );

  if (session.state === "setupRequired") {
    return (
      <>
        <AppHeader />
        <AccountScreen
          title="Set up your time zone"
          description={session.email}
        >
          <TimeZoneForm signal={signal} />
          {signOutControls}
        </AccountScreen>
      </>
    );
  }

  return (
    <>
      <AccountSettings
        email={session.email}
        signal={signal}
        timeZone={session.timeZone}
      >
        {signOutControls}
      </AccountSettings>
      <TrackingScreen signal={signal} timeZone={session.timeZone} />
    </>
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
    <main className="app-container space-y-5 py-6 sm:space-y-6 sm:py-9">
      <h1 className="font-semibold text-3xl tracking-tight sm:text-[2.125rem]">
        Time tracking
      </h1>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] lg:gap-6">
        <TimerPanel signal={signal} store={store} />
        <HistoryPanel signal={signal} store={store} timeZone={timeZone} />
      </div>
    </main>
  );
}
