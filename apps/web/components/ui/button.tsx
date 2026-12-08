import type { ComponentProps } from "react";

export function Button({
  type = "button",
  ...props
}: Omit<ComponentProps<"button">, "className">) {
  return (
    <button
      {...props}
      data-slot="button"
      type={type}
      className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50"
    />
  );
}
