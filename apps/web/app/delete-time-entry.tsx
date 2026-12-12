"use client";

import { type RefObject, useEffect, useRef, useState } from "react";
import { useStore } from "zustand";
import { Button } from "../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../components/ui/dialog";
import { ApiProblemError } from "../lib/api";
import { deleteTimeEntry, readTimeEntry } from "../lib/time-entry";
import { useBrowserSession } from "./session-boundary";
import type { DeleteSubmission, TrackingStore } from "./tracking-store";

const actionLabels = {
  confirm: "Delete",
  deleting: "Deleting…",
  checking: "Checking Time Entry…",
  check: "Check Time Entry",
  retry: "Retry Delete",
  changed: "Delete updated Time Entry",
} satisfies Record<DeleteSubmission["phase"], string>;

export function DeleteTimeEntry({
  heading,
  open,
  setOpen,
  signal,
  store,
  timeZone,
  trigger,
}: {
  heading: RefObject<HTMLHeadingElement | null>;
  open: boolean;
  setOpen: (open: boolean) => void;
  signal: AbortSignal;
  store: TrackingStore;
  timeZone: string;
  trigger: RefObject<HTMLButtonElement | null>;
}) {
  const { getCsrfToken, recoverTrackingWriteSession, refreshSession, status } =
    useBrowserSession();
  const submission = useStore(store, (state) => state.deleteSubmission);
  const phase = submission?.phase;
  const busy = phase === "deleting" || phase === "checking";
  const [confirmation, setConfirmation] = useState("");
  const cancel = useRef<HTMLButtonElement>(null);
  const resume = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);

  useEffect(() => {
    if (open || status !== "available" || !returnFocus.current) return;
    returnFocus.current = false;
    const origin = trigger.current;
    const destination =
      origin?.isConnected && !origin.disabled
        ? origin
        : (resume.current ?? heading.current);
    destination?.focus();
    trigger.current = null;
  }, [heading, open, status, trigger]);

  function close() {
    const phase = store.getState().deleteSubmission?.phase;
    if (phase === "deleting" || phase === "checking") return;
    if (phase !== "check") store.setState({ deleteSubmission: undefined });
    returnFocus.current = true;
    setOpen(false);
  }

  function confirmDeletion(message: string) {
    setConfirmation(message);
    store.setState(
      ({ deleteSubmission, historyDate, historyReset, historyRevision }) => ({
        deleteSubmission: undefined,
        historyDate:
          historyDate ??
          (deleteSubmission?.historyReset === historyReset
            ? deleteSubmission?.historyDate
            : undefined),
        historyRevision: historyRevision + 1,
      }),
    );
    trigger.current = null;
    returnFocus.current = true;
    setOpen(false);
  }

  async function checkEntry(pending: DeleteSubmission) {
    const { entry } = pending;
    store.setState({
      deleteSubmission: { ...pending, phase: "checking", message: undefined },
    });
    try {
      const current = await readTimeEntry(entry.entryId, signal);
      if (signal.aborted) return;
      store.setState({
        deleteSubmission:
          current.etag === entry.etag
            ? {
                ...pending,
                phase: "retry",
                message: "The Time Entry is unchanged. You can retry deletion.",
              }
            : {
                ...pending,
                entry: current,
                phase: "changed",
                message:
                  "The Time Entry changed since you opened it. Review the current version before deleting.",
              },
      });
    } catch (error) {
      if (signal.aborted) return;
      const type =
        error instanceof ApiProblemError ? error.problem.type : undefined;
      if (type === "/api/problems/not-found") {
        confirmDeletion("Time Entry was already absent.");
        return;
      }
      if (
        type === "/api/problems/authentication-required" ||
        type === "/api/problems/setup-required"
      ) {
        await refreshSession();
      }
      if (signal.aborted) return;
      store.setState({
        deleteSubmission: {
          ...pending,
          phase: "check",
          message:
            "Couldn’t check the Time Entry. Check again before retrying deletion.",
        },
      });
    }
  }

  async function actOnEntry() {
    const pending = store.getState().deleteSubmission;
    if (!pending || status !== "available" || signal.aborted) return;
    const { entry, phase } = pending;
    if (phase === "deleting" || phase === "checking") return;
    if (phase === "check") {
      await checkEntry(pending);
      return;
    }

    store.setState({
      deleteSubmission: { ...pending, phase: "deleting", message: undefined },
    });
    const expectedSession = {
      state: "signedIn",
      accountSignal: signal,
    } as const;
    let csrf: string;
    try {
      csrf = await getCsrfToken(expectedSession);
    } catch {
      if (!signal.aborted) {
        store.setState({
          deleteSubmission: {
            ...pending,
            message: "Couldn’t check your session. Try again.",
          },
        });
      }
      return;
    }
    if (signal.aborted) return;

    try {
      await deleteTimeEntry(entry, csrf, signal);
      if (!signal.aborted) confirmDeletion("Time Entry deleted.");
    } catch (error) {
      if (signal.aborted) return;
      const type =
        error instanceof ApiProblemError ? error.problem.type : undefined;
      if (type === "/api/problems/not-found") {
        confirmDeletion("Time Entry was already absent.");
        return;
      }
      const recovery = await recoverTrackingWriteSession(
        expectedSession,
        type,
        "Session refreshed. Try deleting again.",
      );
      if (signal.aborted) return;
      if (recovery) {
        store.setState({
          deleteSubmission: {
            ...pending,
            message:
              recovery.kind === "csrf"
                ? recovery.message
                : "Check your session, then try again.",
          },
        });
        return;
      }
      await checkEntry(pending);
    }
  }

  const formatEndpoint = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    dateStyle: "medium",
    timeStyle: "long",
  });

  return (
    <>
      {!open && phase === "check" && (
        <Button
          onClick={(event) => {
            trigger.current = event.currentTarget;
            setOpen(true);
          }}
          ref={resume}
          type="button"
        >
          Resume deletion
        </Button>
      )}
      {confirmation && <p role="status">{confirmation}</p>}
      <Dialog
        open={open && status === "available" && Boolean(submission)}
        onOpenChange={(next) => {
          if (!next) close();
        }}
      >
        {submission && (
          <DialogContent
            onOpenAutoFocus={(event) => {
              if (cancel.current?.disabled) return;
              event.preventDefault();
              cancel.current?.focus();
            }}
            onCloseAutoFocus={(event) => event.preventDefault()}
            onPointerDownOutside={(event) => event.preventDefault()}
          >
            <div className="space-y-3">
              <DialogTitle asChild>
                <h4 className="font-semibold text-lg">Delete Time Entry?</h4>
              </DialogTitle>
              <DialogDescription>
                This permanently removes the whole Time Entry from every day it
                appears in.
              </DialogDescription>
              <div>
                <p className="wrap-anywhere font-medium">
                  {submission.entry.description || "Time Entry"}
                </p>
                <p className="text-muted-foreground text-sm">
                  {formatEndpoint.format(new Date(submission.entry.startAt))} to{" "}
                  {formatEndpoint.format(new Date(submission.entry.endAt))}
                </p>
              </div>
              {submission.message && <p role="alert">{submission.message}</p>}
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  disabled={busy}
                  ref={cancel}
                  type="button"
                  onClick={close}
                  variant="outline"
                >
                  Cancel
                </Button>
                <Button
                  disabled={busy}
                  onClick={() => void actOnEntry()}
                  type="button"
                  variant={phase === "check" ? "outline" : "destructive"}
                >
                  {actionLabels[submission.phase]}
                </Button>
              </div>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
