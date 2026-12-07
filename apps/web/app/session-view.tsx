"use client";

import { useEffect, useState } from "react";
import { getSession } from "../lib/session";

const messages = {
  checking: "Checking your session…",
  signedOut: "You’re signed out.",
  unavailable: "Couldn’t check your session. Reload the page to try again.",
};

export function SessionView() {
  const [state, setState] = useState<keyof typeof messages>("checking");

  useEffect(() => {
    const request = new AbortController();
    getSession(request.signal)
      .then((session) => {
        if (!request.signal.aborted) setState(session.state);
      })
      .catch(() => {
        if (!request.signal.aborted) setState("unavailable");
      });
    return () => request.abort();
  }, []);

  return <p role="status">{messages[state]}</p>;
}
