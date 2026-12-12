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
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  getCsrf,
  getSession,
  type ReadySession,
  type Session,
  signOut,
  updateTimeZone,
} from "../lib/session";
import { SessionBoundary } from "./session-boundary";
import { SessionView } from "./session-view";

vi.mock(import("../lib/session"), async (load) => ({
  ...(await load()),
  getCsrf: vi.fn(),
  getSession: vi.fn(),
  signOut: vi.fn(),
  updateTimeZone: vi.fn(),
}));

const account = {
  state: "setupRequired",
  email: "steph@example.com",
  timeZone: null,
} satisfies Session;

const readyAccount = {
  ...account,
  state: "ready",
  timeZone: "Asia/Manila",
} satisfies ReadySession;
const updatedAccount = { ...readyAccount, timeZone: "America/New_York" };

beforeEach(() => {
  vi.stubGlobal("BroadcastChannel", BroadcastChannel);
  vi.mocked(getSession).mockResolvedValue(account);
  vi.mocked(getCsrf).mockResolvedValue({ session: account, token: "csrf" });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

function renderTab() {
  const { container } = render(
    <SessionBoundary>
      <SessionView />
    </SessionBoundary>,
  );
  return within(container);
}

async function openTimeZoneSettings() {
  vi.mocked(getSession).mockResolvedValue(readyAccount);
  vi.mocked(getCsrf).mockResolvedValue({
    session: readyAccount,
    token: "csrf",
  });
  const tab = renderTab();
  fireEvent.click(await tab.findByRole("button", { name: "Account settings" }));
  const settings = () =>
    within(screen.getByRole("dialog", { name: "Account settings" }));
  const input = settings().getByLabelText("Time zone");

  return {
    tab,
    settings,
    input,
    submit(timeZone: string) {
      fireEvent.change(input, { target: { value: timeZone } });
      fireEvent.click(
        settings().getByRole("button", { name: "Save time zone" }),
      );
    },
  };
}

test("clears a receiving tab’s pending action even when the same Account is already signed back in", async () => {
  const sendingTab = renderTab();
  const receivingTab = renderTab();
  let previousRequest: AbortSignal | undefined;
  vi.mocked(signOut)
    .mockImplementationOnce(async (_token, signal) => {
      previousRequest = signal;
      await new Promise<void>((_, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        });
      });
    })
    .mockResolvedValueOnce(undefined);

  const previousAction = await receivingTab.findByRole("button", {
    name: "Sign out",
  });
  fireEvent.click(previousAction);
  await waitFor(() => expect(previousRequest).toBeDefined());
  expect(previousAction).toBeDisabled();

  fireEvent.click(await sendingTab.findByRole("button", { name: "Sign out" }));

  await waitFor(() => expect(previousRequest?.aborted).toBe(true));
  expect(previousAction).not.toBeInTheDocument();
  expect(
    await receivingTab.findByRole("button", { name: "Sign out" }),
  ).toBeEnabled();
  expect(receivingTab.getByText(account.email)).toBeVisible();
});

test("hides private content during focus checks and offers a retry after a transient failure", async () => {
  const { promise, reject } = Promise.withResolvers<Session>();
  vi.mocked(getSession)
    .mockResolvedValueOnce(account)
    .mockReturnValueOnce(promise);
  const tab = renderTab();
  expect(tab.getByRole("status")).toHaveTextContent("Checking your session…");
  expect(tab.queryByText(account.email)).toBeNull();
  const email = await tab.findByText(account.email);
  expect(email).toBeVisible();

  fireEvent.focus(window);
  expect(email).not.toBeVisible();
  expect(tab.getByRole("status")).toHaveTextContent("Checking your session…");

  reject(new Error("Session service unavailable"));
  const retry = await tab.findByRole("button", { name: "Check session again" });
  expect(email).not.toBeVisible();
  fireEvent.click(retry);
  await waitFor(() => expect(email).toBeVisible());
});

test("keeps the newer session when an earlier time-zone save response arrives late", async () => {
  const saved = {
    ...account,
    state: "ready",
    timeZone: "Asia/Manila",
  } satisfies ReadySession;
  const latest = { ...saved, timeZone: "Pacific/Auckland" };
  const save = Promise.withResolvers<ReadySession>();
  vi.mocked(updateTimeZone).mockReturnValueOnce(save.promise);
  const tab = renderTab();
  fireEvent.change(await tab.findByLabelText("Time zone"), {
    target: { value: saved.timeZone },
  });
  fireEvent.click(tab.getByRole("button", { name: "Save time zone" }));
  await waitFor(() => expect(updateTimeZone).toHaveBeenCalledOnce());

  vi.mocked(getSession).mockResolvedValue(latest);
  fireEvent.focus(window);
  expect(await tab.findByText(latest.timeZone)).toBeVisible();

  await act(async () => save.resolve(saved));
  expect(tab.getByText(latest.timeZone)).toBeVisible();
  expect(tab.queryByText(saved.timeZone)).toBeNull();
});

