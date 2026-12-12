import { TimerIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

export function AppHeader({
  action,
  linkToHome,
  pending,
}: {
  action?: ReactNode;
  linkToHome?: boolean;
  pending?: boolean;
}) {
  const brand = (
    <>
      <span className="grid size-8 shrink-0 place-items-center rounded-md bg-primary text-primary-foreground">
        <TimerIcon aria-hidden="true" size={19} />
      </span>
      Tandaan
    </>
  );

  return (
    <header className="border-line border-b bg-surface">
      <div className="app-container flex min-h-16 items-center justify-between gap-2">
        {pending ? (
          <h1 className="flex items-center gap-2.5 font-semibold text-xl tracking-tight">
            {brand}
          </h1>
        ) : linkToHome ? (
          <Link
            className="flex min-h-11 items-center gap-2.5 rounded-md font-semibold text-xl tracking-tight focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
            href="/"
          >
            {brand}
          </Link>
        ) : (
          <div className="flex items-center gap-2.5 font-semibold text-xl tracking-tight">
            {brand}
          </div>
        )}
        {action}
      </div>
    </header>
  );
}
