import { AccountPasswordForm } from "../account-password-form";

export default function VerifyEmail() {
  return (
    <main className="mx-auto max-w-lg space-y-5 p-8">
      <h1 className="font-semibold text-3xl">Choose a password</h1>
      <AccountPasswordForm purpose="verification" />
    </main>
  );
}
