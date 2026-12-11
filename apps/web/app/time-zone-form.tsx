"use client";

import { type FormEvent, useId, useState } from "react";
import { z } from "zod";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { readProblem, updateTimeZone } from "../lib/session";
import { useBrowserSession } from "./session-boundary";

const timeZoneInput = z.string().trim().min(1);

export function TimeZoneForm({ signal }: { signal: AbortSignal }) {
  const { getCsrfToken, refreshCsrf, refreshSession, applyTimeZoneUpdate } =
    useBrowserSession();
  const [suggestion] = useState(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone ?? "",
  );
  const [zones] = useState(() => Intl.supportedValuesOf?.("timeZone") ?? []);
  const [timeZone, setTimeZone] = useState(suggestion);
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
    const input = timeZoneInput.safeParse(timeZone);
    if (!input.success) {
      setFieldError("Enter a time zone.");
      return;
    }

    setPending(true);
    try {
      const csrf = await getCsrfToken({
        state: "signedIn",
        accountSignal: signal,
      });
      try {
        const ready = await updateTimeZone(input.data, csrf, signal);
        applyTimeZoneUpdate(ready, signal);
      } catch (failure) {
        if (signal.aborted) return;
        const problem = readProblem(failure);
        if (problem?.type === "/api/problems/validation-failed") {
          setFieldError(
            problem.errors?.find(({ pointer }) => pointer === "/timeZone")
              ?.detail ?? "Choose a named IANA time zone.",
          );
        } else if (problem?.type === "/api/problems/csrf-rejected") {
          const token = await refreshCsrf().catch(() => undefined);
          if (signal.aborted) return;
          setError(
            token
              ? "Your session was refreshed. Try saving your time zone again."
              : "Couldn’t check your session. Try again.",
          );
        } else {
          const current = await refreshSession();
          if (signal.aborted) return;
          if (current?.state === "ready") {
            applyTimeZoneUpdate(current, signal);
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

  return (
    <form className="space-y-2" onSubmit={save} noValidate>
      {suggestion && <p>Confirm your browser’s time zone or choose another.</p>}
      <label className="block font-medium" htmlFor={inputId}>
        Time zone
      </label>
      <Input
        id={inputId}
        list={optionsId}
        placeholder="e.g. Asia/Manila"
        value={timeZone}
        onChange={(event) => setTimeZone(event.target.value)}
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
      <Button type="submit" disabled={pending}>
        {pending ? "Saving time zone…" : "Save time zone"}
      </Button>
    </form>
  );
}
