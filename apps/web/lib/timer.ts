import { z } from "zod";
import { api } from "./api";

const timeout = 15_000;
const startedTimer = z.object({
  timerId: z.uuid(),
  startedAt: z.iso.datetime(),
});
const stoppedTimer = startedTimer.extend({
  stoppedAt: z.iso.datetime(),
  timeEntryId: z.uuid(),
});
const currentTimer = z.object({
  serverNow: z.iso.datetime(),
  runningTimer: startedTimer.nullable(),
});

export type CurrentTimer = z.infer<typeof currentTimer>;

export async function readCurrentTimer(signal: AbortSignal) {
  const response = await api.get<unknown>("/timers/current", {
    signal,
    timeout,
  });
  return currentTimer.parse(response.data);
}

export async function startTimer(
  actionId: string,
  csrf: string,
  signal: AbortSignal,
) {
  const response = await api.post<unknown>(
    "/timers/start",
    { actionId },
    { headers: { "X-CSRF-TOKEN": csrf }, signal, timeout },
  );
  return startedTimer.parse(response.data);
}

export async function stopTimer(
  timerId: string,
  csrf: string,
  signal: AbortSignal,
) {
  const response = await api.post<unknown>(
    `/timers/${timerId}/stop`,
    undefined,
    { headers: { "X-CSRF-TOKEN": csrf }, signal, timeout },
  );
  return stoppedTimer.parse(response.data);
}
