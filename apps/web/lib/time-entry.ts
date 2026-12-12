import { z } from "zod";
import { ApiProblemError, api, readProblem } from "./api";

export const localDateTime = z.iso.datetime({ local: true, precision: 0 });

export type LocalTimeEndpoint = { localDateTime: string; offset?: string };

export type AddTimeEntry = {
  actionId: string;
  timeZone: string;
  start: LocalTimeEndpoint;
  end: LocalTimeEndpoint;
  description?: string;
};

export type TimeEntryChanges = {
  endpoints?: { timeZone: string } & (
    | { start: LocalTimeEndpoint; end?: LocalTimeEndpoint }
    | { start?: LocalTimeEndpoint; end: LocalTimeEndpoint }
  );
  description?: string | null;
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
    .catch(throwTimeEntryError);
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
    .catch(throwTimeEntryError);
  return confirmedEntry(entryId, response.data, response.headers.etag);
}

export async function editTimeEntry(
  { entryId, etag }: TimeEntry,
  { endpoints, description }: TimeEntryChanges,
  csrf: string,
  signal: AbortSignal,
) {
  const response = await api
    .patch<unknown>(
      `/time-entries/${entryId}`,
      { ...endpoints, description },
      {
        headers: { "X-CSRF-TOKEN": csrf, "If-Match": etag },
        signal,
        timeout: 15_000,
      },
    )
    .catch(throwTimeEntryError);
  const edited = confirmedEntry(entryId, response.data, response.headers.etag);
  if (edited.etag === etag) {
    throw new Error("The response did not confirm a new Time Entry version.");
  }
  return edited;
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
    .catch(throwTimeEntryError);
  if (response.status !== 204) {
    throw new Error("The response did not confirm deletion.");
  }
}

function confirmedEntry(entryId: string, data: unknown, tag: unknown) {
  const entry = timeEntry.parse(data);
  if (entry.entryId !== entryId || entry.etag !== tag) {
    throw new Error("The response did not identify the current Time Entry.");
  }
  return entry;
}

function throwTimeEntryError(error: unknown): never {
  const problem = readProblem(error);
  throw problem ? new ApiProblemError(problem) : error;
}
