"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { z } from "zod";
import {
  completeVerification,
  getCsrf,
  getSession,
  readProblem,
  type Session,
} from "../../lib/session";

const verificationToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const passwordSchema = z.string().refine((password) => {
  const length = Array.from(password).length;
  return length >= 15 && length <= 128;
});

export function PasswordForm() {
  const router = useRouter();
  const initialized = useRef(false);
  const [token, setToken] = useState<string | null | undefined>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [previousSession, setPreviousSession] = useState<Session>();

  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    const { hash, pathname, search } = window.location;
    const parsed = verificationToken.safeParse(hash.slice(1));
    if (hash)
      window.history.replaceState(window.history.state, "", pathname + search);
    setToken(parsed.success ? parsed.data : null);
  }, []);

  async function reconcile(before: Session) {
    setPreviousSession(before);
    try {
      const current = await getSession();
      if (
        current.state !== "signedOut" &&
        (before.state === "signedOut" || before.email !== current.email)
      ) {
        router.replace("/");
        return;
      }

      setPreviousSession(undefined);
      if (current.state === "signedOut") {
        setToken(null);
        setError(
          "If your Account was created, try signing in with the password you just chose.",
        );
      } else {
        setError(
          "Couldn’t confirm that your Account was created. Try again or request a fresh link.",
        );
      }
    } catch {
      setError("Couldn’t check whether your Account was created.");
    }
  }

  async function choosePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;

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
      const csrf = await getCsrf();
      try {
        await completeVerification(token, password.data, csrf.token);
        router.replace("/");
      } catch (failure) {
        const problem = readProblem(failure);
        switch (problem?.type) {
          case "/api/problems/validation-failed":
            setError(
              problem.errors?.find(({ pointer }) => pointer === "/password")
                ?.detail ?? "Choose another password.",
            );
            break;
          case "/api/problems/invalid-link":
          case "/api/problems/account-already-exists":
            setToken(null);
            setError(problem.detail ?? "This verification link is unusable.");
            break;
          case "/api/problems/csrf-rejected":
            await getCsrf();
            setError(
              "Your session was refreshed. Try creating your Account again.",
            );
            break;
          default:
            await reconcile(csrf.session);
        }
      }
    } catch {
      setError("Couldn’t check your session. Try again.");
    } finally {
      setPending(false);
    }
  }

  if (token === undefined)
    return <p role="status">Opening verification link…</p>;

  return (
    <>
      {token === null && !error && <p>This verification link is unusable.</p>}
      {error && <p role="alert">{error}</p>}
      {previousSession && (
        <button
          className="rounded-md border px-4 py-2 font-medium disabled:opacity-60"
          disabled={pending}
          onClick={async () => {
            setError("");
            setPending(true);
            await reconcile(previousSession);
            setPending(false);
          }}
          type="button"
        >
          {pending ? "Checking your session…" : "Check session again"}
        </button>
      )}
      {token && (
        <form className="space-y-3" onSubmit={choosePassword}>
          <label className="block font-medium" htmlFor="account-password">
            Password
          </label>
          <input
            autoComplete="new-password"
            className="block w-full rounded-md border border-slate-400 px-3 py-2"
            aria-describedby="password-length"
            id="account-password"
            name="password"
            required
            type="password"
          />
          <p id="password-length">Use 15 to 128 characters.</p>
          <button
            className="rounded-md bg-slate-900 px-4 py-2 font-medium text-white disabled:opacity-60"
            disabled={pending || Boolean(previousSession)}
            type="submit"
          >
            {pending ? "Checking…" : "Create Account"}
          </button>
        </form>
      )}
      <Link className="block underline" href="/signup">
        Request a fresh link
      </Link>
    </>
  );
}
