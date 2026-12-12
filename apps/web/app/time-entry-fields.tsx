import { useId, useLayoutEffect, useRef } from "react";
import { Input } from "../components/ui/input";
import type { ApiProblemError, FieldError } from "../lib/api";
import { localDateTime } from "../lib/time-entry";

export type Endpoint = "start" | "end";
export type EndpointDraft = {
  value: string;
  offset?: string;
  choices?: string[];
};
export type Draft = Record<Endpoint, EndpointDraft>;
export type EndpointErrors = Partial<Record<Endpoint, string>>;
export const endpoints = ["start", "end"] as const;

export function useTimeEntryFeedbackFocus(
  enabled: boolean,
  draft: Partial<Draft> | undefined,
) {
  const form = useRef<HTMLFormElement>(null);
  const submitButton = useRef<HTMLButtonElement>(null);
  const focusTarget = useRef<Endpoint | "submit">(undefined);

  function focusAfterFeedback() {
    const target = focusTarget.current;
    if (!enabled || !target) return false;
    const field =
      target !== "submit" && draft?.[target]?.choices
        ? `${target}-offset`
        : target;
    const element =
      target === "submit"
        ? submitButton.current
        : form.current?.querySelector<HTMLElement>(`[name="${field}"]`);
    if (!element?.isConnected || element.matches(":disabled")) return false;
    element.focus();
    if (element.ownerDocument.activeElement !== element) return false;
    focusTarget.current = undefined;
    return true;
  }

  useLayoutEffect(() => {
    focusAfterFeedback();
  });

  return { form, submitButton, focusTarget, focusAfterFeedback };
}

export function TimeField({
  draft,
  issue,
  name,
  onChange,
  readOnly,
}: {
  draft: EndpointDraft;
  issue?: string;
  name: Endpoint;
  onChange: (draft: EndpointDraft) => void;
  readOnly?: boolean;
}) {
  const id = useId();
  const label = name === "start" ? "Start" : "End";
  return (
    <div className="space-y-1">
      <label className="font-medium text-sm" htmlFor={id}>
        {label}
      </label>
      <Input
        aria-describedby={issue && !draft.choices ? `${id}-issue` : undefined}
        aria-invalid={Boolean(issue && !draft.choices)}
        id={id}
        name={name}
        onChange={(event) => onChange({ value: event.currentTarget.value })}
        readOnly={readOnly}
        required
        step={1}
        type="datetime-local"
        value={draft.value}
      />
      {draft.choices && (
        <label className="block space-y-1 font-medium text-sm">
          <span>{label} occurrence</span>
          <select
            aria-describedby={issue ? `${id}-issue` : undefined}
            aria-invalid={Boolean(issue)}
            className="form-control"
            disabled={readOnly}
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
      {issue && (
        <p className="text-danger text-sm" id={`${id}-issue`}>
          {issue}
        </p>
      )}
    </div>
  );
}

export const knownRejections = new Set([
  "/api/problems/malformed-request",
  "/api/problems/validation-failed",
  "/api/problems/time-entry-overlap",
  "/api/problems/running-timer-conflict",
]);

export function issueFor(errors: FieldError[], field: Endpoint) {
  return errors.find(
    ({ pointer }) =>
      pointer === `/${field}` || pointer.startsWith(`/${field}/`),
  );
}

export function updateChoices(
  draft: EndpointDraft,
  issue: FieldError | undefined,
) {
  if (issue?.offsetChoices)
    return { ...draft, offset: undefined, choices: issue.offsetChoices };
  return draft;
}

export function clearChoices(draft: Draft): Draft {
  return {
    start: { value: draft.start.value },
    end: { value: draft.end.value },
  };
}

export function endpointPayload({ value, choices, offset }: EndpointDraft) {
  if (choices && !offset) return undefined;
  const parsed = localDateTime.safeParse(
    value.length === 16 ? `${value}:00` : value,
  );
  if (parsed.success) return { localDateTime: parsed.data, offset };
}

export function fieldMessage(draft: EndpointDraft, valid: boolean) {
  if (valid) return undefined;
  return draft.choices && !draft.offset
    ? "Choose an occurrence for this repeated time."
    : "Enter a valid date and time.";
}

export function problemFeedback(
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
