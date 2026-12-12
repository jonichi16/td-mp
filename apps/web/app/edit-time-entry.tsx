"use client";

import {
  type FormEvent,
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
} from "../components/ui/dialog";
import { Input } from "../components/ui/input";
import { ApiProblemError } from "../lib/api";
import {
  editTimeEntry,
  readTimeEntry,
  type TimeEntry,
  type TimeEntryChanges,
} from "../lib/time-entry";
import { useBrowserSession } from "./session-boundary";
import {
  type Endpoint,
  type EndpointDraft,
  type EndpointErrors,
  endpointPayload,
  endpoints,
  fieldMessage,
  issueFor,
  knownRejections,
  problemFeedback,
  TimeField,
  updateChoices,
} from "./time-entry-fields";
import type { EditSubmission, TrackingStore } from "./tracking-store";

type FocusTarget = Endpoint | "submit";
type EditDraft = Partial<Record<Endpoint, EndpointDraft>>;

const actionLabels = {
  writing: "Saving…",
  checking: "Checking Time Entry…",
  check: "Check Time Entry",
  retry: "Retry Edit",
  changed: "Save against current version",
} satisfies Record<Exclude<EditSubmission["phase"], "missing">, string>;

export function EditTimeEntry({
  entry,
  onClose,
  onSaved,
  open,
  signal,
  store,
  timeZone,
}: {
  entry: TimeEntry;
  onClose: (keepDraft: boolean) => void;
  onSaved: (message: string) => void;
  open: boolean;
  signal: AbortSignal;
  store: TrackingStore;
  timeZone: string;
}) {
  const { status, getCsrfToken, recoverTrackingWriteSession, refreshSession } =
    useBrowserSession();
  const submission = useStore(store, (state) => state.editSubmission);
  const phase = submission?.phase;
  const busy = phase === "writing" || phase === "checking";

  const [base, setBase] = useState(entry);
  const [values, setValues] = useState<EditDraft>({});
  const [draftZone, setDraftZone] = useState(timeZone);
  const [description, setDescription] = useState<string>();
  const [feedback, setFeedback] = useState("");
  const [fieldErrors, setFieldErrors] = useState<EndpointErrors>({});
  const zoneChanged = draftZone !== timeZone;

  const descriptionId = useId();
  const form = useRef<HTMLFormElement>(null);
  const submitButton = useRef<HTMLButtonElement>(null);
  const focusTarget = useRef<FocusTarget>(undefined);
  const originalTimes = {
    start: storedTimeDraft(base.startAt, timeZone),
    end: storedTimeDraft(base.endAt, timeZone),
  };

  function fieldDraft(field: Endpoint): EndpointDraft {
    const draft = values[field];
    if (!draft) return originalTimes[field];
    return zoneChanged ? { value: draft.value } : draft;
  }

  function focusAfterFeedback() {
    const target = focusTarget.current;
    if (!target || !open || busy || status !== "available") return false;
    const name =
      target !== "submit" && !zoneChanged && values[target]?.choices
        ? `${target}-offset`
        : target;
    const element =
      target === "submit"
        ? submitButton.current
        : form.current?.querySelector<HTMLElement>(`[name="${name}"]`);
    if (!element?.isConnected || element.matches(":disabled")) return false;
    element.focus();
    if (element.ownerDocument.activeElement !== element) return false;
    focusTarget.current = undefined;
    return true;
  }

  useLayoutEffect(() => {
    focusAfterFeedback();
  });

  function acknowledgeZone() {
    if (!zoneChanged) return;
    setValues({
      start: values.start && { value: values.start.value },
      end: values.end && { value: values.end.value },
    });
    setFieldErrors({});
    setDraftZone(timeZone);
  }

  function buildChanges() {
    const changes: TimeEntryChanges = {};
    const errors: EndpointErrors = {};
    for (const field of endpoints) {
      if (!values[field]) continue;
      const draft = fieldDraft(field);
      const original = originalTimes[field];
      const payload = endpointPayload(draft);
      if (!payload) {
        errors[field] = fieldMessage(draft, false);
        continue;
      }
      if (
        payload.localDateTime !== original.value ||
        (payload.offset && payload.offset !== original.offset)
      ) {
        changes[field] = payload;
      }
    }
    if (errors.start || errors.end) {
      focusTarget.current = errors.start ? "start" : "end";
      setFieldErrors(errors);
      setFeedback("Check the marked fields.");
      return;
    }
    if (changes.start || changes.end) changes.timeZone = timeZone;
    if (
      description !== undefined &&
      (description || null) !== base.description
    ) {
      changes.description = description || null;
    }
    return changes;
  }

  function finish(message: string) {
    store.setState({ editSubmission: undefined });
    onSaved(message);
  }

  async function checkEntry(pending: EditSubmission) {
    store.setState({ editSubmission: { ...pending, phase: "checking" } });
    try {
      const current = await readTimeEntry(pending.entry.entryId, signal);
      if (signal.aborted) return;
      if (matchesChanges(current, pending)) {
        finish("The current Time Entry matches your edit.");
      } else if (current.etag === pending.entry.etag) {
        setFeedback("The Time Entry is unchanged. You can retry your edit.");
        store.setState({ editSubmission: { ...pending, phase: "retry" } });
      } else {
        setFeedback(
          "The Time Entry changed. Review the current version before saving.",
        );
        store.setState({
          editSubmission: { ...pending, phase: "changed", current },
        });
      }
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof ApiProblemError) {
        if (error.problem.type === "/api/problems/not-found") {
          markMissing(pending);
          return;
        }
        if (
          error.problem.type === "/api/problems/authentication-required" ||
          error.problem.type === "/api/problems/setup-required"
        ) {
          await refreshSession();
        }
      }
      if (signal.aborted) return;
      setFeedback(
        "Couldn’t check the Time Entry. Check again before retrying your edit.",
      );
      store.setState({ editSubmission: { ...pending, phase: "check" } });
    } finally {
      focusTarget.current = "submit";
    }
  }

  function markMissing(pending: EditSubmission) {
    setFeedback(
      "This Time Entry is no longer available. Your draft is still here.",
    );
    store.setState({ editSubmission: { ...pending, phase: "missing" } });
  }

  function rebaseDraft(current: TimeEntry, changes: TimeEntryChanges) {
    setBase(current);
    setValues((previous) => ({
      start: changes.start ? previous.start : undefined,
      end: changes.end ? previous.end : undefined,
    }));
    if (changes.description === undefined) setDescription(undefined);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const pending = store.getState().editSubmission;
    if (status !== "available" || signal.aborted) return;
    if (pending?.phase === "check") {
      await checkEntry(pending);
      return;
    }
    if (pending && pending.phase !== "retry" && pending.phase !== "changed")
      return;

    const current =
      pending?.phase === "changed" ? pending.current : (pending?.entry ?? base);
    if (pending?.changes.timeZone && pending.changes.timeZone !== timeZone) {
      acknowledgeZone();
      rebaseDraft(current, pending.changes);
      store.setState({ editSubmission: undefined });
      setFeedback(
        "The saved time zone changed. Review the times before saving.",
      );
      return;
    }
    acknowledgeZone();
    const changes = pending?.changes ?? buildChanges();
    if (!changes) return;
    if (Object.keys(changes).length === 0) {
      onClose(false);
      return;
    }

    const writing: EditSubmission = {
      entry: current,
      changes,
      phase: "writing",
    };
    setFeedback("");
    setFieldErrors({});
    store.setState({ editSubmission: writing });
    const expectedSession = {
      state: "signedIn",
      accountSignal: signal,
    } as const;
    let writeSent = false;
    try {
      const csrf = await getCsrfToken(expectedSession);
      if (signal.aborted) return;
      writeSent = true;
      await editTimeEntry(current, changes, csrf, signal);
      if (!signal.aborted) finish("Time Entry saved.");
    } catch (error) {
      if (signal.aborted) return;
      const problem =
        error instanceof ApiProblemError ? error.problem : undefined;
      focusTarget.current = "submit";
      const recovery = writeSent
        ? await recoverTrackingWriteSession(
            expectedSession,
            problem?.type,
            "Session refreshed. Try saving again.",
          )
        : undefined;
      if (signal.aborted) return;
      if (!writeSent || recovery) {
        store.setState({ editSubmission: pending });
        setFeedback(
          recovery?.kind === "csrf"
            ? (recovery.message ?? "")
            : "Couldn’t check your session. Try again.",
        );
      } else if (problem?.type === "/api/problems/not-found") {
        markMissing(writing);
      } else if (
        problem?.type === "/api/problems/stale-time-entry" ||
        !problem ||
        (!knownRejections.has(problem.type) &&
          problem.type !== "/api/problems/precondition-required" &&
          problem.type !== "/api/problems/time-zone-changed")
      ) {
        await checkEntry(writing);
      } else {
        rebaseDraft(current, changes);
        if (problem.type === "/api/problems/time-zone-changed") {
          setFeedback(
            "The saved time zone changed. Review the times before saving.",
          );
          await refreshSession();
        } else {
          const start = issueFor(problem.errors ?? [], "start");
          const end = issueFor(problem.errors ?? [], "end");
          if (start || end || problem.runningTimer || problem.timeEntry) {
            focusTarget.current = start || problem.timeEntry ? "start" : "end";
          }
          setFieldErrors({ start: start?.detail, end: end?.detail });
          setValues((previous) => ({
            start: previous.start && updateChoices(previous.start, start),
            end: previous.end && updateChoices(previous.end, end),
          }));
          setFeedback(problemFeedback(problem, timeZone));
        }
        if (!signal.aborted) store.setState({ editSubmission: undefined });
      }
    }
  }

  return (
    <Dialog
      open={open && status === "available"}
      onOpenChange={(next) => {
        if (!next && !busy) onClose(Boolean(submission));
      }}
    >
      <DialogContent
        onCloseAutoFocus={(event) => event.preventDefault()}
        onOpenAutoFocus={(event) => {
          if (focusAfterFeedback()) event.preventDefault();
        }}
        onPointerDownOutside={(event) => event.preventDefault()}
      >
        <form className="space-y-3" noValidate onSubmit={submit} ref={form}>
          <DialogTitle asChild>
            <h4 className="font-semibold text-lg">Edit Time Entry</h4>
          </DialogTitle>
          <DialogDescription role={zoneChanged ? "status" : undefined}>
            {zoneChanged
              ? `Review your draft in the saved time zone, ${timeZone}.`
              : `Times are in ${timeZone}.`}
          </DialogDescription>
          <fieldset
            aria-label="Draft"
            className="space-y-3"
            disabled={Boolean(submission && phase !== "missing")}
          >
            {endpoints.map((field) => (
              <TimeField
                key={field}
                draft={fieldDraft(field)}
                issue={zoneChanged ? undefined : fieldErrors[field]}
                name={field}
                readOnly={phase === "missing"}
                onChange={(change) => {
                  acknowledgeZone();
                  const original = originalTimes[field];
                  const candidate = endpointPayload(change);
                  const unchanged =
                    candidate?.localDateTime === original.value &&
                    (!candidate.offset || candidate.offset === original.offset);
                  setValues((previous) => ({
                    ...previous,
                    [field]: unchanged ? undefined : change,
                  }));
                  setFieldErrors((previous) => ({
                    ...previous,
                    [field]: undefined,
                  }));
                  setFeedback("");
                }}
              />
            ))}
            <div className="space-y-1">
              <label htmlFor={descriptionId}>Description (optional)</label>
              <Input
                id={descriptionId}
                readOnly={phase === "missing"}
                value={description ?? base.description ?? ""}
                onChange={(event) => setDescription(event.currentTarget.value)}
              />
            </div>
          </fieldset>
          {feedback && <p role="alert">{feedback}</p>}
          {submission?.phase === "changed" && (
            <div className="space-y-2">
              <CurrentEntry entry={submission.current} timeZone={timeZone} />
              <p>Saving applies your changed fields to this version.</p>
            </div>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              disabled={busy}
              onClick={() => onClose(Boolean(submission))}
            >
              {submission ? "Close" : "Cancel"}
            </Button>
            {submission && !busy && (
              <Button variant="outline" onClick={() => onClose(false)}>
                Discard draft
              </Button>
            )}
            {phase !== "missing" && (
              <Button aria-disabled={busy} ref={submitButton} type="submit">
                {phase ? actionLabels[phase] : "Save Time Entry"}
              </Button>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CurrentEntry({
  entry,
  timeZone,
}: {
  entry: TimeEntry;
  timeZone: string;
}) {
  const clock = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "long",
    timeZone,
  });

  return (
    <div className="space-y-1 rounded-md border border-input p-3">
      <p className="font-semibold">Current Time Entry</p>
      <p>{entry.description ?? "No description"}</p>
      <p>
        {clock.format(new Date(entry.startAt))} to{" "}
        {clock.format(new Date(entry.endAt))}
      </p>
    </div>
  );
}

function localTime(instant: string | number, timeZone: string) {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZoneName: "longOffset",
  });
  const { year, month, day, hour, minute, second, timeZoneName } =
    Object.fromEntries(
      formatter
        .formatToParts(new Date(instant))
        .map(({ type, value }) => [type, value]),
    );
  return {
    localDateTime: `${year.padStart(4, "0")}-${month}-${day}T${hour}:${minute}:${second}`,
    offset: timeZoneName.slice(3) || "+00:00",
  };
}

function storedTimeDraft(instant: string, timeZone: string): EndpointDraft {
  const timestamp = Date.parse(instant);
  const local = localTime(timestamp, timeZone);
  const dayMs = 86_400_000;
  // An offset rollback can give the existing local time a second occurrence.
  // Check the nearby offsets and keep only ones that map back to that time.
  const nearbyOffsets = new Set([
    localTime(timestamp - dayMs, timeZone).offset,
    localTime(timestamp + dayMs, timeZone).offset,
  ]);
  const choices = [local.offset];
  for (const offset of nearbyOffsets) {
    if (offset === local.offset) continue;
    const shifted =
      timestamp + offsetMillis(local.offset) - offsetMillis(offset);
    if (localTime(shifted, timeZone).localDateTime === local.localDateTime) {
      choices.push(offset);
    }
  }
  choices.sort((first, second) => offsetMillis(second) - offsetMillis(first));
  return {
    value: local.localDateTime,
    offset: local.offset,
    choices: choices.length > 1 ? choices : undefined,
  };
}

function offsetMillis(offset: string) {
  const [hours, minutes, seconds = 0] = offset.slice(1).split(":").map(Number);
  const direction = offset.startsWith("-") ? -1 : 1;
  return direction * ((hours * 60 + minutes) * 60 + seconds) * 1000;
}

function matchesChanges(
  current: TimeEntry,
  { entry, changes }: EditSubmission,
) {
  const expectedDescription =
    changes.description === undefined ? entry.description : changes.description;
  if (current.description !== expectedDescription) return false;
  return endpoints.every((field) => {
    const key = field === "start" ? "startAt" : "endAt";
    const change = changes[field];
    if (!change || !changes.timeZone) return current[key] === entry[key];
    // Changed endpoints are submitted to the second. Avoid rounding away a
    // different value at PostgreSQL's microsecond precision.
    if (/\.\d*[1-9]\d*Z$/.test(current[key])) return false;
    const local = localTime(current[key], changes.timeZone);
    return (
      local.localDateTime === change.localDateTime &&
      (!change.offset || local.offset === change.offset)
    );
  });
}
