// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { BroadcastChannel } from "node:worker_threads";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  type AxiosAdapter,
  AxiosError,
  type InternalAxiosRequestConfig,
} from "axios";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "../lib/api";
import type { HistoryPage } from "../lib/history";
import { SessionBoundary } from "./session-boundary";
import { SessionView } from "./session-view";

const originalAdapter = api.defaults.adapter;
const session = {
  state: "ready",
  email: "history@example.com",
  timeZone: "Asia/Manila",
};
const through = "2025-12-15";
const startAt = "2025-12-14T16:00:00.000001Z";
const endAt = "2025-12-14T16:00:00.750001Z";
const portion = {
  startAt,
  endAt,
  durationMicros: 750_000,
  timeEntry: {
    entryId: "793b0ab1-c265-4dd8-90e5-0d7cc71e5db1",
    startAt,
    endAt,
    description: "Reading",
    etag: '"1"',
  },
};

beforeEach(() => {
  Object.defineProperty(window, "BroadcastChannel", {
    value: BroadcastChannel,
    configurable: true,
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  Reflect.deleteProperty(window, "BroadcastChannel");
  api.defaults.adapter = originalAdapter;
});

function renderTracking(
  history: AxiosAdapter,
  timer?: AxiosAdapter,
  timeZone: string | (() => string) = session.timeZone,
  timeEntry?: AxiosAdapter,
) {
  api.defaults.adapter = async (config) => {
    const readySession = {
      ...session,
      timeZone: typeof timeZone === "function" ? timeZone() : timeZone,
    };
    if (config.url === "/session") return response(config, readySession);
    if (config.url === "/csrf") {
      return response(config, { token: "csrf-value", session: readySession });
    }
    if (timer && config.url?.startsWith("/timers/")) return timer(config);
    if (config.url === "/timers/current") {
      return response(config, { runningTimer: null, serverNow: endAt });
    }
    if (config.url === "/history") return history(config);
    if (timeEntry && config.url?.startsWith("/time-entries")) {
      return timeEntry(config);
    }
    throw new Error(`Unexpected request to ${config.url}`);
  };
  const view = render(
    <SessionBoundary>
      <SessionView />
    </SessionBoundary>,
  );
  return within(view.container);
}

function response(config: InternalAxiosRequestConfig, data: unknown) {
  return { config, data, status: 200, statusText: "OK", headers: {} };
}

test("opens on the saved-zone date and navigates to the previous Calendar Day", async () => {
  const view = renderTracking(async (config) =>
    response(config, {
      timeZone: session.timeZone,
      from: "2025-12-09",
      through,
      next: null,
      days: [
        {
          date: through,
          totalMicros: 1_500_000,
          portions: [
            portion,
            {
              ...portion,
              startAt: endAt,
              endAt: "2025-12-14T16:00:01.500001Z",
              timeEntry: {
                ...portion.timeEntry,
                entryId: "4568ad46-a677-4ab7-8e60-6f60098831c5",
                startAt: endAt,
                endAt: "2025-12-14T16:00:01.500001Z",
                description: "Writing",
              },
            },
          ],
        },
        {
          date: "2025-12-14",
          totalMicros: 0,
          portions: [],
        },
        ...["13", "12", "11", "10", "09"].map((date) => ({
          date: `2025-12-${date}`,
          totalMicros: 0,
          portions: [],
        })),
      ],
    }),
  );
  const history = within(await view.findByRole("region", { name: "History" }));
  const date = history.getByLabelText("History date");
  expect(await history.findByText("Reading")).toBeVisible();
  expect(date).toHaveValue(through);
  expect(history.getByText("00:00:01")).toBeVisible();
  expect(history.getAllByText("00:00:00")).toHaveLength(2);

  fireEvent.click(history.getByRole("button", { name: "Previous day" }));
  expect(date).toHaveValue("2025-12-14");
  expect(history.getByText("No Time Entries for this day.")).toBeVisible();
  expect(history.getByText("00:00:00")).toBeVisible();
});

function emptyPage(through: string): HistoryPage {
  const date = new Date(`${through}T00:00:00Z`);
  const days = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(date);
    day.setUTCDate(day.getUTCDate() - index);
    return {
      date: day.toISOString().slice(0, 10),
      totalMicros: 0,
      portions: [],
    };
  });
  return {
    from: days[6].date,
    through,
    days,
    timeZone: session.timeZone,
    next: null,
  };
}

