"use client";

import { type FormEvent, useState } from "react";
import { z } from "zod";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { readProblem, requestVerificationEmail } from "../lib/session";
import { useBrowserSession } from "./session-boundary";

const emailSchema = z
  .string()
  .trim()
  .max(254)
  .pipe(z.email({ pattern: z.regexes.html5Email }));
const neutralMessage =
  "If this address can receive a verification link, we’ll send one.";

export function SignupForm() {
  const { getCsrfToken, refreshCsrf } = useBrowserSession();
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
      await requestVerificationEmail(address.data, token);
      setSubmitted(true);
    } catch (failure) {
      const problem = readProblem(failure);
      if (problem?.type === "/api/problems/csrf-rejected") {
        try {
          const refreshed = await refreshCsrf();
          setError(
            refreshed
              ? "Your session was refreshed. Try sending the verification email again."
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
    <form className="max-w-sm space-y-3" onSubmit={send}>
      <h2 className="font-semibold text-xl">Create an Account</h2>
      <label className="block font-medium" htmlFor="signup-email">
        Email address
      </label>
      <Input
        autoComplete="email"
        disabled={pending}
        id="signup-email"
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
      {error && <p role="alert">{error}</p>}
      {submitted && <p role="status">{neutralMessage}</p>}
      <Button disabled={pending} type="submit">
        {pending
          ? "Sending…"
          : submitted
            ? "Resend verification email"
            : "Send verification email"}
      </Button>
    </form>
  );
}