test("changes the saved time zone from Account settings", async () => {
  vi.mocked(updateTimeZone).mockImplementation(async () => {
    vi.mocked(getSession).mockResolvedValue(updatedAccount);
    return updatedAccount;
  });

  const { tab, settings, input, submit } = await openTimeZoneSettings();
  expect(input).toHaveValue(readyAccount.timeZone);
  submit(updatedAccount.timeZone);

  expect(await screen.findByText("Time zone saved.")).toBeVisible();
  expect(settings().getByLabelText("Time zone")).toHaveValue(
    updatedAccount.timeZone,
  );
  expect(tab.getByText(updatedAccount.timeZone)).toBeVisible();
});

test("confirms a lost settings save after retrying the session check", async () => {
  vi.mocked(updateTimeZone).mockImplementation(async () => {
    vi.mocked(getSession)
      .mockRejectedValueOnce(new Error("Session service unavailable"))
      .mockResolvedValue(updatedAccount);
    throw new Error("Save response was interrupted");
  });

  const { tab, settings, submit } = await openTimeZoneSettings();
  submit(updatedAccount.timeZone);
  fireEvent.click(
    await tab.findByRole("button", { name: "Check session again" }),
  );

  expect(await screen.findByText("Time zone saved.")).toBeVisible();
  expect(tab.getByText(updatedAccount.timeZone)).toBeVisible();

  const changedElsewhere = { ...updatedAccount, timeZone: "Pacific/Auckland" };
  vi.mocked(getSession).mockResolvedValue(changedElsewhere);
  fireEvent.focus(window);

  expect(await tab.findByText(changedElsewhere.timeZone)).toBeVisible();
  expect(settings().getByLabelText("Time zone")).toHaveValue(
    changedElsewhere.timeZone,
  );
  expect(settings().getByText("Time zone saved.")).toBeVisible();
  expect(
    settings().queryByText(
      "Couldn’t confirm your time zone was saved. Try again.",
    ),
  ).toBeNull();
});

test("keeps a confirmed time-zone save visible when its session refresh fails", async () => {
  const saved = {
    ...account,
    state: "ready",
    timeZone: "Asia/Manila",
  } satisfies ReadySession;
  const save = Promise.withResolvers<ReadySession>();
  const focusCheck = Promise.withResolvers<Session>();
  vi.mocked(updateTimeZone).mockReturnValueOnce(save.promise);
  const tab = renderTab();
  fireEvent.change(await tab.findByLabelText("Time zone"), {
    target: { value: saved.timeZone },
  });
  fireEvent.click(tab.getByRole("button", { name: "Save time zone" }));
  await waitFor(() => expect(updateTimeZone).toHaveBeenCalledOnce());

  vi.mocked(getSession)
    .mockReturnValueOnce(focusCheck.promise)
    .mockRejectedValueOnce(new Error("Session service unavailable"))
    .mockResolvedValue(saved);
  fireEvent.focus(window);
  await act(async () => save.resolve(saved));
  expect(await tab.findByText(/Time zone saved\./)).toBeVisible();
  expect(tab.getByText(account.email)).not.toBeVisible();
  fireEvent.click(tab.getByRole("button", { name: "Retry refresh" }));

  const zone = await tab.findByText(saved.timeZone);
  expect(zone).toBeVisible();
  await act(async () => focusCheck.resolve(account));
  expect(zone).toBeVisible();
  expect(tab.queryByText(/Time zone saved\./)).toBeNull();
  expect(updateTimeZone).toHaveBeenCalledOnce();
});

test("discards results from a previous Account after restoring a page", async () => {
  const tab = renderTab();
  const previousEmail = await tab.findByText(account.email);
  const previousAction = await tab.findByRole("button", { name: "Sign out" });
  const previousWrite = Promise.withResolvers<void>();
  vi.mocked(signOut).mockReturnValueOnce(previousWrite.promise);
  fireEvent.click(previousAction);
  await waitFor(() => expect(signOut).toHaveBeenCalledOnce());

  const nextAccount = { ...account, email: "andy@example.com" };
  vi.mocked(getSession).mockResolvedValueOnce(nextAccount);
  fireEvent(window, new PageTransitionEvent("pagehide", { persisted: true }));
  expect(previousEmail).not.toBeVisible();
  fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
  await waitFor(() => expect(tab.getByText(nextAccount.email)).toBeVisible());
  expect(previousAction).not.toBeInTheDocument();

  await act(async () => previousWrite.reject(new Error("Late write response")));
  expect(tab.queryByRole("alert")).toBeNull();
  expect(tab.getByRole("button", { name: "Sign out" })).toBeEnabled();
  expect(tab.getByText(nextAccount.email)).toBeVisible();
});
