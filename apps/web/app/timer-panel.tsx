"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useStore } from "zustand";
import { Button } from "../components/ui/button";
import { ApiProblemError } from "../lib/api";
import {
  type CurrentTimer,
  readCurrentTimer,
  startTimer,
  stopTimer,
} from "../lib/timer";
import { useBrowserSession } from "./session-boundary";
import type { TrackingStore } from "./tracking-store";

type TimerSnapshot = CurrentTimer & { observedAt: number };

type WriteFeedback = { role: "status" | "alert"; message: string };

export function TimerPanel({
  signal,
  store,
}: {
  signal: AbortSignal;
  store: TrackingStore;
}) {
  const { getCsrfToken, recoverCsrf, refreshSession, status } =
    useBrowserSession();
  const online = useSyncExternalStore(
    subscribeToConnection,
    () => navigator.onLine,
    () => true,
  );
  const { snapshot, refreshing, refreshFailed, refresh } = useCurrentTimer(
    signal,
    online,
  );
  const submission = useStore(store, (state) => state.timerSubmission);
  const pending = submission?.action;
  const writing = submission?.phase === "writing";
  const [feedback, setFeedback] = useState<WriteFeedback>();

  const actionButton = useRef<HTMLButtonElement>(null);
  const actionFocus = useRef<"submitted" | "checking">(undefined);

  useLayoutEffect(() => {
    if (!actionFocus.current) return;
    if (status === "checking") {
      actionFocus.current = "checking";
      return;
    }
    if (
      status === "available" &&
      actionFocus.current === "checking" &&
      !signal.aborted &&
      document.activeElement === document.body
    ) {
      actionButton.current?.focus();
    }
    actionFocus.current =
      writing && document.activeElement === actionButton.current
        ? "submitted"
        : undefined;
  }, [signal, status, writing]);

  const running = snapshot?.runningTimer;
  const actionLabel = pending
    ? `Retry ${pending.kind}`
    : running
      ? "Stop"
      : "Start";
  const disabled =
    !online ||
    writing ||
    (!pending && (refreshing || !snapshot || refreshFailed));

  async function submit() {
    const currentSubmission = store.getState().timerSubmission;
    if (
      disabled ||
      currentSubmission?.phase === "writing" ||
      !navigator.onLine ||
      signal.aborted
    )
      return;
    const action =
      currentSubmission?.action ??
      (running
        ? { kind: "Stop" as const, timerId: running.timerId }
        : { kind: "Start" as const, actionId: crypto.randomUUID() });
    const expected = { state: "signedIn", accountSignal: signal } as const;
    actionFocus.current =
      document.activeElement === actionButton.current ? "submitted" : undefined;
    store.setState({ timerSubmission: { action, phase: "writing" } });
    setFeedback(undefined);

    try {
      const token = await getCsrfToken(expected);
      if (signal.aborted) return;
      try {
        if (action.kind === "Start") {
          await startTimer(action.actionId, token, signal);
        } else {
          await stopTimer(action.timerId, token, signal);
        }
        if (signal.aborted) return;
        if (action.kind === "Stop") {
          store.setState(({ historyRevision }) => ({
            timerSubmission: undefined,
            historyDate: undefined,
            historyRevision: historyRevision + 1,
          }));
        } else {
          store.setState({ timerSubmission: undefined });
        }
        setFeedback({
          role: "status",
          message:
            action.kind === "Stop" ? "Time Entry saved." : "Start confirmed.",
        });
      } catch (error) {
        if (signal.aborted) return;
        const problem =
          error instanceof ApiProblemError ? error.problem : undefined;
        let message = `Couldn’t confirm ${action.kind}. Retry the same action.`;
        if (problem?.type === "/api/problems/csrf-rejected") {
          const recovered = await recoverCsrf(
            expected,
            `Session refreshed. Retry ${action.kind}.`,
          );
          if (!recovered) return;
          message = recovered;
        } else if (problem?.type === "/api/problems/authentication-required") {
          await refreshSession();
        } else if (problem?.type === "/api/problems/retryable-clock") {
          message = `The server clock prevented ${action.kind}. Try again.`;
        } else if (
          problem?.type === "/api/problems/not-found" ||
          problem?.type === "/api/problems/malformed-request"
        ) {
          store.setState({ timerSubmission: undefined });
          message =
            problem.detail ??
            `Couldn’t ${action.kind.toLowerCase()} the Timer.`;
        }
        if (!signal.aborted) setFeedback({ role: "alert", message });
      }
    } catch {
      if (!signal.aborted) {
        setFeedback({
          role: "alert",
          message: "Couldn’t check your session. Try again.",
        });
      }
    } finally {
      if (!signal.aborted) {
        if (store.getState().timerSubmission) {
          store.setState({ timerSubmission: { action, phase: "uncertain" } });
        }
        refresh();
      }
    }
  }

  return (
    <section
      aria-labelledby="timer-heading"
      className="space-y-3 rounded-lg border border-input p-4"
    >
      <h3 className="font-semibold" id="timer-heading">
        Timer
      </h3>
      <div className="grid grid-cols-[1fr_7rem] items-center gap-3">
        <div className="flex flex-wrap items-baseline gap-x-2">
          {snapshot ? (
            <>
              {running ? (
                <ElapsedTime
                  baseline={
                    Date.parse(snapshot.serverNow) -
                    Date.parse(running.startedAt)
                  }
                  observedAt={snapshot.observedAt}
                />
              ) : (
                <span
                  aria-label="Elapsed time"
                  className="font-mono text-xl tabular-nums"
                  role="timer"
                >
                  00:00:00
                </span>
              )}
              <span className="text-muted-foreground text-sm">
                {running ? "Running" : "Stopped"}
              </span>
            </>
          ) : (
            <span className="text-muted-foreground text-sm">
              {refreshing ? "Loading Timer…" : "Timer status unavailable"}
            </span>
          )}
        </div>
        <div className="[&>button]:w-full [&>button[aria-disabled=true]]:cursor-not-allowed [&>button[aria-disabled=true]]:opacity-50">
          <Button aria-disabled={disabled} onClick={submit} ref={actionButton}>
            {writing
              ? pending?.kind === "Stop"
                ? "Stopping…"
                : "Starting…"
              : actionLabel}
          </Button>
        </div>
      </div>
      {feedback && <p role={feedback.role}>{feedback.message}</p>}
      {!online && <p role="status">Reconnect to start or stop the Timer.</p>}
      {refreshFailed && (
        <div className="space-y-2">
          <p role="status">Couldn’t refresh the Timer.</p>
          <Button disabled={!online || refreshing} onClick={refresh}>
            Retry refresh
          </Button>
        </div>
      )}
    </section>
  );
}

