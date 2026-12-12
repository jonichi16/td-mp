import Link from "next/link";
import { AccountScreen } from "../../components/account-screen";
import { AppHeader } from "../../components/app-header";
import { PasswordResetRequestForm } from "../account-link-request-form";

export default function ForgotPassword() {
  return (
    <>
      <AppHeader linkToHome />
      <AccountScreen
        title="Reset your password"
        description="Request a reset link using the email address for your Account."
      >
        <PasswordResetRequestForm />
        <p className="border-line border-t pt-4 text-sm">
          <Link className="app-link" href="/sign-in">
            Sign in
          </Link>
        </p>
      </AccountScreen>
    </>
  );
}
