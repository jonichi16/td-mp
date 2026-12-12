"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import {
  completePasswordReset,
  completeVerification,
  readProblem,
} from "../lib/session";
import { useBrowserSession } from "./session-boundary";

const linkToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const passwordSchema = z.string().refine((password) => {
  const length = Array.from(password).length;
  return length >= 15 && length <= 128;
});

type AccountLink = { revision: number; token: string | null };

const linkForm = {
  verification: {
    complete: completeVerification,
    linkName: "verification link",
    passwordLabel: "Password",
    submitLabel: "Create Account",
    freshLink: "/signup",
    csrfRetry: "Your session was refreshed. Try creating your Account again.",
    uncertain: "Couldn’t confirm whether your Account was created.",
    signInHint:
      "If your Account was created, try signing in with the password you just chose.",
  },
  reset: {
    complete: completePasswordReset,
    linkName: "reset link",
    passwordLabel: "New password",
    submitLabel: "Reset password",
    freshLink: "/forgot-password",
    csrfRetry: "Your session was refreshed. Try resetting your password again.",
    uncertain: "Couldn’t confirm whether your password was reset.",
    signInHint: "Try signing in with the password you just chose.",
  },
} as const;

export function AccountPasswordForm({
  purpose,
}: {
  purpose: keyof typeof linkForm;
}) {
  const reset = purpose === "reset";
  const form = linkForm[purpose];
  const router = useRouter();
  const {
    session,
    status,
    getCsrfToken,
    refreshCsrf,
    refreshSession,
    authenticationChanged,
  } = useBrowserSession();
  const revision = useRef(0);
  const mounted = useRef(false);
  const [link, setLink] = useState<AccountLink>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [outcome, setOutcome] = useState<"confirmed" | "uncertain">();

  useEffect(() => {
    mounted.current = true;

    function readFragment(clearOnBack = false) {
      const { hash, pathname, search } = window.location;
      if (!hash && revision.current && !clearOnBack) return;

      const parsed = linkToken.safeParse(hash.slice(1));
      if (hash) {
        window.history.replaceState(
          window.history.state,
          "",
          pathname + search,
        );
      }
      revision.current += 1;
      setLink({
        revision: revision.current,
        token: parsed.success ? parsed.data : null,
      });
      setError("");
      setPending(false);
      setOutcome(undefined);
    }

    const fragmentChanged = () => readFragment();
    const historyChanged = () => readFragment(true);

    readFragment();
    window.addEventListener("hashchange", fragmentChanged);
    window.addEventListener("popstate", historyChanged);
    window.addEventListener("pageshow", fragmentChanged);

    return () => {
      mounted.current = false;
      window.removeEventListener("hashchange", fragmentChanged);
      window.removeEventListener("popstate", historyChanged);
      window.removeEventListener("pageshow", fragmentChanged);
    };
  }, []);

  async function choosePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!link?.token) return;
    const submittedLink = link;

    const isCurrent = () =>
      mounted.current &&
      revision.current === link.revision &&
      !window.location.hash;
    const password = passwordSchema.safeParse(
      new FormData(event.currentTarget).get("password"),
    );
    if (!password.success) {
      setError("Use 15 to 128 characters.");
      return;
    }

    setError("");
    setPending(true);
    function reportUncertainOutcome() {
      authenticationChanged();
      if (isCurrent()) {
        setLink({ ...submittedLink, token: null });
        setOutcome("uncertain");
      }
    }

    try {
      const csrf = await getCsrfToken();
      if (!isCurrent()) return;

      try {
        await form.complete(link.token, password.data, csrf);
        authenticationChanged();
        if (!isCurrent()) return;
        if (reset) {
          setLink({ ...link, token: null });
          setOutcome("confirmed");
        } else {
          router.replace("/");
        }
      } catch (failure) {
        const problem = readProblem(failure);
        if (!problem || problem.status >= 500) {
          reportUncertainOutcome();
          return;
        }
        if (!isCurrent()) return;

        switch (problem.type) {
          case "/api/problems/validation-failed":
            setError(
              problem.errors?.find(({ pointer }) => pointer === "/password")
                ?.detail ?? "Choose another password.",
            );
            break;
          case "/api/problems/invalid-link":
          case "/api/problems/account-already-exists":
            setLink({ ...link, token: null });
            setError(problem.detail ?? `This ${form.linkName} is unusable.`);
            break;
          case "/api/problems/csrf-rejected": {
            const refreshed = await refreshCsrf();
            if (isCurrent()) {
              setError(
                refreshed
                  ? form.csrfRetry
                  : "Couldn’t refresh your session. Try again.",
              );
            }
            break;
          }
          default:
            reportUncertainOutcome();
        }
      }
    } catch {
      if (isCurrent()) setError("Couldn’t check your session. Try again.");
    } finally {
      if (isCurrent()) setPending(false);
    }
  }

  if (!link)
    return (
      <p className="text-muted-foreground text-sm" role="status">
        Opening {form.linkName}…
      </p>
    );
  const signedOut = status === "available" && session?.state === "signedOut";

  return (
    <>
      {!link.token && !error && !outcome && (
        <p className="feedback">This {form.linkName} is unusable.</p>
      )}
      {error && (
        <p className="feedback" role="alert">
          {error}
        </p>
      )}
      {outcome && (
        <section className="space-y-3">
          {outcome === "uncertain" && (
            <p className="feedback" role="status">
              {form.uncertain}
            </p>
          )}
          {outcome === "confirmed" && (
            <p className="feedback" role="status">
              {signedOut
                ? "Password reset. Sign in with your new password."
                : "Password reset."}
            </p>
          )}
          {status === "checking" && (
            <p className="text-muted-foreground text-sm" role="status">
              Checking your session…
            </p>
          )}
          {status === "unavailable" && (
            <>
              <p>Couldn’t check your session.</p>
              <Button onClick={refreshSession}>Check session again</Button>
            </>
          )}
          {outcome === "uncertain" && signedOut && <p>{form.signInHint}</p>}
          {status === "available" &&
            session &&
            session.state !== "signedOut" && (
              <>
                <p>Currently signed in as {session.email}.</p>
                <Link className="app-link text-sm" href="/">
                  {session.state === "setupRequired"
                    ? "Continue to time-zone setup"
                    : "Continue to Tandaan"}
                </Link>
              </>
            )}
        </section>
      )}
      {link.token && (
        <form
          className="space-y-3.5"
          key={link.revision}
          onSubmit={choosePassword}
        >
          <label
            className="mb-1.5 block font-medium text-sm"
            htmlFor="account-password"
          >
            {form.passwordLabel}
          </label>
          <Input
            aria-describedby="password-length"
            autoComplete="new-password"
            id="account-password"
            name="password"
            required
            type="password"
          />
          <p className="text-muted-foreground text-sm" id="password-length">
            Use 15 to 128 characters.
          </p>
          <Button className="w-full" disabled={pending} type="submit">
            {pending ? "Checking…" : form.submitLabel}
          </Button>
        </form>
      )}
      <Link className="app-link block w-fit text-sm" href={form.freshLink}>
        Request a fresh link
      </Link>
      {(!reset || !outcome || signedOut) && (
        <Link className="app-link block w-fit text-sm" href="/sign-in">
          Sign in
        </Link>
      )}
      {!reset && (
        <Link className="app-link block w-fit text-sm" href="/forgot-password">
          Forgot password?
        </Link>
      )}
    </>
  );
}
