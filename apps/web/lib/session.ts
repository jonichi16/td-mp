import axios from "axios";
import { z } from "zod";

const api = axios.create({ baseURL: "/api" });
const setupRequiredSchema = z.object({
  state: z.literal("setupRequired"),
  email: z.string(),
  timeZone: z.null(),
});
const sessionSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("signedOut") }),
  setupRequiredSchema,
  z.object({
    state: z.literal("ready"),
    email: z.string(),
    timeZone: z.string(),
  }),
]);
const csrfSchema = z.object({
  token: z.string().min(1),
  session: sessionSchema,
});
const problemSchema = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int().min(400).max(599),
  detail: z.string().optional(),
  errors: z
    .array(
      z.object({ pointer: z.string(), code: z.string(), detail: z.string() }),
    )
    .optional(),
});

export type Session = z.infer<typeof sessionSchema>;

export async function getSession(signal?: AbortSignal) {
  const response = await api.get<unknown>("/session", { signal });
  return sessionSchema.parse(response.data);
}

export async function getCsrf(signal?: AbortSignal) {
  const response = await api.get<unknown>("/csrf", { signal });
  return csrfSchema.parse(response.data);
}

export async function requestVerificationEmail(email: string, csrf: string) {
  const response = await api.post<unknown>(
    "/auth/verification/request",
    { email },
    {
      headers: { "X-CSRF-TOKEN": csrf },
    },
  );
  if (response.status !== 202)
    throw new Error("The verification request was not acknowledged.");
}

export async function completeVerification(
  token: string,
  password: string,
  csrf: string,
) {
  const response = await api.post<unknown>(
    "/auth/verification/complete",
    { token, password },
    { headers: { "X-CSRF-TOKEN": csrf } },
  );
  return setupRequiredSchema.parse(response.data);
}

export function readProblem(error: unknown) {
  if (!axios.isAxiosError(error)) return undefined;
  const result = problemSchema.safeParse(error.response?.data);
  return result.success && result.data.status === error.response?.status
    ? result.data
    : undefined;
}
