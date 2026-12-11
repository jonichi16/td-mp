"use client";

import { Button } from "../components/ui/button";
import { useBrowserSession } from "./session-boundary";

export function SessionCheck() {
  const { status, timeZoneSaveConfirmed, refreshSession } = useBrowserSession();
  if (status === "checking") return <p role="status">Checking your session…</p>;
  if (status === "unavailable") {
    return (
      <>
        <p role="status">
          {timeZoneSaveConfirmed
            ? "Time zone saved. Couldn’t refresh your session."
            : "Couldn’t check your session."}
        </p>
        <Button onClick={refreshSession}>
          {timeZoneSaveConfirmed ? "Retry refresh" : "Check session again"}
        </Button>
      </>
    );
  }
  return null;
}