function useCurrentTimer(signal: AbortSignal, online: boolean) {
  const { session, status, refreshSession } = useBrowserSession();
  const [snapshot, setSnapshot] = useState<TimerSnapshot>();
  const [refreshing, setRefreshing] = useState(true);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [revision, setRevision] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: A refresh request triggers a new read.
  useEffect(() => {
    if (
      status !== "available" ||
      session?.state !== "ready" ||
      !online ||
      signal.aborted
    )
      return;
    const controller = new AbortController();
    const readSignal = AbortSignal.any([signal, controller.signal]);

    async function read() {
      setRefreshing(true);
      try {
        const current = await readCurrentTimer(readSignal);
        if (readSignal.aborted) return;
        setSnapshot({ ...current, observedAt: performance.now() });
        setRefreshFailed(false);
      } catch (error) {
        if (readSignal.aborted) return;
        setRefreshFailed(true);
        if (
          error instanceof ApiProblemError &&
          error.problem.type === "/api/problems/authentication-required"
        ) {
          void refreshSession();
        }
      } finally {
        if (!readSignal.aborted) setRefreshing(false);
      }
    }

    void read();
    return () => controller.abort();
  }, [signal, online, status, session, revision, refreshSession]);

  function refresh() {
    setRefreshing(true);
    setRevision((previous) => previous + 1);
  }

  return { snapshot, refreshing, refreshFailed, refresh };
}

function ElapsedTime({
  baseline,
  observedAt,
}: {
  baseline: number;
  observedAt: number;
}) {
  const [now, setNow] = useState(observedAt);
  useEffect(() => {
    const tick = () => setNow(performance.now());
    const interval = window.setInterval(tick, 250);
    return () => window.clearInterval(interval);
  }, []);
  const seconds = Math.floor(
    Math.max(0, baseline + Math.max(0, now - observedAt)) / 1_000,
  );
  const elapsed = [
    Math.floor(seconds / 3_600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((value) => String(value).padStart(2, "0"))
    .join(":");
  return (
    <span
      className="font-mono text-xl tabular-nums"
      role="timer"
      aria-label="Elapsed time"
    >
      {elapsed}
    </span>
  );
}

function subscribeToConnection(change: () => void) {
  window.addEventListener("online", change);
  window.addEventListener("offline", change);
  return () => {
    window.removeEventListener("online", change);
    window.removeEventListener("offline", change);
  };
}
