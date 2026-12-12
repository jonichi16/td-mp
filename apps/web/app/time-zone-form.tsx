"use client";

import { type FormEvent, type ReactNode, useId, useState } from "react";
import { z } from "zod";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { readProblem, updateTimeZone } from "../lib/session";
import { useBrowserSession } from "./session-boundary";

const timeZoneInput = z.string().trim().min(1);

export function TimeZoneForm({
  render,
  savedTimeZone,
  signal,
}: {
  render?: (form: ReactNode) => ReactNode;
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
  const [saveResult, setSaveResult] = useState<"confirmed" | "unconfirmed">();
  const timeZone = enteredZone ?? savedTimeZone ?? suggestion;
  const [pending, setPending] = useState(false);
  const [fieldError, setFieldError] = useState("");
  const [error, setError] = useState("");
  const inputId = useId();
  const optionsId = useId();
  const fieldErrorId = useId();

  function confirmSave() {
    setEnteredZone(undefined);
    setSaveResult("confirmed");
  }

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
        confirmSave();
        await reconcileTimeZoneUpdate(signal, { saved: ready });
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
          await reconcileTimeZoneUpdate(signal, {
            onSessionRead(current) {
              if (
                current.state === "ready" &&
                current.timeZone === input.data
              ) {
                confirmSave();
              } else {
                setSaveResult("unconfirmed");
              }
            },
          });
        }
      }
    } catch {
      if (!signal.aborted) setError("Couldn’t check your session. Try again.");
    } finally {
      if (!signal.aborted) setPending(false);
    }
  }

  const formError =
    saveResult === "unconfirmed"
      ? "Couldn’t confirm your time zone was saved. Try again."
      : error;

  // Keep the form state mounted when the settings dialog closes for a session check.
  const form = (
    <form className="space-y-3.5" onSubmit={save} noValidate>
      {!savedTimeZone && suggestion && (
        <p className="text-muted-foreground text-sm leading-relaxed">
          Confirm your browser’s time zone or choose another.
        </p>
      )}
      <label className="mb-1.5 block font-medium text-sm" htmlFor={inputId}>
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
        <p className="feedback" id={fieldErrorId} role="alert">
          {fieldError}
        </p>
      )}
      {formError && (
        <p className="feedback" role="alert">
          {formError}
        </p>
      )}
      {savedTimeZone !== undefined && saveResult === "confirmed" && (
        <p className="feedback" role="status">
          Time zone saved.
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? "Saving time zone…" : "Save time zone"}
      </Button>
    </form>
  );
  return render ? render(form) : form;
}
