import { AccountScreen } from "../../components/account-screen";
import { AppHeader } from "../../components/app-header";
import { AccountPasswordForm } from "../account-password-form";

export default function VerifyEmail() {
  return (
    <>
      <AppHeader linkToHome />
      <AccountScreen title="Choose a password">
        <AccountPasswordForm purpose="verification" />
      </AccountScreen>
    </>
  );
}