test("resets History across saved-zone midnight after replaying Stop when refresh fails", async () => {
  vi.setSystemTime(new Date("2025-12-15T15:59:59Z"));
  const afterMidnight = "2025-12-16";
  const retryDay = "2025-12-17";
  const refresh = Promise.withResolvers<void>();
  const runningTimer = {
    timerId: portion.timeEntry.entryId,
    startedAt: startAt,
  };
  let stopped = false;
  let failRefresh = true;
  const view = renderTracking(
    async (config) => {
      if (stopped && failRefresh) {
        await refresh.promise;
        throw new Error("History service unavailable");
      }
      const date = config.params.through ?? (stopped ? retryDay : through);
      return response(config, emptyPage(date));
    },
    async (config) => {
      if (config.url === "/timers/current") {
        return response(config, {
          serverNow: endAt,
          runningTimer: stopped ? null : runningTimer,
        });
      }
      if (!stopped) {
        stopped = true;
        throw new Error("Stop response was interrupted");
      }
      return response(config, {
        ...runningTimer,
        stoppedAt: endAt,
        timeEntryId: portion.timeEntry.entryId,
      });
    },
  );
  const history = within(await view.findByRole("region", { name: "History" }));
  const timer = within(view.getByRole("region", { name: "Timer" }));
  await history.findByText("No Time Entries for this day.");
  const date = history.getByLabelText("History date");
  fireEvent.click(history.getByRole("button", { name: "Previous day" }));
  expect(date).toHaveValue("2025-12-14");
  const stop = await timer.findByRole("button", { name: "Stop" });
  await waitFor(() => expect(stop).toHaveAttribute("aria-disabled", "false"));
  fireEvent.click(stop);
  const retryStop = await timer.findByRole("button", { name: "Retry Stop" });

  vi.setSystemTime(new Date("2025-12-15T16:00:01Z"));
  fireEvent.click(retryStop);
  expect(await timer.findByText("Time Entry saved.")).toBeVisible();
  expect(history.getByRole("status")).toHaveTextContent("Loading history…");
  expect(date).toHaveValue(afterMidnight);
  expect(date).toHaveAttribute("max", afterMidnight);

  refresh.resolve();
  expect(await history.findByRole("alert")).toHaveTextContent(
    "Couldn’t load history.",
  );
  expect(date).toHaveValue(afterMidnight);
  vi.setSystemTime(new Date("2025-12-16T16:00:01Z"));
  failRefresh = false;
  fireEvent.click(history.getByRole("button", { name: "Retry refresh" }));
  expect(history.getByRole("heading", { name: "History" })).toHaveFocus();
  expect(
    await history.findByText("No Time Entries for this day."),
  ).toBeVisible();
  expect(date).toHaveValue(retryDay);
  expect(timer.getByText("Time Entry saved.")).toBeVisible();
});

