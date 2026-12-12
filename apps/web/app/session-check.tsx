"use client";

import { Button } from "../components/ui/button";
import { useBrowserSession } from "./session-boundary";

export function SessionCheck() {
  const { status, timeZoneSaveConfirmed, refreshSession } = useBrowserSession();
  if (status === "checking") {
    return (
      <p className="text-muted-foreground text-sm" role="status">
        Checking your session…
      </p>
    );
  }
  if (status === "unavailable") {
    return (
      <div className="space-y-3">
        <p className="feedback" role="status">
          {timeZoneSaveConfirmed
            ? "Time zone saved. Couldn’t refresh your session."
            : "Couldn’t check your session."}
        </p>
        <Button onClick={refreshSession} variant="outline">
          {timeZoneSaveConfirmed ? "Retry refresh" : "Check session again"}
        </Button>
      </div>
    );
  }
  return null;
}
