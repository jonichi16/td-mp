"use client";

import { type ReactNode, useLayoutEffect, useRef } from "react";

export function Dialog({
  children,
  labelId,
  open,
  onDismiss,
}: {
  children: ReactNode;
  labelId: string;
  open: boolean;
  onDismiss: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (open && dialog && !dialog.open) dialog.showModal();
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      aria-labelledby={labelId}
      className="m-auto max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-md rounded-lg border border-input bg-background p-5 text-foreground backdrop:bg-black/50"
      onCancel={(event) => {
        event.preventDefault();
        onDismiss();
      }}
      ref={ref}
    >
      {children}
    </dialog>
  );
}
