import Link from "next/link";
import { AccountScreen } from "../../components/account-screen";
import { AppHeader } from "../../components/app-header";
import { SessionCheck } from "../session-check";
import { SignInForm } from "./sign-in-form";

export default function SignIn() {
  return (
    <>
      <AppHeader linkToHome />
      <AccountScreen title="Sign in">
        <SessionCheck />
        <SignInForm />
        <div className="flex flex-wrap gap-x-5 gap-y-3 border-line border-t pt-4 text-sm">
          <Link className="app-link" href="/forgot-password">
            Forgot password?
          </Link>
          <Link className="app-link" href="/signup">
            Create an Account
          </Link>
        </div>
      </AccountScreen>
    </>
  );
}