test("replays an uncertain Add and independently retries the latest History after midnight", async () => {
  vi.setSystemTime(new Date("2025-12-15T15:59:59Z"));
  const afterMidnight = "2025-12-16";
  const historyReads: (string | undefined)[] = [];
  const writes: unknown[] = [];
  let today = through;
  let failRefresh = false;
  const view = renderTracking(
    async (config) => {
      historyReads.push(config.params.through);
      if (failRefresh) throw new Error("History service unavailable");
      return response(config, emptyPage(config.params.through ?? today));
    },
    undefined,
    session.timeZone,
    async (config) => {
      writes.push(JSON.parse(config.data));
      if (writes.length === 1)
        return response(config, { timeEntryId: "invalid" });
      failRefresh = true;
      return response(config, { timeEntryId: portion.timeEntry.entryId });
    },
  );
  const history = within(await view.findByRole("region", { name: "History" }));
  await history.findByText("No Time Entries for this day.");
  const trigger = history.getByRole("button", { name: "Add missed time" });
  fireEvent.click(trigger);
  const dialog = within(
    await screen.findByRole("dialog", { name: "Add missed time" }),
  );
  fireEvent.change(dialog.getByLabelText("Start"), {
    target: { value: "2025-12-14T09:01:02" },
  });
  fireEvent.change(dialog.getByLabelText("End"), {
    target: { value: "2025-12-14T09:11:12" },
  });
  fireEvent.change(dialog.getByLabelText("Description (optional)"), {
    target: { value: "Reading" },
  });
  fireEvent.click(dialog.getByRole("button", { name: "Save Time Entry" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Couldn’t confirm Add.",
  );
  const uncertain = within(
    screen.getByRole("dialog", { name: "Add missed time" }),
  );
  fireEvent.click(uncertain.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(trigger).toHaveFocus());

  vi.setSystemTime(new Date("2025-12-15T16:00:01Z"));
  today = afterMidnight;
  fireEvent.click(history.getByRole("button", { name: "Retry Add" }));
  const reopened = within(
    await screen.findByRole("dialog", { name: "Add missed time" }),
  );
  expect(reopened.getByLabelText("Start")).toHaveValue("2025-12-14T09:01:02");
  expect(reopened.getByLabelText("Description (optional)")).toHaveValue(
    "Reading",
  );
  fireEvent.click(reopened.getByRole("button", { name: "Retry Add" }));
  expect(await history.findByText("Time Entry saved.")).toBeVisible();
  expect(await history.findByRole("alert")).toHaveTextContent(
    "Couldn’t load history.",
  );
  expect(writes).toHaveLength(2);
  expect(writes[1]).toEqual(writes[0]);
  expect(writes[0]).toMatchObject({
    actionId: expect.any(String),
    timeZone: "Asia/Manila",
    start: { localDateTime: "2025-12-14T09:01:02" },
    end: { localDateTime: "2025-12-14T09:11:12" },
    description: "Reading",
  });

  failRefresh = false;
  fireEvent.click(history.getByRole("button", { name: "Retry refresh" }));
  await history.findByText("No Time Entries for this day.");
  expect(history.getByText("Time Entry saved.")).toBeVisible();
  expect(history.getByLabelText("History date")).toHaveValue(afterMidnight);
  expect(historyReads).toEqual([undefined, undefined, undefined]);
  expect(writes).toHaveLength(2);
});

test("preserves a rejected draft and refreshes the explicitly selected Calendar Day", async () => {
  const older = "2025-12-02";
  const historyReads: (string | undefined)[] = [];
  const writes: Array<{ actionId: string; start: { offset?: string } }> = [];
  const view = renderTracking(
    async (config) => {
      historyReads.push(config.params.through);
      return response(config, emptyPage(config.params.through ?? through));
    },
    undefined,
    "America/New_York",
    async (config) => {
      writes.push(JSON.parse(config.data));
      if (writes.length === 1) {
        throw new AxiosError(
          "Validation failed",
          undefined,
          config,
          undefined,
          {
            ...response(config, {
              type: "/api/problems/validation-failed",
              title: "Validation failed",
              status: 422,
              errors: [
                {
                  pointer: "/start",
                  code: "repeated-local-time",
                  detail: "Choose an occurrence for this repeated time.",
                  offsetChoices: ["-04:00", "-05:00"],
                },
              ],
            }),
            status: 422,
          },
        );
      }
      return response(config, { timeEntryId: portion.timeEntry.entryId });
    },
  );
  const history = within(await view.findByRole("region", { name: "History" }));
  await history.findByText("No Time Entries for this day.");
  fireEvent.change(history.getByLabelText("History date"), {
    target: { value: older },
  });
  await history.findByText("No Time Entries for this day.");
  fireEvent.click(history.getByRole("button", { name: "Add missed time" }));
  const dialog = within(
    await screen.findByRole("dialog", { name: "Add missed time" }),
  );
  fireEvent.change(dialog.getByLabelText("Start"), {
    target: { value: "2021-11-07T01:10:00" },
  });
  fireEvent.change(dialog.getByLabelText("End"), {
    target: { value: "2021-11-07T02:10:00" },
  });
  fireEvent.change(dialog.getByLabelText("Description (optional)"), {
    target: { value: "Reading" },
  });
  fireEvent.click(dialog.getByRole("button", { name: "Save Time Entry" }));

  const occurrence = await screen.findByLabelText("Start occurrence");
  expect(occurrence).toHaveFocus();
  const rejected = within(
    screen.getByRole("dialog", { name: "Add missed time" }),
  );
  expect(rejected.getByLabelText("End")).toHaveValue("2021-11-07T02:10");
  expect(rejected.getByLabelText("Description (optional)")).toHaveValue(
    "Reading",
  );
  fireEvent.change(occurrence, { target: { value: "-05:00" } });
  fireEvent.click(rejected.getByRole("button", { name: "Save Time Entry" }));

  expect(await history.findByText("Time Entry saved.")).toBeVisible();
  await history.findByText("No Time Entries for this day.");
  expect(history.getByLabelText("History date")).toHaveValue(older);
  expect(historyReads).toEqual([undefined, older, older]);
  expect(writes).toHaveLength(2);
  expect(writes[1].actionId).not.toEqual(writes[0].actionId);
  expect(writes[1].start.offset).toBe("-05:00");
});

test("labels a clipped endpoint whose local date differs from the selected day", async () => {
  const date = "2010-11-07";
  const timeZone = "America/St_Johns";
  const clipped = {
    ...portion,
    startAt: "2010-11-07T02:30:00Z",
    endAt: "2010-11-07T02:31:00Z",
    durationMicros: 60_000_000,
    timeEntry: {
      ...portion.timeEntry,
      startAt: "2010-11-07T02:29:00Z",
      endAt: "2010-11-07T03:31:00Z",
    },
  };
  const page = emptyPage(date);
  const view = renderTracking(
    async (config) =>
      response(config, {
        ...page,
        timeZone,
        days: [
          { date, totalMicros: clipped.durationMicros, portions: [clipped] },
          ...page.days.slice(1),
        ],
      }),
    undefined,
    timeZone,
  );
  const history = within(await view.findByRole("region", { name: "History" }));
  expect(
    await history.findByText(
      "00:00:00 GMT-2:30 to 2010-11-06 23:01:00 GMT-3:30",
    ),
  ).toBeVisible();
  expect(history.getAllByText("00:01:00")).toHaveLength(2);
});

test("ignores a History response superseded by a date-picker selection", async () => {
  const earlier = Promise.withResolvers<void>();
  const requested = Promise.withResolvers<void>();
  const view = renderTracking(async (config) => {
    const date = config.params.through ?? through;
    const page = emptyPage(date);
    if (date === "2025-12-02") {
      requested.resolve();
      await earlier.promise;
      return response(config, {
        ...page,
        days: [
          { date, totalMicros: 750_000, portions: [portion] },
          ...page.days.slice(1),
        ],
      });
    }
    return response(config, page);
  });
  const history = within(await view.findByRole("region", { name: "History" }));
  await history.findByText("No Time Entries for this day.");
  const date = history.getByLabelText("History date");
  fireEvent.change(date, { target: { value: "2025-12-02" } });
  await requested.promise;
  expect(history.getByRole("status")).toHaveTextContent("Loading history…");

  fireEvent.change(date, { target: { value: "2025-12-03" } });
  await history.findByText("No Time Entries for this day.");
  await act(async () => earlier.resolve());
  expect(date).toHaveValue("2025-12-03");
  expect(history.queryByText("Reading")).toBeNull();
});

test("restarts History when a continuation is still loading in the previous zone", async () => {
  const requested = Promise.withResolvers<void>();
  const delayed = Promise.withResolvers<void>();
  const earlier = "2025-12-08";
  const newToday = "2025-12-14";
  let zone = session.timeZone;
  const view = renderTracking(
    async (config) => {
      if (config.params.timeZone === "Etc/UTC") {
        expect(config.params.through).toBeUndefined();
        return response(config, { ...emptyPage(newToday), timeZone: zone });
      }
      if (config.params.through === earlier) {
        requested.resolve();
        await delayed.promise;
        return response(config, {
          ...emptyPage(earlier),
          days: [
            { date: earlier, totalMicros: 750_000, portions: [portion] },
            ...emptyPage(earlier).days.slice(1),
          ],
        });
      }
      return response(config, {
        ...emptyPage(through),
        next: { through: earlier, timeZone: zone },
      });
    },
    undefined,
    () => zone,
  );
  const history = within(await view.findByRole("region", { name: "History" }));
  await history.findByText("No Time Entries for this day.");
  const date = history.getByLabelText("History date");
  fireEvent.change(date, { target: { value: earlier } });
  await requested.promise;

  zone = "Etc/UTC";
  fireEvent.focus(window);
  await waitFor(() => expect(date).not.toBeInTheDocument());
  expect(
    await history.findByText("No Time Entries for this day."),
  ).toBeVisible();
  await act(async () => delayed.resolve());
  expect(history.getByLabelText("History date")).toHaveValue(newToday);
  expect(history.queryByText("Reading")).toBeNull();
});

test("reports an already absent Time Entry even when refreshing History fails", async () => {
  let deleted = false;
  let failRefresh = true;
  const requests: string[] = [];
  const view = renderTracking(
    async (config) => {
      if (deleted && failRefresh) throw new Error("History unavailable");
      const page = emptyPage(config.params.through ?? through);
      if (!deleted) {
        page.days[1] = {
          date: page.days[1].date,
          totalMicros: 750_000,
          portions: [portion],
        };
      }
      return response(config, page);
    },
    undefined,
    session.timeZone,
    async (config) => {
      requests.push(config.method ?? "");
      if (config.method === "delete") {
        expect(config.headers.get("X-CSRF-TOKEN")).toBe("csrf-value");
        expect(config.headers.get("If-Match")).toBe(portion.timeEntry.etag);
        deleted = true;
        throw new Error("Connection interrupted");
      }
      throw entryProblem(config, 404, "not-found");
    },
  );

  const history = within(await view.findByRole("region", { name: "History" }));
  await history.findByText("No Time Entries for this day.");
  fireEvent.click(history.getByRole("button", { name: "Previous day" }));
  fireEvent.click(
    await history.findByRole("button", { name: "Delete Reading" }),
  );
  const dialog = within(
    await screen.findByRole("dialog", { name: "Delete Time Entry?" }),
  );
  fireEvent.click(dialog.getByRole("button", { name: "Delete" }));

  expect(
    await history.findByText("Time Entry was already absent."),
  ).toBeVisible();
  expect(requests).toEqual(["delete", "get"]);
  expect(history.getByLabelText("History date")).toHaveValue("2025-12-14");
  expect(await history.findByRole("alert")).toHaveTextContent(
    "Couldn’t load history.",
  );
  failRefresh = false;
  fireEvent.click(history.getByRole("button", { name: "Retry refresh" }));

  expect(
    await history.findByText("No Time Entries for this day."),
  ).toBeVisible();
  expect(history.getByText("Time Entry was already absent.")).toBeVisible();
  expect(history.getByRole("heading", { name: "History" })).toHaveFocus();
});

test.each([
  {
    changed: false,
    firstReadFails: true,
    name: "original tag after a failed read",
  },
  {
    changed: true,
    firstReadFails: false,
    name: "new tag only after reviewing the changed entry",
  },
])(
  "retries an interrupted delete with the $name",
  async ({ changed, firstReadFails }) => {
    const entry = portion.timeEntry;
    const current = changed
      ? { ...entry, etag: '"new-tag"', description: "Revised reading" }
      : entry;
    const requests: string[] = [];
    let writes = 0;
    let reads = 0;
    const view = renderTracking(
      async (config) => {
        const page = emptyPage(config.params.through ?? through);
        if (writes < 2) {
          page.days[0] = {
            date: through,
            totalMicros: 750_000,
            portions: [portion],
          };
        }
        return response(config, page);
      },
      undefined,
      session.timeZone,
      async (config) => {
        if (config.method === "get") {
          requests.push("read");
          if (++reads === 1 && firstReadFails)
            throw new Error("Read interrupted");
          return {
            ...response(config, current),
            headers: { etag: current.etag },
          };
        }
        requests.push(String(config.headers.get("If-Match")));
        if (++writes === 1) throw new Error("Write interrupted");
        return { ...response(config, undefined), status: 204 };
      },
    );

    const history = within(
      await view.findByRole("region", { name: "History" }),
    );
    fireEvent.click(
      await history.findByRole("button", { name: "Delete Reading" }),
    );
    const firstDialog = within(
      await screen.findByRole("dialog", { name: "Delete Time Entry?" }),
    );
    await act(async () => {
      fireEvent.click(firstDialog.getByRole("button", { name: "Delete" }));
    });

    if (firstReadFails) {
      await screen.findByRole("button", { name: "Check Time Entry" });
      expect(requests).toEqual([entry.etag, "read"]);
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      fireEvent.click(
        await history.findByRole("button", { name: "Resume deletion" }),
      );
      fireEvent.click(
        await screen.findByRole("button", { name: "Check Time Entry" }),
      );
    }

    const retry = await screen.findByRole("button", {
      name: changed ? "Delete updated Time Entry" : "Retry Delete",
    });
    expect(requests).toEqual(
      firstReadFails ? [entry.etag, "read", "read"] : [entry.etag, "read"],
    );
    if (changed) {
      const dialog = within(
        screen.getByRole("dialog", { name: "Delete Time Entry?" }),
      );
      expect(dialog.getByText("Revised reading")).toBeVisible();
      expect(dialog.getByText(/changed since/)).toBeVisible();
    }
    fireEvent.click(retry);

    expect(await history.findByText("Time Entry deleted.")).toBeVisible();
    expect(requests.at(-1)).toBe(current.etag);
    expect(
      await history.findByText("No Time Entries for this day."),
    ).toBeVisible();
  },
);

test("keeps other Delete actions available while a Time Entry still needs checking", async () => {
  const reading = portion.timeEntry;
  const writing = {
    startAt: endAt,
    endAt: "2025-12-14T16:00:01.500001Z",
    durationMicros: 750_000,
    timeEntry: {
      ...reading,
      entryId: "4568ad46-a677-4ab7-8e60-6f60098831c5",
      startAt: endAt,
      endAt: "2025-12-14T16:00:01.500001Z",
      description: "Writing",
    },
  };
  let writingDeleted = false;
  const requests: string[] = [];
  const view = renderTracking(
    async (config) => {
      const page = emptyPage(config.params.through ?? through);
      page.days[0] = {
        date: through,
        totalMicros: writingDeleted ? 750_000 : 1_500_000,
        portions: writingDeleted ? [portion] : [portion, writing],
      };
      return response(config, page);
    },
    undefined,
    session.timeZone,
    async (config) => {
      if (config.url === `/time-entries/${reading.entryId}`) {
        requests.push(config.method ?? "");
        if (!writingDeleted) throw new Error("Connection interrupted");
        return {
          ...response(config, reading),
          headers: { etag: reading.etag },
        };
      }
      writingDeleted = true;
      return { ...response(config, undefined), status: 204 };
    },
  );

  const history = within(await view.findByRole("region", { name: "History" }));
  const deleteReading = await history.findByRole("button", {
    name: "Delete Reading",
  });
  fireEvent.click(deleteReading);
  const dialog = () =>
    within(screen.getByRole("dialog", { name: "Delete Time Entry?" }));
  fireEvent.click(dialog().getByRole("button", { name: "Delete" }));
  await screen.findByRole("button", { name: "Check Time Entry" });
  fireEvent.click(dialog().getByRole("button", { name: "Cancel" }));

  const deleteWriting = history.getByRole("button", { name: "Delete Writing" });
  expect(deleteWriting).toBeEnabled();
  fireEvent.click(deleteWriting);
  expect(dialog().getByText("Writing")).toBeVisible();
  fireEvent.click(dialog().getByRole("button", { name: "Delete" }));
  await history.findByText("Time Entry deleted.");

  fireEvent.click(
    await history.findByRole("button", { name: "Delete Reading" }),
  );
  expect(dialog().getByText("Reading")).toBeVisible();
  fireEvent.click(dialog().getByRole("button", { name: "Check Time Entry" }));
  expect(
    await dialog().findByRole("button", { name: "Retry Delete" }),
  ).toBeEnabled();
  expect(requests).toEqual(["delete", "get", "get"]);
});

function entryProblem(
  config: InternalAxiosRequestConfig,
  status: number,
  suffix: string,
  details: Record<string, unknown> = {},
) {
  return new AxiosError(suffix, undefined, config, undefined, {
    ...response(config, {
      type: `/api/problems/${suffix}`,
      title: suffix,
      status,
      ...details,
    }),
    status,
  });
}

test("edits the whole Time Entry from a clipped portion and reloads the selected day", async () => {
  const whole = {
    ...portion.timeEntry,
    startAt: "2025-12-14T15:59:59.250001Z",
  };
  let saved = false;
  const view = renderTracking(
    async (config) => {
      if (saved) expect(config.params.through).toBe("2025-12-15");
      const page = emptyPage(config.params.through ?? through);
      page.days[0] = {
        date: page.days[0].date,
        totalMicros: saved ? 2_000_000 : portion.durationMicros,
        portions: [
          {
            ...portion,
            durationMicros: saved ? 2_000_000 : portion.durationMicros,
            timeEntry: saved
              ? { ...whole, description: null, etag: '"2"' }
              : whole,
          },
        ],
      };
      return response(config, page);
    },
    undefined,
    session.timeZone,
    async (config) => {
      expect(config.method).toBe("patch");
      expect(config.headers.get("If-Match")).toBe(whole.etag);
      expect(config.headers.get("X-CSRF-TOKEN")).toBe("csrf-value");
      expect(JSON.parse(config.data)).toEqual({
        end: { localDateTime: "2025-12-15T00:00:02" },
        timeZone: "Asia/Manila",
        description: null,
      });
      saved = true;
      return {
        ...response(config, {
          ...whole,
          endAt: "2025-12-14T16:00:02Z",
          description: null,
          etag: '"2"',
        }),
        headers: { etag: '"2"' },
      };
    },
  );
  const history = within(await view.findByRole("region", { name: "History" }));
  const trigger = await history.findByRole("button", { name: "Edit Reading" });
  trigger.focus();
  fireEvent.click(trigger);
  let dialog = within(
    await screen.findByRole("dialog", { name: "Edit Time Entry" }),
  );
  expect(dialog.getByLabelText("Start", { exact: true })).toHaveValue(
    "2025-12-14T23:59:59",
  );
  fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(trigger).toHaveFocus());
  fireEvent.click(trigger);
  dialog = within(
    await screen.findByRole("dialog", { name: "Edit Time Entry" }),
  );
  fireEvent.change(dialog.getByLabelText("End", { exact: true }), {
    target: { value: "2025-12-15T00:00:02" },
  });
  fireEvent.change(dialog.getByLabelText("Description (optional)"), {
    target: { value: "" },
  });
  fireEvent.click(dialog.getByRole("button", { name: "Save Time Entry" }));
  expect(await history.findByText("Time Entry saved.")).toBeVisible();
  expect(await history.findAllByText("00:00:02")).toHaveLength(2);
  expect(
    history.getByRole("button", { name: "Edit Time Entry" }),
  ).toHaveFocus();
});

test("restores focus to the exact History portion used to resume an edit", async () => {
  const timeZone = "America/St_Johns";
  const whole = {
    ...portion.timeEntry,
    startAt: "2010-11-07T02:29:00Z",
    endAt: "2010-11-07T03:31:00Z",
  };
  const edited = { ...whole, description: "Corrected", etag: '"2"' };
  const firstMidnight = "2010-11-07T02:30:00Z";
  const transition = "2010-11-07T02:31:00Z";
  const secondMidnight = "2010-11-07T03:30:00Z";
  let attempts = 0;
  const view = renderTracking(
    async (config) => {
      const page = emptyPage(config.params.through ?? "2010-11-07");
      page.timeZone = timeZone;
      const timeEntry = attempts === 2 ? edited : whole;
      for (const day of page.days) {
        if (day.date === "2010-11-06") {
          day.totalMicros = 3_600_000_000;
          day.portions = [
            {
              startAt: transition,
              endAt: secondMidnight,
              durationMicros: 3_540_000_000,
              timeEntry,
            },
            {
              startAt: whole.startAt,
              endAt: firstMidnight,
              durationMicros: 60_000_000,
              timeEntry,
            },
          ];
        } else if (day.date === "2010-11-07") {
          day.totalMicros = 120_000_000;
          day.portions = [
            {
              startAt: secondMidnight,
              endAt: whole.endAt,
              durationMicros: 60_000_000,
              timeEntry,
            },
            {
              startAt: firstMidnight,
              endAt: transition,
              durationMicros: 60_000_000,
              timeEntry,
            },
          ];
        }
      }
      return response(config, page);
    },
    undefined,
    timeZone,
    async (config) => {
      if (config.method === "get") {
        return { ...response(config, whole), headers: { etag: whole.etag } };
      }
      if (++attempts === 1) throw new Error("Connection interrupted");
      return { ...response(config, edited), headers: { etag: edited.etag } };
    },
  );
  const history = within(await view.findByRole("region", { name: "History" }));
  await history.findAllByRole("button", { name: "Edit Reading" });
  fireEvent.click(history.getByRole("button", { name: "Previous day" }));
  const previousDay = await history.findAllByRole("button", {
    name: "Edit Reading",
  });
  fireEvent.click(previousDay[0]);
  const dialog = () =>
    within(screen.getByRole("dialog", { name: "Edit Time Entry" }));
  fireEvent.change(dialog().getByLabelText("Description (optional)"), {
    target: { value: "Corrected" },
  });
  fireEvent.click(dialog().getByRole("button", { name: "Save Time Entry" }));
  await screen.findByRole("button", { name: "Retry Edit" });
  fireEvent.click(dialog().getByRole("button", { name: "Close" }));
  fireEvent.click(history.getByRole("button", { name: "Next day" }));

  const origins = await history.findAllByRole("button", {
    name: "Edit Reading",
  });
  expect(origins).toHaveLength(2);
  origins[1].focus();
  fireEvent.click(origins[1]);
  fireEvent.click(dialog().getByRole("button", { name: "Retry Edit" }));
  const refreshed = await history.findAllByRole("button", {
    name: "Edit Corrected",
  });
  expect(refreshed).toHaveLength(2);
  await waitFor(() => expect(refreshed[1]).toHaveFocus());
});

test.each(["matching", "changed", "retry"] as const)(
  "reads an uncertain edit before acting on a %s current version",
  async (outcome) => {
    const changedConcurrently = outcome !== "matching";
    const latest = {
      ...portion.timeEntry,
      description: changedConcurrently ? "Changed in another tab" : "My draft",
      ...(changedConcurrently
        ? { startAt: "2025-12-14T16:00:00.000002Z" }
        : {}),
      etag: '"2"',
    };
    const requests: string[] = [];
    let failRefresh = true;
    const view = renderTracking(
      async (config) => {
        if (requests.includes("get") && failRefresh)
          throw new Error("History unavailable");
        const page = emptyPage(config.params.through ?? through);
        page.days[0] = {
          date: page.days[0].date,
          totalMicros: portion.durationMicros,
          portions: [portion],
        };
        return response(config, page);
      },
      undefined,
      session.timeZone,
      async (config) => {
        requests.push(config.method ?? "");
        if (config.method === "get") {
          return {
            ...response(config, latest),
            headers: { etag: latest.etag },
          };
        }
        expect(JSON.parse(config.data)).toEqual({ description: "My draft" });
        if (requests.length === 1) {
          expect(config.headers.get("If-Match")).toBe(portion.timeEntry.etag);
          throw new Error("Connection interrupted");
        }
        expect(config.headers.get("If-Match")).toBe(latest.etag);
        if (outcome === "retry" && requests.length === 3) {
          throw new Error("Another response was interrupted");
        }
        const confirmed = { ...latest, description: "My draft", etag: '"3"' };
        return {
          ...response(config, confirmed),
          headers: { etag: confirmed.etag },
        };
      },
    );
    const history = within(
      await view.findByRole("region", { name: "History" }),
    );
    fireEvent.click(
      await history.findByRole("button", { name: "Edit Reading" }),
    );
    const dialog = within(
      await screen.findByRole("dialog", { name: "Edit Time Entry" }),
    );
    const description = dialog.getByLabelText("Description (optional)");
    fireEvent.change(description, { target: { value: "My draft" } });
    fireEvent.click(dialog.getByRole("button", { name: "Save Time Entry" }));
    if (changedConcurrently) {
      // Fetching the CSRF token temporarily hides and reopens the private dialog.
      const confirmation = await screen.findByRole("button", {
        name: "Save against current version",
      });
      const reopened = within(
        screen.getByRole("dialog", { name: "Edit Time Entry" }),
      );
      expect(reopened.getByText("Changed in another tab")).toBeVisible();
      expect(reopened.getByLabelText("Description (optional)")).toHaveValue(
        "My draft",
      );
      expect(requests).toEqual(["patch", "get"]);
      fireEvent.click(confirmation);
      if (outcome === "retry") {
        const retry = await screen.findByRole("button", { name: "Retry Edit" });
        expect(requests).toEqual(["patch", "get", "patch", "get"]);
        fireEvent.click(retry);
      }
    }
    const saved = changedConcurrently
      ? "Time Entry saved."
      : "The current Time Entry matches your edit.";
    expect(await history.findByText(saved)).toBeVisible();
    expect(await history.findByText("Couldn’t load history.")).toBeVisible();
    failRefresh = false;
    fireEvent.click(history.getByRole("button", { name: "Retry refresh" }));
    expect(await history.findByText("Reading")).toBeVisible();
    expect(history.getByText(saved)).toBeVisible();
    expect(requests).toEqual(
      outcome === "retry"
        ? ["patch", "get", "patch", "get", "patch"]
        : changedConcurrently
          ? ["patch", "get", "patch"]
          : ["patch", "get"],
    );
  },
);

test("can change the occurrence of a repeated local time without changing its wall time", async () => {
  const timeZone = "America/New_York";
  const startAt = "2025-11-02T05:30:00.250001Z";
  const endAt = "2025-11-02T07:15:00.750001Z";
  const timeEntry = { ...portion.timeEntry, startAt, endAt };
  const view = renderTracking(
    async (config) => {
      const page = emptyPage(config.params.through ?? "2025-11-02");
      page.timeZone = timeZone;
      page.days[0] = {
        date: page.days[0].date,
        totalMicros: 6_300_500_000,
        portions: [
          { startAt, endAt, durationMicros: 6_300_500_000, timeEntry },
        ],
      };
      return response(config, page);
    },
    undefined,
    timeZone,
    async (config) => {
      expect(JSON.parse(config.data)).toEqual({
        timeZone,
        start: { localDateTime: "2025-11-02T01:30:00", offset: "-05:00" },
      });
      return {
        ...response(config, {
          ...timeEntry,
          startAt: "2025-11-02T06:30:00Z",
          etag: '"2"',
        }),
        headers: { etag: '"2"' },
      };
    },
  );
  const history = within(await view.findByRole("region", { name: "History" }));
  fireEvent.click(await history.findByRole("button", { name: "Edit Reading" }));
  const dialog = within(
    await screen.findByRole("dialog", { name: "Edit Time Entry" }),
  );
  const occurrences = dialog.getByRole("combobox", {
    name: "Start occurrence",
  });
  expect(occurrences).toHaveValue("-04:00");
  fireEvent.change(occurrences, { target: { value: "-05:00" } });
  fireEvent.click(dialog.getByRole("button", { name: "Save Time Entry" }));
  expect(await history.findByText("Time Entry saved.")).toBeVisible();
});

test("keeps edit fields after interval validation and a saved-zone change", async () => {
  let zone = session.timeZone;
  let writes = 0;
  const view = renderTracking(
    async (config) => {
      const page = emptyPage(config.params.through ?? through);
      page.timeZone = zone;
      page.days[0] = {
        date: page.days[0].date,
        totalMicros: portion.durationMicros,
        portions: [portion],
      };
      return response(config, page);
    },
    undefined,
    () => zone,
    async (config) => {
      expect(config.headers.get("If-Match")).toBe(portion.timeEntry.etag);
      const payload = JSON.parse(config.data);
      writes++;
      if (writes === 1) {
        throw entryProblem(config, 422, "validation-failed", {
          errors: [
            {
              pointer: "/end",
              code: "end-not-after-start",
              detail: "End must be after start.",
            },
          ],
        });
      }
      if (writes === 2) {
        expect(payload).toEqual({
          timeZone: zone,
          end: { localDateTime: "2025-12-15T00:00:02" },
          description: "Keep my draft",
        });
        zone = "Etc/UTC";
        throw entryProblem(config, 409, "time-zone-changed", {
          currentTimeZone: zone,
        });
      }
      expect(payload).toEqual({
        timeZone: "Etc/UTC",
        end: { localDateTime: "2025-12-15T00:00:02" },
        description: "Keep my draft",
      });
      return {
        ...response(config, {
          ...portion.timeEntry,
          endAt: "2025-12-15T00:00:02Z",
          description: "Keep my draft",
          etag: '"2"',
        }),
        headers: { etag: '"2"' },
      };
    },
  );
  const history = within(await view.findByRole("region", { name: "History" }));
  fireEvent.click(await history.findByRole("button", { name: "Edit Reading" }));
  function dialog() {
    return within(screen.getByRole("dialog", { name: "Edit Time Entry" }));
  }
  function setEnd(value: string) {
    fireEvent.change(dialog().getByLabelText("End", { exact: true }), {
      target: { value },
    });
  }
  function save() {
    fireEvent.click(dialog().getByRole("button", { name: "Save Time Entry" }));
  }
  setEnd("2025-12-14T23:59:59");
  fireEvent.change(dialog().getByLabelText("Description (optional)"), {
    target: { value: "Keep my draft" },
  });
  save();
  await screen.findByText("End must be after start.");
  expect(dialog().getByLabelText("End", { exact: true })).toHaveFocus();
  expect(dialog().getByLabelText("End", { exact: true })).toHaveValue(
    "2025-12-14T23:59:59",
  );
  expect(dialog().getByLabelText("Description (optional)")).toHaveValue(
    "Keep my draft",
  );

  setEnd("2025-12-15T00:00:02");
  save();
  await screen.findByText("Review your draft in the saved time zone, Etc/UTC.");
  expect(dialog().getByLabelText("Start", { exact: true })).toHaveValue(
    "2025-12-14T16:00",
  );
  expect(dialog().getByLabelText("End", { exact: true })).toHaveValue(
    "2025-12-15T00:00:02",
  );
  expect(dialog().getByLabelText("Description (optional)")).toHaveValue(
    "Keep my draft",
  );
  save();
  expect(await history.findByText("Time Entry saved.")).toBeVisible();
  expect(writes).toBe(3);
});

test.each([
  { stale: true, currentStart: "2025-11-02T05:30:00Z", outcome: "stale edit" },
  {
    stale: false,
    currentStart: "2025-11-02T06:30:00Z",
    outcome: "lost response",
  },
])(
  "requires review of an unspecified repeated occurrence after a $outcome",
  async ({ stale, currentStart }) => {
    const timeZone = "America/New_York";
    const startAt = "2025-11-02T04:00:00Z";
    const endAt = "2025-11-02T07:30:00Z";
    const timeEntry = { ...portion.timeEntry, startAt, endAt };
    const current = {
      ...timeEntry,
      startAt: currentStart,
      etag: '"2"',
    };
    const view = renderTracking(
      async (config) => {
        const page = emptyPage(config.params.through ?? "2025-11-02");
        page.timeZone = timeZone;
        page.days[0] = {
          date: page.days[0].date,
          totalMicros: 12_600_000_000,
          portions: [
            { startAt, endAt, durationMicros: 12_600_000_000, timeEntry },
          ],
        };
        return response(config, page);
      },
      undefined,
      timeZone,
      async (config) => {
        if (config.method === "get") {
          return {
            ...response(config, current),
            headers: { etag: current.etag },
          };
        }
        expect(JSON.parse(config.data)).toEqual({
          timeZone,
          start: { localDateTime: "2025-11-02T01:30:00" },
        });
        if (stale) throw entryProblem(config, 412, "stale-time-entry");
        throw new Error("Validation response was interrupted");
      },
    );
    const history = within(
      await view.findByRole("region", { name: "History" }),
    );
    fireEvent.click(
      await history.findByRole("button", { name: "Edit Reading" }),
    );
    const dialog = within(
      await screen.findByRole("dialog", { name: "Edit Time Entry" }),
    );
    fireEvent.change(dialog.getByLabelText("Start", { exact: true }), {
      target: { value: "2025-11-02T01:30" },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Save Time Entry" }));
    expect(
      await screen.findByRole("button", {
        name: "Save against current version",
      }),
    ).toBeVisible();
  },
);
