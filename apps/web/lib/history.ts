import { z } from "zod";
import { ApiProblemError, api, readProblem } from "./api";

const timeEntry = z.object({
  entryId: z.uuid(),
  startAt: z.iso.datetime(),
  endAt: z.iso.datetime(),
  description: z.string().nullable(),
  etag: z.string().regex(/^"[^"]*"$/),
});
const portion = z.object({
  startAt: z.iso.datetime(),
  endAt: z.iso.datetime(),
  durationMicros: z.int().nonnegative(),
  timeEntry,
});
const historyDay = z.object({
  date: z.iso.date(),
  totalMicros: z.int().nonnegative(),
  portions: z.array(portion),
});
const historyPage = z.object({
  timeZone: z.string(),
  from: z.iso.date(),
  through: z.iso.date(),
  days: z.array(historyDay).length(7),
  next: z.object({ through: z.iso.date(), timeZone: z.string() }).nullable(),
});

export type HistoryPage = z.infer<typeof historyPage>;
export type HistoryDay = z.infer<typeof historyDay>;

export async function readHistory(
  request: { through?: string; timeZone: string },
  signal: AbortSignal,
) {
  const response = await api
    .get<unknown>("/history", { params: request, signal, timeout: 15_000 })
    .catch((error: unknown) => {
      const problem = readProblem(error);
      throw problem ? new ApiProblemError(problem) : error;
    });
  return historyPage.parse(response.data);
}
