"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { z } from "zod";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { readProblem, signIn } from "../../lib/session";
import { useBrowserSession } from "../session-boundary";

const credentialsSchema = z.object({
  email: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(256),
});
const invalidCredentials = "Email address or password is incorrect.";

export function SignInForm() {
  const router = useRouter();
  const { session, status, writeToken, refreshCsrf, authenticationChanged } =
    useBrowserSession();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (status === "available" && session && session.state !== "signedOut") {
      router.replace("/");
    }
  }, [router, session, status]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const parsed = credentialsSchema.safeParse({
      email: data.get("email"),
      password: data.get("password"),
    });
    if (!parsed.success) {
      setError(invalidCredentials);
      return;
    }

    setError("");
    setPending(true);
    try {
      const csrf = await writeToken("signedOut");
      try {
        await signIn(parsed.data.email, parsed.data.password, csrf);
        authenticationChanged();
      } catch (failure) {
        switch (readProblem(failure)?.type) {
          case "/api/problems/invalid-credentials":
            setError(invalidCredentials);
            break;
          case "/api/problems/rate-limited":
            setError("Try signing in again later.");
            break;
          case "/api/problems/csrf-rejected": {
            const refreshed = await refreshCsrf();
            setError(
              refreshed
                ? "Your session was refreshed. Try signing in again."
                : "Couldn’t check your session. Try again.",
            );
            break;
          }
          default:
            authenticationChanged();
            setError("Couldn’t confirm sign-in. Try signing in again.");
        }
      }
    } catch {
      setError("Couldn’t check your session. Try again.");
    } finally {
      setPending(false);
    }
  }

  if (session?.state !== "signedOut") return null;

  return (
    <form
      className="max-w-sm space-y-3"
      hidden={status !== "available"}
      onSubmit={submit}
    >
      <label className="block font-medium" htmlFor="sign-in-email">
        Email address
      </label>
      <Input
        autoComplete="username"
        id="sign-in-email"
        inputMode="email"
        name="email"
        required
        type="text"
      />
      <label className="block font-medium" htmlFor="sign-in-password">
        Password
      </label>
      <Input
        autoComplete="current-password"
        id="sign-in-password"
        name="password"
        required
        type="password"
      />
      {error && <p role="alert">{error}</p>}
      <Button disabled={pending} type="submit">
        {pending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}
