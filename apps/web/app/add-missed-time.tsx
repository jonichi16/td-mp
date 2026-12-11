"use client";

import {
  type FormEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useStore } from "zustand";
import { Button } from "../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "../components/ui/dialog";
import { Input } from "../components/ui/input";
import { ApiProblemError, type FieldError } from "../lib/api";
import { addTimeEntry, localDateTime } from "../lib/time-entry";
import { useBrowserSession } from "./session-boundary";
import type { TrackingStore } from "./tracking-store";

type Endpoint = "start" | "end";
type EndpointDraft = { value: string; offset?: string; choices?: string[] };
type Draft = Record<Endpoint, EndpointDraft>;
type EndpointErrors = Partial<Record<Endpoint, string>>;
type FocusTarget = Endpoint | "submit";
const endpoints = ["start", "end"] as const;

function emptyDraft(): Draft {
  return { start: { value: "" }, end: { value: "" } };
}

export function AddMissedTime({
  signal,
  store,
  timeZone,
}: {
  signal: AbortSignal;
  store: TrackingStore;
  timeZone: string;
}) {
  const { status, getCsrfToken, recoverTrackingWriteSession, refreshSession } =
    useBrowserSession();
  const submission = useStore(store, (state) => state.addSubmission);
  const writing = submission?.phase === "writing";

  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(emptyDraft);
  const [draftZone, setDraftZone] = useState(timeZone);
  const [description, setDescription] = useState("");
  const [feedback, setFeedback] = useState("");
  const [fieldErrors, setFieldErrors] = useState<EndpointErrors>({});
  const [saved, setSaved] = useState(false);

  const descriptionId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const submitButton = useRef<HTMLButtonElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const restoreFocus = useRef(false);
  const focusTarget = useRef<FocusTarget>(undefined);
  const zoneChanged = draftZone !== timeZone;

  useEffect(() => {
    if (status !== "available") return;
    if (!open && restoreFocus.current) {
      restoreFocus.current = false;
      trigger.current?.focus();
    }
  }, [open, status]);

  function focusAfterFeedback() {
    if (!open || writing || status !== "available" || !focusTarget.current) {
      return false;
    }
    const target = focusTarget.current;
    const field =
      !zoneChanged && target !== "submit" && draft[target].choices
        ? `${target}-offset`
        : target;
    const element =
      target === "submit"
        ? submitButton.current
        : form.current?.querySelector<HTMLElement>(`[name="${field}"]`);
    if (!element) return false;
    focusTarget.current = undefined;
    element.focus();
    return true;
  }

  useLayoutEffect(() => {
    focusAfterFeedback();
  });

  function close() {
    if (store.getState().addSubmission?.phase === "writing") return;
    restoreFocus.current = true;
    setOpen(false);
    if (!store.getState().addSubmission) {
      setDraft(emptyDraft());
      setDraftZone(timeZone);
      setDescription("");
      setFeedback("");
      setFieldErrors({});
    }
  }

  function updateEndpoint(field: Endpoint, change: EndpointDraft) {
    setDraft((previous) => {
      const current = zoneChanged ? clearChoices(previous) : previous;
      return { ...current, [field]: change };
    });
    if (zoneChanged) setDraftZone(timeZone);
    setFieldErrors((previous) =>
      zoneChanged ? {} : { ...previous, [field]: undefined },
    );
    setFeedback("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const pending = store.getState().addSubmission;
    if (
      signal.aborted ||
      status !== "available" ||
      pending?.phase === "writing"
    )
      return;

    let action = pending?.action;
    if (!action) {
      const currentDraft = zoneChanged ? clearChoices(draft) : draft;
      const start = endpointPayload(currentDraft.start);
      const end = endpointPayload(currentDraft.end);
      if (!start || !end) {
        const errors = {
          start: fieldMessage(currentDraft.start, Boolean(start)),
          end: fieldMessage(currentDraft.end, Boolean(end)),
        };
        focusTarget.current = errors.start ? "start" : "end";
        setFieldErrors(errors);
        setFeedback("Check the marked fields.");
        return;
      }
      action = {
        actionId: crypto.randomUUID(),
        timeZone,
        start,
        end,
        description: description || undefined,
      };
      setDraft(currentDraft);
      setDraftZone(timeZone);
    }
    setFeedback("");
    setFieldErrors({});
    store.setState({ addSubmission: { action, phase: "writing" } });
    const expectedSession = {
      state: "signedIn",
      accountSignal: signal,
    } as const;

    let writeSent = false;
    try {
      const csrf = await getCsrfToken(expectedSession);
      if (signal.aborted) return;
      writeSent = true;
      await addTimeEntry(action, csrf, signal);
      if (signal.aborted) return;
      store.setState(({ historyRevision }) => ({
        addSubmission: undefined,
        historyRevision: historyRevision + 1,
      }));
      setSaved(true);
      close();
    } catch (error) {
      if (signal.aborted) return;
      const problem =
        error instanceof ApiProblemError ? error.problem : undefined;
      const recovery = writeSent
        ? await recoverTrackingWriteSession(
            expectedSession,
            problem?.type,
            "Session refreshed. Try saving again.",
          )
        : undefined;
      let retry = Boolean(pending) || writeSent;
      let message = "Couldn’t confirm Add. Retry the same submission.";
      focusTarget.current = "submit";
      if (!writeSent) {
        message = "Couldn’t check your session. Try again.";
      } else if (recovery) {
        retry = Boolean(pending);
        message =
          recovery.kind === "csrf"
            ? (recovery.message ?? "")
            : "Check your session, then try again.";
      } else if (problem?.type === "/api/problems/time-zone-changed") {
        retry = false;
        message =
          "The saved time zone changed. Review the times before saving.";
        await refreshSession();
      } else if (problem && knownRejections.has(problem.type)) {
        retry = false;
        message = problemFeedback(problem, timeZone);
        const errors = problem.errors ?? [];
        const first = endpoints.find((field) => issueFor(errors, field));
        if (first) focusTarget.current = first;
        else if (problem.runningTimer) focusTarget.current = "end";
        else if (problem.timeEntry) focusTarget.current = "start";
        setFieldErrors({
          start: issueFor(errors, "start")?.detail,
          end: issueFor(errors, "end")?.detail,
        });
        setDraft((previous) => ({
          start: updateChoices(previous.start, issueFor(errors, "start")),
          end: updateChoices(previous.end, issueFor(errors, "end")),
        }));
      }
      if (signal.aborted) return;
      store.setState({
        addSubmission: retry ? { action, phase: "uncertain" } : undefined,
      });
      setFeedback(message);
    }
  }

  return (
    <Dialog
      open={open && status === "available"}
      onOpenChange={(next) => {
        if (!next) {
          close();
          return;
        }
        setSaved(false);
        if (!submission) setDraftZone(timeZone);
        setOpen(true);
      }}
    >
      <DialogTrigger asChild>
        <Button ref={trigger}>
          {submission?.phase === "uncertain" ? "Retry Add" : "Add missed time"}
        </Button>
      </DialogTrigger>
      {saved && <p role="status">Time Entry saved.</p>}
      <DialogContent
        onCloseAutoFocus={(event) => event.preventDefault()}
        onOpenAutoFocus={(event) => {
          if (focusAfterFeedback()) event.preventDefault();
        }}
        onPointerDownOutside={(event) => event.preventDefault()}
      >
        <form className="space-y-3" noValidate onSubmit={submit} ref={form}>
          <DialogTitle asChild>
            <h4 className="font-semibold text-lg">Add missed time</h4>
          </DialogTitle>
          <DialogDescription role={zoneChanged ? "status" : undefined}>
            {zoneChanged
              ? `Review your draft in the saved time zone, ${timeZone}.`
              : `Times are in ${timeZone}.`}
          </DialogDescription>
          <fieldset className="space-y-3" disabled={Boolean(submission)}>
            {endpoints.map((field) => (
              <TimeField
                key={field}
                name={field}
                issue={zoneChanged ? undefined : fieldErrors[field]}
                draft={
                  zoneChanged ? { value: draft[field].value } : draft[field]
                }
                onChange={(change) => updateEndpoint(field, change)}
              />
            ))}
            <div className="space-y-1">
              <label htmlFor={descriptionId}>Description (optional)</label>
              <Input
                id={descriptionId}
                value={description}
                onChange={(event) => setDescription(event.currentTarget.value)}
              />
            </div>
          </fieldset>
          {feedback && <p role="alert">{feedback}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button disabled={writing} onClick={close}>
              Cancel
            </Button>
            <Button aria-disabled={writing} ref={submitButton} type="submit">
              {writing
                ? "Saving…"
                : submission
                  ? "Retry Add"
                  : "Save Time Entry"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function TimeField({
  draft,
  issue,
  name,
  onChange,
}: {
  draft: EndpointDraft;
  issue?: string;
  name: Endpoint;
  onChange: (draft: EndpointDraft) => void;
}) {
  const id = useId();
  const label = name === "start" ? "Start" : "End";
  return (
    <div className="space-y-1">
      <label htmlFor={id}>{label}</label>
      <Input
        aria-describedby={issue && !draft.choices ? `${id}-issue` : undefined}
        aria-invalid={Boolean(issue && !draft.choices)}
        id={id}
        name={name}
        onChange={(event) => onChange({ value: event.currentTarget.value })}
        required
        step={1}
        type="datetime-local"
        value={draft.value}
      />
      {draft.choices && (
        <label className="block space-y-1">
          <span>{label} occurrence</span>
          <select
            aria-describedby={issue ? `${id}-issue` : undefined}
            aria-invalid={Boolean(issue)}
            className="block w-full rounded-md border border-input bg-background px-3 py-2"
            name={`${name}-offset`}
            onChange={(event) =>
              onChange({
                ...draft,
                offset: event.currentTarget.value || undefined,
              })
            }
            value={draft.offset ?? ""}
          >
            <option value="">Choose an occurrence</option>
            {draft.choices.map((offset, index) => (
              <option key={offset} value={offset}>
                {index === 0 ? "First" : "Second"} occurrence (UTC{offset})
              </option>
            ))}
          </select>
        </label>
      )}
      {issue && <p id={`${id}-issue`}>{issue}</p>}
    </div>
  );
}

const knownRejections = new Set([
  "/api/problems/malformed-request",
  "/api/problems/validation-failed",
  "/api/problems/time-entry-overlap",
  "/api/problems/running-timer-conflict",
]);

function issueFor(errors: FieldError[], field: Endpoint) {
  return errors.find(
    ({ pointer }) =>
      pointer === `/${field}` || pointer.startsWith(`/${field}/`),
  );
}

function updateChoices(draft: EndpointDraft, issue: FieldError | undefined) {
  if (issue?.offsetChoices)
    return { ...draft, offset: undefined, choices: issue.offsetChoices };
  return draft;
}

function clearChoices(draft: Draft): Draft {
  return {
    start: { value: draft.start.value },
    end: { value: draft.end.value },
  };
}

function endpointPayload({ value, choices, offset }: EndpointDraft) {
  if (choices && !offset) return undefined;
  const parsed = localDateTime.safeParse(
    value.length === 16 ? `${value}:00` : value,
  );
  if (parsed.success) return { localDateTime: parsed.data, offset };
}

function fieldMessage(draft: EndpointDraft, valid: boolean) {
  if (valid) return undefined;
  return draft.choices && !draft.offset
    ? "Choose an occurrence for this repeated time."
    : "Enter a valid date and time.";
}

function problemFeedback(
  problem: ApiProblemError["problem"],
  timeZone: string,
) {
  const clock = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "long",
    timeZone,
  });
  if (problem.timeEntry) {
    const { startAt, endAt } = problem.timeEntry;
    return `These times overlap a Time Entry from ${clock.format(new Date(startAt))} to ${clock.format(new Date(endAt))}.`;
  }
  if (problem.runningTimer) {
    const { startedAt } = problem.runningTimer;
    return `End must be at or before the running Timer’s start, ${clock.format(new Date(startedAt))}.`;
  }
  return problem.detail ?? problem.title;
}
