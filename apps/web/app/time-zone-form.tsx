"use client";

import { type FormEvent, useId, useState } from "react";
import { z } from "zod";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { readProblem, updateTimeZone } from "../lib/session";
import { useBrowserSession } from "./session-boundary";

const timeZoneInput = z.string().trim().min(1);

export function TimeZoneForm({
  savedTimeZone,
  signal,
}: {
  savedTimeZone?: string;
  signal: AbortSignal;
}) {
  const { getCsrfToken, recoverCsrf, reconcileTimeZoneUpdate } =
    useBrowserSession();
  const [suggestion] = useState(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone ?? "",
  );
  const [zones] = useState(() => Intl.supportedValuesOf?.("timeZone") ?? []);
  const [enteredZone, setEnteredZone] = useState<string>();
  const [saveResult, setSaveResult] = useState<{
    timeZone: string;
    uncertain?: boolean;
  }>();
  const timeZone = enteredZone ?? savedTimeZone ?? suggestion;
  const [pending, setPending] = useState(false);
  const [fieldError, setFieldError] = useState("");
  const [error, setError] = useState("");
  const inputId = useId();
  const optionsId = useId();
  const fieldErrorId = useId();

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldError("");
    setError("");
    setSaveResult(undefined);
    const input = timeZoneInput.safeParse(timeZone);
    if (!input.success) {
      setFieldError("Enter a time zone.");
      return;
    }

    setPending(true);
    try {
      const expectedSession = {
        state: "signedIn",
        accountSignal: signal,
      } as const;
      const csrf = await getCsrfToken(expectedSession);
      try {
        const ready = await updateTimeZone(input.data, csrf, signal);
        if (signal.aborted) return;
        setEnteredZone(undefined);
        setSaveResult({ timeZone: ready.timeZone });
        await reconcileTimeZoneUpdate(signal, ready);
      } catch (failure) {
        if (signal.aborted) return;
        const problem = readProblem(failure);
        if (problem?.type === "/api/problems/validation-failed") {
          setFieldError(
            problem.errors?.find(({ pointer }) => pointer === "/timeZone")
              ?.detail ?? "Choose a named IANA time zone.",
          );
        } else if (problem?.type === "/api/problems/csrf-rejected") {
          const message = await recoverCsrf(
            expectedSession,
            "Your session was refreshed. Try saving your time zone again.",
          );
          if (message && !signal.aborted) setError(message);
        } else {
          const current = await reconcileTimeZoneUpdate(signal);
          if (signal.aborted) return;
          if (
            current?.state === "ready" &&
            (savedTimeZone === undefined || current.timeZone === input.data)
          ) {
            setEnteredZone(undefined);
            setSaveResult({ timeZone: current.timeZone });
          } else if (savedTimeZone !== undefined) {
            setSaveResult({ timeZone: input.data, uncertain: true });
          } else {
            setError("Couldn’t confirm your time zone was saved. Try again.");
          }
        }
      }
    } catch {
      if (!signal.aborted) setError("Couldn’t check your session. Try again.");
    } finally {
      if (!signal.aborted) setPending(false);
    }
  }

  const confirmed =
    saveResult !== undefined && saveResult.timeZone === savedTimeZone;

  return (
    <form className="space-y-2" onSubmit={save} noValidate>
      {!savedTimeZone && suggestion && (
        <p>Confirm your browser’s time zone or choose another.</p>
      )}
      <label className="block font-medium" htmlFor={inputId}>
        Time zone
      </label>
      <Input
        id={inputId}
        list={optionsId}
        placeholder="e.g. Asia/Manila"
        value={timeZone}
        onChange={(event) => {
          setEnteredZone(event.target.value);
          setSaveResult(undefined);
        }}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        required
        disabled={pending}
        aria-invalid={Boolean(fieldError)}
        aria-describedby={fieldError ? fieldErrorId : undefined}
      />
      <datalist id={optionsId}>
        {zones.map((zone) => (
          <option key={zone} value={zone} />
        ))}
      </datalist>
      {fieldError && (
        <p id={fieldErrorId} role="alert">
          {fieldError}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {confirmed && <p role="status">Time zone saved.</p>}
      {!confirmed && saveResult?.uncertain && (
        <p role="alert">
          Couldn’t confirm your time zone was saved. Try again.
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? "Saving time zone…" : "Save time zone"}
      </Button>
    </form>
  );
}
