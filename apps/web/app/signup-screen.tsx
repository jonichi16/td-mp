import Link from "next/link";
import type { ReactNode } from "react";
import { AccountScreen } from "../components/account-screen";
import { SignupForm } from "./account-link-request-form";

export function SignupScreen({ children }: { children?: ReactNode }) {
  return (
    <AccountScreen
      title="Create an Account"
      description="Record and review how you spend your time."
    >
      {children}
      <SignupForm />
      <p className="border-line border-t pt-4 text-muted-foreground text-sm">
        Already have an Account?{" "}
        <Link className="app-link" href="/sign-in">
          Sign in
        </Link>
      </p>
    </AccountScreen>
  );
}
