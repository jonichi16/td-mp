import Link from "next/link";
import { PasswordResetRequestForm } from "../account-link-request-form";

export default function ForgotPassword() {
  return (
    <main className="mx-auto max-w-lg space-y-5 p-8">
      <h1 className="font-semibold text-3xl">Reset your password</h1>
      <PasswordResetRequestForm />
      <Link className="block underline" href="/sign-in">
        Sign in
      </Link>
    </main>
  );
}
