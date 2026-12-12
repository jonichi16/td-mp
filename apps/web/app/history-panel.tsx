"use client";

import {
  CalendarDaysIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  GlobeIcon,
  PencilIcon,
  Trash2Icon,
} from "lucide-react";
import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { useStore } from "zustand";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { ApiProblemError } from "../lib/api";
import { formatDuration } from "../lib/duration";
import { type HistoryDay, type HistoryPage, readHistory } from "../lib/history";
import type { TimeEntry } from "../lib/time-entry";
import { AddMissedTime } from "./add-missed-time";
import { DeleteTimeEntry } from "./delete-time-entry";
import { EditTimeEntry } from "./edit-time-entry";
import { useBrowserSession } from "./session-boundary";
import type { DeleteSubmission, TrackingStore } from "./tracking-store";

export function HistoryPanel({
  signal,
  store,
  timeZone,
}: {
  signal: AbortSignal;
  store: TrackingStore;
  timeZone: string;
}) {
  const history = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const { status } = useBrowserSession();
  const [edit, setEdit] = useState<{
    entry: TimeEntry;
    open: boolean;
    date: string;
    timeZone: string;
    reset: ReturnType<TrackingStore["getState"]>["historyReset"];
  }>();
  const [editConfirmation, setEditConfirmation] = useState("");
  const editTrigger = useRef<HTMLButtonElement>(null);
  const editReturnFocus = useRef(false);
  const savedEditFocus = useRef<{
    entryId: string;
    portionStart: string;
    date: string;
    timeZone: string;
  }>(undefined);

  const restoreFocusAfterRefresh = useCallback(
    (date: string | undefined, timeZone: string) => {
      const pending = savedEditFocus.current;
      savedEditFocus.current = undefined;
      if (!pending || date !== pending.date || timeZone !== pending.timeZone)
        return;
      const control = history.current?.querySelector<HTMLButtonElement>(
        `[data-edit-entry-id="${pending.entryId}"][data-edit-portion-start="${pending.portionStart}"]:enabled`,
      );
      if (editReturnFocus.current) {
        editTrigger.current = control ?? null;
      } else {
        const placeholder = heading.current;
        if (placeholder?.ownerDocument.activeElement === placeholder) {
          control?.focus();
        }
      }
    },
    [],
  );

  useEffect(() => {
    if (edit?.open || status !== "available" || !editReturnFocus.current)
      return;
    editReturnFocus.current = false;
    const origin = editTrigger.current;
    const target =
      origin?.isConnected && !origin.disabled ? origin : heading.current;
    target?.focus();
    editTrigger.current = null;
  }, [edit?.open, status]);

  function openEdit(entry: TimeEntry, button: HTMLButtonElement, date: string) {
    if (edit && edit.entry.entryId !== entry.entryId) return;
    editTrigger.current = button;
    if (!edit) setEditConfirmation("");
    setEdit({
      entry: edit?.entry ?? entry,
      open: true,
      date,
      timeZone,
      reset: store.getState().historyReset,
    });
  }

  function resumeEdit(button: HTMLButtonElement) {
    editTrigger.current = button;
    setEdit((previous) => previous && { ...previous, open: true });
  }

  function closeEdit(keepDraft: boolean) {
    editReturnFocus.current = true;
    if (keepDraft) {
      setEdit((previous) => previous && { ...previous, open: false });
    } else {
      store.setState({ editSubmission: undefined });
      setEdit(undefined);
    }
  }

  function finishEdit(message: string) {
    if (!edit) return;
    setEditConfirmation(message);
    // Refresh removes the original control. Use the heading until History
    // renders the same portion again.
    const portionStart = editTrigger.current?.dataset.editPortionStart;
    editTrigger.current = null;
    closeEdit(false);
    const { historyDate, historyReset, historyRevision } = store.getState();
    const refreshDate =
      historyDate ??
      (edit.reset === historyReset && edit.timeZone === timeZone
        ? { date: edit.date, timeZone }
        : undefined);
    if (
      portionStart &&
      refreshDate?.date === edit.date &&
      refreshDate.timeZone === edit.timeZone
    ) {
      savedEditFocus.current = {
        entryId: edit.entry.entryId,
        portionStart,
        ...refreshDate,
      };
    }
    store.setState({
      historyDate: refreshDate,
      historyRevision: historyRevision + 1,
    });
  }

  const deleteTrigger = useRef<HTMLButtonElement>(null);
  const deletePending = useStore(store, (state) =>
    Boolean(state.deleteSubmission),
  );
  const deleteChecks = useStore(store, (state) => state.deleteChecks);

  function openDelete(submission: DeleteSubmission, button: HTMLButtonElement) {
    if (store.getState().deleteSubmission) return;
    deleteTrigger.current = button;
    store.setState({ deleteSubmission: submission });
  }

  return (
    <section
      aria-labelledby="history-heading"
      className="min-w-0 rounded-xl border border-line bg-surface"
      ref={history}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5">
        <h2
          className="rounded-sm font-semibold text-xl tracking-tight focus:outline-2 focus:outline-offset-4 focus:outline-ring"
          id="history-heading"
          onBlur={() => {
            savedEditFocus.current = undefined;
          }}
          ref={heading}
          tabIndex={-1}
        >
          History
        </h2>
        <div className="space-y-1">
          <AddMissedTime signal={signal} store={store} timeZone={timeZone} />
        </div>
      </div>
      {editConfirmation && (
        <p className="feedback mx-4 mb-3 sm:mx-5" role="status">
          {editConfirmation}
        </p>
      )}
      {edit && !edit.open && (
        <Button
          aria-haspopup="dialog"
          className="mx-4 mb-3 sm:mx-5"
          onClick={(event) => resumeEdit(event.currentTarget)}
        >
          Resume edit
        </Button>
      )}
      {edit && (
        <EditTimeEntry
          entry={edit.entry}
          onClose={closeEdit}
          onSaved={finishEdit}
          open={edit.open}
          signal={signal}
          store={store}
          timeZone={timeZone}
        />
      )}
      {Array.from(deleteChecks.values(), (submission) => (
        <Button
          aria-haspopup="dialog"
          className="mx-4 mb-3 sm:mx-5"
          disabled={deletePending}
          key={submission.entry.entryId}
          onClick={(event) => openDelete(submission, event.currentTarget)}
        >
          Resume deletion
          {deleteChecks.size > 1 &&
            ` of ${submission.entry.description || "Time Entry"}`}
        </Button>
      ))}
      <DeleteTimeEntry
        heading={heading}
        signal={signal}
        store={store}
        timeZone={timeZone}
        trigger={deleteTrigger}
      />
      <HistoryContents
        editPending={edit?.entry.entryId}
        openEdit={openEdit}
        deletePending={deletePending}
        openDelete={(entry, button, date) => {
          const { deleteChecks, historyReset } = store.getState();
          openDelete(
            {
              entry,
              phase: "confirm",
              ...deleteChecks.get(entry.entryId),
              historyDate: { date, timeZone },
              historyReset,
            },
            button,
          );
        }}
        heading={heading}
        key={timeZone}
        onRefreshSettled={restoreFocusAfterRefresh}
        signal={signal}
        store={store}
        timeZone={timeZone}
      />
    </section>
  );
}

