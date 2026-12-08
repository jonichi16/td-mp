"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { completeVerification, readProblem } from "../../lib/session";
import { useBrowserSession } from "../session-boundary";

const verificationToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const passwordSchema = z.string().refine((password) => {
  const length = Array.from(password).length;
  return length >= 15 && length <= 128;
});

type VerificationLink = { revision: number; token: string | null };

export function PasswordForm() {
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
  const [link, setLink] = useState<VerificationLink>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [recovering, setRecovering] = useState(false);

  useEffect(() => {
    mounted.current = true;

    function readFragment(clearOnBack = false) {
      const { hash, pathname, search } = window.location;
      if (!hash && revision.current && !clearOnBack) return;

      const parsed = verificationToken.safeParse(hash.slice(1));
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
      setRecovering(false);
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
    try {
      const csrf = await getCsrfToken();
      if (!isCurrent()) return;

      try {
        await completeVerification(link.token, password.data, csrf);
        authenticationChanged();
        if (isCurrent()) router.replace("/");
      } catch (failure) {
        const problem = readProblem(failure);
        if (!problem) {
          authenticationChanged();
          if (isCurrent()) setRecovering(true);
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
            setError(problem.detail ?? "This verification link is unusable.");
            break;
          case "/api/problems/csrf-rejected": {
            const refreshed = await refreshCsrf();
            if (isCurrent()) {
              setError(
                refreshed
                  ? "Your session was refreshed. Try creating your Account again."
                  : "Couldn’t refresh your session. Try again.",
              );
            }
            break;
          }
          default:
            authenticationChanged();
            if (isCurrent()) setRecovering(true);
        }
      }
    } catch {
      if (isCurrent()) setError("Couldn’t check your session. Try again.");
    } finally {
      if (isCurrent()) setPending(false);
    }
  }

  if (!link) return <p role="status">Opening verification link…</p>;

  return (
    <>
      {!link.token && !error && <p>This verification link is unusable.</p>}
      {error && <p role="alert">{error}</p>}
      {recovering && (
        <section className="space-y-3">
          <p role="status">
            Couldn’t confirm whether your Account was created.
          </p>
          {status === "checking" && <p role="status">Checking your session…</p>}
          {status === "unavailable" && (
            <>
              <p>Couldn’t check your session.</p>
              <Button onClick={refreshSession}>Check session again</Button>
            </>
          )}
          {status === "available" && session?.state === "signedOut" && (
            <p>
              If your Account was created, try signing in with the password you
              just chose.
            </p>
          )}
          {status === "available" &&
            session &&
            session.state !== "signedOut" && (
              <>
                <p>Currently signed in as {session.email}.</p>
                <Link className="block underline" href="/">
                  {session.state === "setupRequired"
                    ? "Continue to time-zone setup"
                    : "Continue to Tandaan"}
                </Link>
              </>
            )}
        </section>
      )}
      {link.token && !recovering && (
        <form
          className="space-y-3"
          key={link.revision}
          onSubmit={choosePassword}
        >
          <label className="block font-medium" htmlFor="account-password">
            Password
          </label>
          <Input
            aria-describedby="password-length"
            autoComplete="new-password"
            id="account-password"
            name="password"
            required
            type="password"
          />
          <p id="password-length">Use 15 to 128 characters.</p>
          <Button disabled={pending} type="submit">
            {pending ? "Checking…" : "Create Account"}
          </Button>
        </form>
      )}
      <Link className="block underline" href="/signup">
        Request a fresh link
      </Link>
      <Link className="block underline" href="/sign-in">
        Sign in
      </Link>
    </>
  );
}
