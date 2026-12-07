import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Tandaan",
  description: "Record and review how you spend your time.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
