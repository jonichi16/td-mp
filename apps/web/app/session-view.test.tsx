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
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { getCsrf, getSession, type Session, signOut } from "../lib/session";
import { SessionBoundary } from "./session-boundary";
import { SessionView } from "./session-view";

vi.mock(import("../lib/session"), async (load) => ({
  ...(await load()),
  getCsrf: vi.fn(),
  getSession: vi.fn(),
  signOut: vi.fn(),
}));

const account = {
  state: "setupRequired",
  email: "steph@example.com",
  timeZone: null,
} satisfies Session;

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
