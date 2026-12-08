"use client";

import { Button } from "../components/ui/button";
import { useBrowserSession } from "./session-boundary";

export function SessionCheck() {
  const { status, refreshSession } = useBrowserSession();
  if (status === "checking") return <p role="status">Checking your session…</p>;
  if (status === "unavailable") {
    return (
      <>
        <p role="status">Couldn’t check your session.</p>
        <Button onClick={refreshSession}>Check session again</Button>
      </>
    );
  }
  return null;
}