type EntryAction = (
  entry: TimeEntry,
  button: HTMLButtonElement,
  date: string,
) => void;

type EntryControls = {
  deletePending: boolean;
  openDelete: EntryAction;
  editPending?: string;
  openEdit: EntryAction;
};

function HistoryContents({
  deletePending,
  openDelete,
  editPending,
  openEdit,
  heading,
  onRefreshSettled,
  signal,
  store,
  timeZone,
}: {
  heading: RefObject<HTMLHeadingElement | null>;
  onRefreshSettled: (date: string | undefined, timeZone: string) => void;
  signal: AbortSignal;
  store: TrackingStore;
  timeZone: string;
} & EntryControls) {
  const { day, date, today, failed, select, retry } = useHistory(
    signal,
    store,
    timeZone,
  );

  useEffect(() => {
    if (day || failed) onRefreshSettled(day?.date, timeZone);
  }, [day, failed, onRefreshSettled, timeZone]);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-line border-y bg-subtle px-4 py-3.5 sm:px-5">
        <div className="min-w-0 space-y-1.5">
          <div className="flex gap-1.5">
            <Button
              aria-label="Previous day"
              disabled={!date || date <= "0001-01-01"}
              onClick={() => select(shiftDay(date, -1))}
              size="icon"
              title="Previous day"
              variant="outline"
            >
              <ChevronLeftIcon aria-hidden="true" size={18} />
            </Button>
            <Input
              aria-label="History date"
              className="w-38"
              type="date"
              min="0001-01-01"
              max={today}
              value={date}
              disabled={!today}
              onChange={(event) => select(event.currentTarget.value)}
            />
            <Button
              aria-label="Next day"
              disabled={!date || !today || date >= today}
              onClick={() => select(shiftDay(date, 1))}
              size="icon"
              title="Next day"
              variant="outline"
            >
              <ChevronRightIcon aria-hidden="true" size={18} />
            </Button>
          </div>
          <p className="flex items-center gap-1.5 wrap-anywhere text-muted-foreground text-xs">
            <GlobeIcon aria-hidden="true" className="shrink-0" size={13} />
            <span>{timeZone}</span>
          </p>
        </div>
        {day && (
          <p className="flex w-full items-baseline justify-between gap-2 text-sm sm:block sm:w-auto sm:text-right">
            <span className="block text-muted-foreground">Daily total</span>
            <strong className="block font-mono font-semibold text-2xl tabular-nums tracking-tight">
              {formatDuration(Math.floor(day.totalMicros / 1_000_000))}
            </strong>
          </p>
        )}
      </div>
      {day ? (
        <HistoryDayView
          day={day}
          deletePending={deletePending}
          openDelete={openDelete}
          editPending={editPending}
          openEdit={openEdit}
          timeZone={timeZone}
        />
      ) : failed ? (
        <div className="space-y-3 p-4 sm:p-5">
          <p className="feedback" role="alert">
            Couldn’t load history.
          </p>
          <Button
            onClick={() => {
              heading.current?.focus();
              retry();
            }}
            variant="outline"
          >
            Retry refresh
          </Button>
        </div>
      ) : (
        <p className="p-5 text-muted-foreground text-sm" role="status">
          Loading history…
        </p>
      )}
    </>
  );
}

