import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import type { Metadata } from "next";
import "./globals.css";
import { ThemeProvider } from "next-themes";
import { SessionBoundary } from "./session-boundary";

export const metadata: Metadata = {
  title: "Tandaan",
  description: "Record and review how you spend your time.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${GeistSans.variable} ${GeistMono.variable} min-h-dvh bg-background font-sans text-foreground antialiased`}
      >
        <ThemeProvider disableTransitionOnChange storageKey="tandaan-theme">
          <SessionBoundary>{children}</SessionBoundary>
        </ThemeProvider>
      </body>
    </html>
  );
}
