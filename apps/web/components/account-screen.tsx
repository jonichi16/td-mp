import type { ReactNode } from "react";

export function AccountScreen({
  title,
  description,
  children,
}: {
  title?: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <main className="app-container py-8 sm:py-16">
      <div className="mx-auto max-w-md space-y-6 rounded-xl border border-line bg-surface p-5 sm:p-8">
        {title && (
          <div className="space-y-2">
            <h1 className="text-balance font-semibold text-3xl leading-tight tracking-tight">
              {title}
            </h1>
            {description && (
              <p className="text-pretty text-muted-foreground leading-relaxed">
                {description}
              </p>
            )}
          </div>
        )}
        {children}
      </div>
    </main>
  );
}
