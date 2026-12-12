import { AccountScreen } from "../../components/account-screen";
import { AppHeader } from "../../components/app-header";
import { AccountPasswordForm } from "../account-password-form";

export default function ResetPassword() {
  return (
    <>
      <AppHeader linkToHome />
      <AccountScreen title="Reset your password">
        <AccountPasswordForm purpose="reset" />
      </AccountScreen>
    </>
  );
}
