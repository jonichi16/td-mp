import type { ComponentProps } from "react";

export function Button({
  type = "button",
  variant = "default",
  size = "default",
  className = "",
  ...props
}: ComponentProps<"button"> & {
  variant?: "default" | "destructive" | "outline" | "ghost";
  size?: "default" | "icon";
}) {
  const colors = {
    default: "bg-primary text-primary-foreground hover:bg-primary-hover",
    destructive: "bg-danger-surface text-danger hover:bg-danger/15",
    outline: "border border-input bg-surface text-foreground hover:bg-subtle",
    ghost: "text-muted-foreground hover:bg-subtle hover:text-foreground",
  };
  const sizes = {
    default: "min-h-11 px-3.5 py-2",
    icon: "size-11 shrink-0",
  };
  return (
    <button
      {...props}
      data-slot="button"
      type={type}
      className={`inline-flex cursor-pointer items-center justify-center gap-2 rounded-md text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 ${sizes[size]} ${colors[variant]} ${className}`}
    />
  );
}
