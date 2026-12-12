"use client";

import { type FormEvent, useId, useState } from "react";
import { z } from "zod";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import {
  readProblem,
  requestPasswordResetEmail,
  requestVerificationEmail,
} from "../lib/session";
import { useBrowserSession } from "./session-boundary";

const emailSchema = z
  .string()
  .trim()
  .max(254)
  .pipe(z.email({ pattern: z.regexes.html5Email }));
export function SignupForm() {
  return (
    <AccountLinkRequestForm
      action={requestVerificationEmail}
      sendLabel="Send verification email"
      resendLabel="Resend verification email"
      neutralMessage="If this address can receive a verification link, we’ll send one."
      retryMessage="Your session was refreshed. Try sending the verification email again."
    />
  );
}

export function PasswordResetRequestForm() {
  return (
    <AccountLinkRequestForm
      action={requestPasswordResetEmail}
      sendLabel="Send reset link"
      resendLabel="Resend reset link"
      neutralMessage="If this address has a verified Account, we’ll send a reset link."
      retryMessage="Your session was refreshed. Try sending the reset link again."
    />
  );
}

function AccountLinkRequestForm({
  action,
  sendLabel,
  resendLabel,
  neutralMessage,
  retryMessage,
}: {
  action: (email: string, csrf: string) => Promise<void>;
  sendLabel: string;
  resendLabel: string;
  neutralMessage: string;
  retryMessage: string;
}) {
  const { getCsrfToken, refreshCsrf } = useBrowserSession();
  const emailId = useId();
  const [email, setEmail] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const address = emailSchema.safeParse(email);
    if (!address.success) {
      setError("Enter a valid email address.");
      return;
    }

    setError("");
    setPending(true);
    try {
      const token = await getCsrfToken();
      await action(address.data, token);
      setSubmitted(true);
    } catch (failure) {
      const problem = readProblem(failure);
      if (problem?.type === "/api/problems/csrf-rejected") {
        try {
          const refreshed = await refreshCsrf();
          setError(
            refreshed
              ? retryMessage
              : "Couldn’t refresh your session. Try again.",
          );
        } catch {
          setError("Couldn’t refresh your session. Try again.");
        }
      } else if (problem?.type === "/api/problems/validation-failed") {
        setError("Enter a valid email address.");
      } else if (problem?.type === "/api/problems/rate-limited") {
        setError("Try requesting a link again later.");
      } else {
        setError(
          "Couldn’t confirm the request. Check your inbox or try again.",
        );
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="space-y-3.5" onSubmit={send}>
      <div className="space-y-1.5">
        <label className="block font-medium text-sm" htmlFor={emailId}>
          Email address
        </label>
        <Input
          autoComplete="email"
          disabled={pending}
          id={emailId}
          name="email"
          onChange={(event) => {
            setEmail(event.target.value);
            setSubmitted(false);
            setError("");
          }}
          required
          type="email"
          value={email}
        />
      </div>
      {error && (
        <p className="feedback" role="alert">
          {error}
        </p>
      )}
      {submitted && (
        <p className="feedback" role="status">
          {neutralMessage}
        </p>
      )}
      <Button className="w-full" disabled={pending} type="submit">
        {pending ? "Sending…" : submitted ? resendLabel : sendLabel}
      </Button>
    </form>
  );
}
