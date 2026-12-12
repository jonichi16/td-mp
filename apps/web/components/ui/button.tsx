import type { ComponentProps } from "react";

export function Button({
  type = "button",
  variant = "default",
  ...props
}: Omit<ComponentProps<"button">, "className"> & {
  variant?: "default" | "destructive" | "outline";
}) {
  const colors = {
    default: "bg-primary text-primary-foreground hover:bg-primary/90",
    destructive: "bg-red-700 text-white hover:bg-red-800",
    outline: "border border-input hover:bg-foreground/10",
  };
  return (
    <button
      {...props}
      data-slot="button"
      type={type}
      className={`inline-flex h-10 items-center justify-center rounded-md px-4 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 ${colors[variant]}`}
    />
  );
}
