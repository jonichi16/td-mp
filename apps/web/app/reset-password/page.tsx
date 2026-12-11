import { AccountPasswordForm } from "../account-password-form";

export default function ResetPassword() {
  return (
    <main className="mx-auto max-w-lg space-y-5 p-8">
      <h1 className="font-semibold text-3xl">Reset your password</h1>
      <AccountPasswordForm purpose="reset" />
    </main>
  );
}