type HistoryRead = {
  date?: string;
  revision: number;
};

function useHistory(
  signal: AbortSignal,
  store: TrackingStore,
  timeZone: string,
) {
  const { status, refreshSession } = useBrowserSession();
  const selection = useStore(store, (state) => state.historyDate);
  const revision = useStore(store, (state) => state.historyRevision);
  const reset = useStore(store, (state) => state.historyReset);
  const selectedDate =
    selection?.timeZone === timeZone ? selection.date : undefined;
  const [confirmedToday, setConfirmedToday] = useState<{
    date: string;
    reset: typeof reset;
  }>();
  const confirmedDate =
    confirmedToday && confirmedToday.reset === reset
      ? confirmedToday.date
      : undefined;
  // A Stop receipt can predate this reset. The default History read confirms today.
  const today =
    confirmedDate ??
    (reset ? calendarDateFormatter(timeZone)(reset.at) : undefined);
  const [loaded, setLoaded] = useState<{
    page: HistoryPage;
    revision: number;
  }>();
  const [failedRequest, setFailedRequest] = useState<HistoryRead>();
  const page = loaded?.revision === revision ? loaded.page : undefined;
  const date = selectedDate ?? today ?? "";
  const day = page?.days.find((value) => value.date === date);
  const failed =
    failedRequest?.revision === revision && failedRequest.date === selectedDate;
  const continuation =
    page?.next?.through === selectedDate ? page?.next : undefined;

  useEffect(() => {
    if (selection && selection.timeZone !== timeZone) {
      store.setState({ historyDate: undefined });
    }
  }, [selection, store, timeZone]);

  useEffect(() => {
    if (status !== "available" || day || failed || signal.aborted) return;
    const controller = new AbortController();
    const readSignal = AbortSignal.any([signal, controller.signal]);

    function isCurrent() {
      const state = store.getState();
      const date =
        state.historyDate?.timeZone === timeZone
          ? state.historyDate.date
          : undefined;
      return (
        !readSignal.aborted &&
        state.historyRevision === revision &&
        date === selectedDate
      );
    }

    async function load() {
      try {
        const result = await readHistory(
          continuation ?? { through: selectedDate, timeZone },
          readSignal,
        );
        if (!isCurrent()) return;
        setLoaded({ page: result, revision });
        if (!selectedDate) setConfirmedToday({ date: result.through, reset });
      } catch (error) {
        if (!isCurrent()) return;
        setFailedRequest({ date: selectedDate, revision });
        if (
          error instanceof ApiProblemError &&
          [
            "/api/problems/authentication-required",
            "/api/problems/time-zone-changed",
          ].includes(error.problem.type)
        ) {
          void refreshSession();
        }
      }
    }

    void load();
    return () => controller.abort();
  }, [
    continuation,
    day,
    failed,
    refreshSession,
    reset,
    revision,
    selectedDate,
    signal,
    status,
    store,
    timeZone,
  ]);

  function select(value: string) {
    if (!value || value < "0001-01-01" || !today || value > today) return;
    setFailedRequest(undefined);
    store.setState({ historyDate: { date: value, timeZone } });
  }

  return {
    day,
    date,
    today,
    failed,
    select,
    retry: () => setFailedRequest(undefined),
  };
}

