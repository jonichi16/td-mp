// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { BroadcastChannel } from "node:worker_threads";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import type { AxiosAdapter, InternalAxiosRequestConfig } from "axios";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "../lib/api";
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
  timeZone = session.timeZone,
) {
  const readySession = { ...session, timeZone };
  api.defaults.adapter = async (config) => {
    if (config.url === "/session") return response(config, readySession);
    if (config.url === "/csrf") {
      return response(config, { token: "csrf-value", session: readySession });
    }
    if (timer && config.url?.startsWith("/timers/")) return timer(config);
    if (config.url === "/timers/current") {
      return response(config, { runningTimer: null, serverNow: endAt });
    }
    if (config.url === "/history") return history(config);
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

function emptyPage(through: string) {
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
