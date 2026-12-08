import type { ComponentProps } from "react";

export function Input(props: Omit<ComponentProps<"input">, "className">) {
  return (
    <input
      {...props}
      data-slot="input"
      className="block h-10 w-full min-w-0 rounded-md border border-input bg-transparent px-3 py-2 text-base transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50"
    />
  );
}