function HistoryDayView({
  day,
  deletePending,
  openDelete,
  editPending,
  openEdit,
  timeZone,
}: {
  day: HistoryDay;
  timeZone: string;
} & EntryControls) {
  const clock = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZoneName: "shortOffset",
  });
  const localDate = calendarDateFormatter(timeZone);

  function formatEndpoint(instant: string) {
    const timestamp = Date.parse(instant);
    const date = localDate(timestamp);
    const time = clock.format(timestamp);
    return date === day.date ? time : `${date} ${time}`;
  }

  return day.portions.length === 0 ? (
    <div className="flex min-h-44 flex-col items-center justify-center gap-3 px-4 py-6 text-center text-muted-foreground">
      <span className="grid size-10 place-items-center rounded-md bg-subtle">
        <CalendarDaysIcon aria-hidden="true" size={19} />
      </span>
      <p className="text-sm">No Time Entries for this day.</p>
    </div>
  ) : (
    <ul className="divide-y divide-line px-4 sm:px-5">
      {day.portions.map(({ startAt, endAt, durationMicros, timeEntry }) => (
        <li
          className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 py-2 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:gap-x-3"
          key={`${timeEntry.entryId}-${startAt}`}
        >
          <div className="row-span-2 min-w-0 py-1 sm:row-span-1">
            <p className="wrap-anywhere font-medium text-sm">
              {timeEntry.description || "Time Entry"}
            </p>
            <p className="mt-0.5 wrap-anywhere text-muted-foreground text-xs">
              {formatEndpoint(startAt)} to {formatEndpoint(endAt)}
            </p>
          </div>
          <strong className="justify-self-end font-mono font-medium text-sm tabular-nums">
            {formatDuration(Math.floor(durationMicros / 1_000_000))}
          </strong>
          <div className="flex justify-self-end">
            <Button
              aria-haspopup="dialog"
              aria-label={`Edit ${timeEntry.description || "Time Entry"}`}
              data-edit-entry-id={timeEntry.entryId}
              data-edit-portion-start={startAt}
              disabled={Boolean(
                editPending && editPending !== timeEntry.entryId,
              )}
              onClick={(event) =>
                openEdit(timeEntry, event.currentTarget, day.date)
              }
              size="icon"
              title="Edit"
              variant="ghost"
            >
              <PencilIcon aria-hidden="true" size={17} />
            </Button>
            <Button
              aria-haspopup="dialog"
              aria-label={`Delete ${timeEntry.description || "Time Entry"}`}
              disabled={deletePending}
              onClick={(event) =>
                openDelete(timeEntry, event.currentTarget, day.date)
              }
              className="hover:bg-danger-surface hover:text-danger"
              size="icon"
              title="Delete"
              variant="ghost"
            >
              <Trash2Icon aria-hidden="true" size={17} />
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}

function shiftDay(date: string, offset: number) {
  const calendar = new Date(`${date}T00:00:00Z`);
  calendar.setUTCDate(calendar.getUTCDate() + offset);
  return calendar.toISOString().slice(0, 10);
}

function calendarDateFormatter(timeZone: string) {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return (timestamp: number) => {
    const { year, month, day } = Object.fromEntries(
      formatter
        .formatToParts(timestamp)
        .map(({ type, value }) => [type, value]),
    );
    return `${year.padStart(4, "0")}-${month}-${day}`;
  };
}
