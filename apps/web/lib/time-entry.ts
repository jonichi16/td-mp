import { z } from "zod";
import { ApiProblemError, api, readProblem } from "./api";

export const localDateTime = z.iso.datetime({ local: true, precision: 0 });

type Endpoint = { localDateTime: string; offset?: string };

export type AddTimeEntry = {
  actionId: string;
  timeZone: string;
  start: Endpoint;
  end: Endpoint;
  description?: string;
};

const addReceipt = z.object({ timeEntryId: z.uuid() });

export async function addTimeEntry(
  action: AddTimeEntry,
  csrf: string,
  signal: AbortSignal,
) {
  const response = await api
    .post<unknown>("/time-entries", action, {
      headers: { "X-CSRF-TOKEN": csrf },
      signal,
      timeout: 15_000,
    })
    .catch((error: unknown) => {
      const problem = readProblem(error);
      throw problem ? new ApiProblemError(problem) : error;
    });
  return addReceipt.parse(response.data);
}

export const timeEntry = z.object({
  entryId: z.uuid(),
  startAt: z.iso.datetime(),
  endAt: z.iso.datetime(),
  description: z.string().nullable(),
  etag: z.string().regex(/^"[^"]*"$/),
});

export type TimeEntry = z.infer<typeof timeEntry>;

export async function readTimeEntry(entryId: string, signal: AbortSignal) {
  const response = await api
    .get<unknown>(`/time-entries/${entryId}`, { signal, timeout: 15_000 })
    .catch((error: unknown) => {
      const problem = readProblem(error);
      throw problem ? new ApiProblemError(problem) : error;
    });
  const entry = timeEntry.parse(response.data);
  if (entry.entryId !== entryId || entry.etag !== response.headers.etag) {
    throw new Error("The response did not identify the current Time Entry.");
  }
  return entry;
}

export async function deleteTimeEntry(
  { entryId, etag }: TimeEntry,
  csrf: string,
  signal: AbortSignal,
) {
  const response = await api
    .delete(`/time-entries/${entryId}`, {
      headers: { "X-CSRF-TOKEN": csrf, "If-Match": etag },
      signal,
      timeout: 15_000,
    })
    .catch((error: unknown) => {
      const problem = readProblem(error);
      throw problem ? new ApiProblemError(problem) : error;
    });
  if (response.status !== 204) {
    throw new Error("The response did not confirm deletion.");
  }
}
