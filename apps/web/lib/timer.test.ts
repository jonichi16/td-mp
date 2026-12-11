import { AxiosError, type AxiosResponse } from "axios";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ApiProblemError, api } from "./api";
import { readCurrentTimer, startTimer, stopTimer } from "./timer";

const originalAdapter = api.defaults.adapter;
const transport = vi.fn();
const timerId = "793b0ab1-c265-4dd8-90e5-0d7cc71e5db1";
const actionId = "af001be2-3c6f-4ec9-8cbf-2b1f61f9e811";
const startedAt = "2026-12-11T03:00:00.000001Z";
const stoppedAt = "2026-12-11T03:01:00.000002Z";

beforeEach(() => {
  api.defaults.adapter = transport;
});
afterEach(() => {
  api.defaults.adapter = originalAdapter;
  transport.mockReset();
});

test("sends Timer identifiers and CSRF credentials and preserves UTC microseconds", async () => {
  const { signal } = new AbortController();
  const started = { timerId, startedAt };
  const current = { serverNow: stoppedAt, runningTimer: started };
  const stopped = {
    ...started,
    stoppedAt,
    timeEntryId: "4568ad46-a677-4ab7-8e60-6f60098831c5",
  };
  transport
    .mockResolvedValueOnce({ data: current })
    .mockResolvedValueOnce({ data: started })
    .mockResolvedValueOnce({ data: stopped });

  await expect(readCurrentTimer(signal)).resolves.toEqual(current);
  await expect(startTimer(actionId, "csrf-value", signal)).resolves.toEqual(
    started,
  );
  await expect(stopTimer(timerId, "csrf-value", signal)).resolves.toEqual(
    stopped,
  );

  expect(transport.mock.calls[0][0]).toMatchObject({
    baseURL: "/api",
    method: "get",
    url: "/timers/current",
    signal,
  });
  expect(transport.mock.calls[1][0]).toMatchObject({
    method: "post",
    url: "/timers/start",
    data: JSON.stringify({ actionId }),
    headers: { "X-CSRF-TOKEN": "csrf-value" },
    signal,
  });
  expect(transport.mock.calls[2][0]).toMatchObject({
    method: "post",
    url: `/timers/${timerId}/stop`,
    headers: { "X-CSRF-TOKEN": "csrf-value" },
    signal,
  });
  expect(transport.mock.calls[2][0].data).toBeUndefined();
});

test("rejects success bodies with invalid identifiers or non-UTC timestamps", async () => {
  const { signal } = new AbortController();
  transport
    .mockResolvedValueOnce({
      data: { serverNow: "2026-12-11T03:01:00+01:00", runningTimer: null },
    })
    .mockResolvedValueOnce({ data: { timerId: "not-a-uuid", startedAt } })
    .mockResolvedValueOnce({ data: { timerId, startedAt, stoppedAt } });

  await expect(readCurrentTimer(signal)).rejects.toThrow();
  await expect(startTimer(actionId, "csrf-value", signal)).rejects.toThrow();
  await expect(stopTimer(timerId, "csrf-value", signal)).rejects.toThrow();
});

test("exposes parsed Timer Problem Details only when they match the HTTP status", async () => {
  const { signal } = new AbortController();
  const problem = {
    type: "/api/problems/retryable-clock",
    title: "Service Unavailable",
    status: 503,
    detail: "The server clock prevented the Timer action. Try again.",
  };
  function rejectResponse(data: unknown, status: number) {
    transport.mockImplementationOnce((config) => {
      const response: AxiosResponse = {
        data,
        status,
        statusText: "Request failed",
        headers: {},
        config,
      };
      throw new AxiosError(
        "Request failed",
        undefined,
        config,
        undefined,
        response,
      );
    });
  }

  rejectResponse(problem, 503);
  const rejectedStart = startTimer(actionId, "csrf-value", signal);
  await expect(rejectedStart).rejects.toBeInstanceOf(ApiProblemError);
  await expect(rejectedStart).rejects.toMatchObject({ problem });
  rejectResponse({ ...problem, status: 404 }, 503);
  await expect(
    stopTimer(timerId, "csrf-value", signal),
  ).rejects.not.toBeInstanceOf(ApiProblemError);
  rejectResponse(
    { type: "/api/problems/authentication-required", status: 401 },
    401,
  );
  await expect(readCurrentTimer(signal)).rejects.not.toBeInstanceOf(
    ApiProblemError,
  );
});
