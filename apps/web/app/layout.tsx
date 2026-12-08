import type { Metadata } from "next";
import "./globals.css";
import { SessionBoundary } from "./session-boundary";

export const metadata: Metadata = {
  title: "Tandaan",
  description: "Record and review how you spend your time.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body className="bg-background text-foreground">
        <SessionBoundary>{children}</SessionBoundary>
      </body>
    </html>
  );
}
