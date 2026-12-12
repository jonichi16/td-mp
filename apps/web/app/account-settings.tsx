"use client";

import { Settings2Icon, XIcon } from "lucide-react";
import { useTheme } from "next-themes";
import { type ReactNode, useState } from "react";
import { AppHeader } from "../components/app-header";
import { Button } from "../components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "../components/ui/dialog";
import { useBrowserSession } from "./session-boundary";
import { TimeZoneForm } from "./time-zone-form";

export function AccountSettings({
  children,
  email,
  signal,
  timeZone,
}: {
  children: ReactNode;
  email: string;
  signal: AbortSignal;
  timeZone: string;
}) {
  const { status } = useBrowserSession();
  const { theme, setTheme } = useTheme();
  const [open, setOpen] = useState(false);

  return (
    <TimeZoneForm
      savedTimeZone={timeZone}
      signal={signal}
      render={(form) => (
        <Dialog open={open && status === "available"} onOpenChange={setOpen}>
          <AppHeader
            action={
              <DialogTrigger asChild>
                <Button variant="ghost" className="text-foreground">
                  <Settings2Icon aria-hidden="true" size={18} />
                  Account settings
                </Button>
              </DialogTrigger>
            }
          />
          <DialogContent>
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1 pt-1">
                  <DialogTitle className="font-semibold text-xl tracking-tight">
                    Account settings
                  </DialogTitle>
                  <DialogDescription className="wrap-anywhere text-muted-foreground text-sm">
                    {email}
                  </DialogDescription>
                </div>
                <DialogClose asChild>
                  <Button
                    aria-label="Close account settings"
                    size="icon"
                    variant="ghost"
                  >
                    <XIcon aria-hidden="true" size={19} />
                  </Button>
                </DialogClose>
              </div>
              {form}
              <label className="block space-y-1.5 font-medium text-sm">
                <span>Appearance</span>
                <select
                  className="form-control"
                  disabled={!theme}
                  onChange={(event) => setTheme(event.currentTarget.value)}
                  value={theme ?? ""}
                >
                  {!theme && <option value="">Loading…</option>}
                  <option value="system">System</option>
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
                </select>
              </label>
              {children}
            </div>
          </DialogContent>
        </Dialog>
      )}
    />
  );
}
