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

function isDeleteBusy(phase: DeleteSubmission["phase"] | undefined) {
  return phase === "deleting" || phase === "checking";
}

export function DeleteTimeEntry({
  heading,
  signal,
  store,
  timeZone,
  trigger,
}: {
  heading: RefObject<HTMLHeadingElement | null>;
  signal: AbortSignal;
  store: TrackingStore;
  timeZone: string;
  trigger: RefObject<HTMLButtonElement | null>;
}) {
  const { getCsrfToken, recoverTrackingWriteSession, refreshSession, status } =
    useBrowserSession();
  const submission = useStore(store, (state) => state.deleteSubmission);
  const open = Boolean(submission);
  const phase = submission?.phase;
  const busy = isDeleteBusy(phase);
  const [confirmation, setConfirmation] = useState("");
  const cancel = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);

  useEffect(() => {
    if (open || status !== "available" || !returnFocus.current) return;
    returnFocus.current = false;
    const origin = trigger.current;
    const destination =
      origin?.isConnected && !origin.disabled ? origin : heading.current;
    destination?.focus();
    trigger.current = null;
  }, [heading, open, status, trigger]);

  function close() {
    const { deleteSubmission, deleteChecks } = store.getState();
    if (!deleteSubmission || isDeleteBusy(deleteSubmission.phase)) return;
    const checks = new Map(deleteChecks);
    if (deleteSubmission.phase === "check") {
      checks.set(deleteSubmission.entry.entryId, deleteSubmission);
    } else {
      checks.delete(deleteSubmission.entry.entryId);
    }
    returnFocus.current = true;
    store.setState({ deleteSubmission: undefined, deleteChecks: checks });
  }

  function confirmDeletion(pending: DeleteSubmission, message: string) {
    setConfirmation(message);
    trigger.current = null;
    returnFocus.current = true;
    store.setState(
      ({ deleteChecks, historyDate, historyReset, historyRevision }) => {
        const checks = new Map(deleteChecks);
        checks.delete(pending.entry.entryId);
        return {
          deleteSubmission: undefined,
          deleteChecks: checks,
          historyDate:
            historyDate ??
            (pending.historyReset === historyReset
              ? pending.historyDate
              : undefined),
          historyRevision: historyRevision + 1,
        };
      },
    );
  }

  function handleDeletionFailure(pending: DeleteSubmission, error: unknown) {
    if (signal.aborted) return;
    const type =
      error instanceof ApiProblemError ? error.problem.type : undefined;
    if (type === "/api/problems/not-found") {
      confirmDeletion(pending, "Time Entry was already absent.");
      return;
    }
    return { type };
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
      const failure = handleDeletionFailure(pending, error);
      if (!failure) return;
      if (
        failure.type === "/api/problems/authentication-required" ||
        failure.type === "/api/problems/setup-required"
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
    if (isDeleteBusy(phase)) return;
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
      if (!signal.aborted) confirmDeletion(pending, "Time Entry deleted.");
    } catch (error) {
      const failure = handleDeletionFailure(pending, error);
      if (!failure) return;
      const recovery = await recoverTrackingWriteSession(
        expectedSession,
        failure.type,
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
      {confirmation && (
        <p className="feedback mx-4 mb-3 sm:mx-5" role="status">
          {confirmation}
        </p>
      )}
      <Dialog
        open={open && status === "available"}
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
                <h2 className="font-semibold text-xl tracking-tight">
                  Delete Time Entry?
                </h2>
              </DialogTitle>
              <DialogDescription className="text-muted-foreground text-sm">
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
              {submission.message && (
                <p className="feedback" role="alert">
                  {submission.message}
                </p>
              )}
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
