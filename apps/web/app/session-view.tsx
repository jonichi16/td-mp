"use client";

import { useEffect, useState } from "react";
import { getSession, type Session } from "../lib/session";
import { SignupForm } from "./signup-form";

const messages = {
  checking: "Checking your session…",
  unavailable: "Couldn’t check your session. Reload the page to try again.",
};

export function SessionView() {
  const [state, setState] = useState<Session | keyof typeof messages>(
    "checking",
  );

  useEffect(() => {
    const request = new AbortController();
    getSession(request.signal)
      .then((session) => {
        if (!request.signal.aborted) setState(session);
      })
      .catch(() => {
        if (!request.signal.aborted) setState("unavailable");
      });
    return () => request.abort();
  }, []);

  if (typeof state === "string") return <p role="status">{messages[state]}</p>;
  if (state.state === "signedOut") {
    return (
      <>
        <p role="status">You’re signed out.</p>
        <SignupForm />
      </>
    );
  }
  if (state.state === "setupRequired") {
    return (
      <section className="space-y-2">
        <h2 className="font-semibold text-xl">Set up your time zone</h2>
        <p>{state.email}</p>
      </section>
    );
  }
  return <p>{state.email}</p>;
}
