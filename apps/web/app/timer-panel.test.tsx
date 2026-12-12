// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { BroadcastChannel } from "node:worker_threads";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { AxiosAdapter, InternalAxiosRequestConfig } from "axios";
import { afterEach, beforeEach, expect, test } from "vitest";
import { api } from "../lib/api";
import { SessionBoundary } from "./session-boundary";
import { SessionView } from "./session-view";

const originalAdapter = api.defaults.adapter;
const account = {
  state: "ready",
  email: "timer@example.com",
  timeZone: "Asia/Manila",
};
const started = {
  timerId: "793b0ab1-c265-4dd8-90e5-0d7cc71e5db1",
  startedAt: "2026-12-11T03:00:00.000001Z",
};
const stopped = {
  ...started,
  stoppedAt: "2026-12-11T03:01:00.000002Z",
  timeEntryId: "4568ad46-a677-4ab7-8e60-6f60098831c5",
};
const retryStart = () => screen.findByRole("button", { name: "Retry Start" });

beforeEach(() => {
  Object.defineProperty(window, "BroadcastChannel", {
    value: BroadcastChannel,
    configurable: true,
  });
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, "BroadcastChannel");
  api.defaults.adapter = originalAdapter;
});

function renderTracking(transport: AxiosAdapter) {
  api.defaults.adapter = transport;
  render(
    <SessionBoundary>
      <SessionView />
    </SessionBoundary>,
  );
}

function response(config: InternalAxiosRequestConfig, data: unknown) {
  return { config, data, status: 200, statusText: "OK", headers: {} };
}

async function clickTimerAction(name: string) {
  const button = await screen.findByRole("button", { name });
  await waitFor(() => expect(button).toHaveAttribute("aria-disabled", "false"));
  fireEvent.click(button);
}

test("replays uncertain Start and Stop and keeps a confirmed save visible across a failed refresh", async () => {
  const startBodies: string[] = [];
  const stopPaths: string[] = [];
  const stopPath = `/timers/${started.timerId}/stop`;
  let runningTimer: typeof started | null = null;
  let failRefresh = false;
  renderTracking(async (config) => {
    switch (config.url) {
      case "/session":
        return response(config, account);
      case "/csrf":
        return response(config, { token: "csrf-value", session: account });
      case "/timers/current":
        if (failRefresh) throw new Error("Timer read failed");
        return response(config, { serverNow: stopped.stoppedAt, runningTimer });
      case "/timers/start":
        startBodies.push(config.data);
        runningTimer = started;
        if (startBodies.length === 1) throw new Error("Start receipt was lost");
        return response(config, started);
      case stopPath:
        stopPaths.push(config.url);
        runningTimer = null;
        if (stopPaths.length === 1) throw new Error("Stop receipt was lost");
        failRefresh = true;
        return response(config, stopped);
      default:
        throw new Error(`Unexpected request to ${config.url}`);
    }
  });

  await clickTimerAction("Start");
  expect(
    await screen.findByText("Couldn’t confirm Start. Retry the same action."),
  ).toBeVisible();
  await clickTimerAction("Retry Start");
  expect(await screen.findByText("Start confirmed.")).toBeVisible();
  expect(JSON.parse(startBodies[0])).toEqual({ actionId: expect.any(String) });
  expect(startBodies).toEqual([startBodies[0], startBodies[0]]);

  await clickTimerAction("Stop");
  expect(
    await screen.findByText("Couldn’t confirm Stop. Retry the same action."),
  ).toBeVisible();
  await clickTimerAction("Retry Stop");
  expect(stopPaths).toEqual([stopPath, stopPath]);
  expect(await screen.findByText("Time Entry saved.")).toBeVisible();
  expect(await screen.findByText("Couldn’t refresh the Timer.")).toBeVisible();

  failRefresh = false;
  const timer = within(screen.getByRole("region", { name: "Timer" }));
  fireEvent.click(timer.getByRole("button", { name: "Retry refresh" }));
  expect(await screen.findByText("Stopped", { exact: true })).toBeVisible();
  expect(screen.getByText("Time Entry saved.")).toBeVisible();
  expect(screen.queryByText("Couldn’t refresh the Timer.")).toBeNull();
});

test("keeps an uncertain submission through a same-Account check and clears it on Account switch", async () => {
  let currentAccount = account;
  const otherAccount = { ...account, email: "other-timer@example.com" };
  renderTracking(async (config) => {
    switch (config.url) {
      case "/session":
        return response(config, currentAccount);
      case "/csrf":
        return response(config, {
          token: "csrf-value",
          session: currentAccount,
        });
      case "/timers/current":
        return response(config, {
          serverNow: stopped.stoppedAt,
          runningTimer: null,
        });
      case "/timers/start":
        throw new Error("Start outcome unknown");
      default:
        throw new Error(`Unexpected request to ${config.url}`);
    }
  });

  await clickTimerAction("Start");
  const pending = await retryStart();
  fireEvent.focus(window);
  expect(await retryStart()).toBe(pending);

  currentAccount = otherAccount;
  fireEvent.focus(window);
  fireEvent.click(
    await screen.findByRole("button", { name: "Account settings" }),
  );
  const settings = screen.getByRole("dialog", { name: "Account settings" });
  expect(within(settings).getByText(otherAccount.email)).toBeVisible();
  fireEvent.click(
    within(settings).getByRole("button", { name: "Close account settings" }),
  );
  expect(await screen.findByRole("button", { name: "Start" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Retry Start" })).toBeNull();
});
