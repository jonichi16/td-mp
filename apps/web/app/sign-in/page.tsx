import Link from "next/link";
import { SessionCheck } from "../session-check";
import { SignInForm } from "./sign-in-form";

export default function SignIn() {
  return (
    <main className="mx-auto max-w-2xl space-y-3 p-8">
      <h1 className="font-semibold text-3xl">Sign in</h1>
      <SessionCheck />
      <SignInForm />
      <Link className="block underline" href="/forgot-password">
        Forgot password?
      </Link>
      <Link className="block underline" href="/signup">
        Create an Account
      </Link>
    </main>
  );
}
