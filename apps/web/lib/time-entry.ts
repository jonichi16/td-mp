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
