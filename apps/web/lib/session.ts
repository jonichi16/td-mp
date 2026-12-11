import axios from "axios";
import { z } from "zod";

const api = axios.create({ baseURL: "/api" });
const sessionTimeout = 15_000;
const setupRequiredSchema = z.object({
  state: z.literal("setupRequired"),
  email: z.string(),
  timeZone: z.null(),
});
const readySchema = z.object({
  state: z.literal("ready"),
  email: z.string(),
  timeZone: z.string(),
});
const signedInSchema = z.discriminatedUnion("state", [
  setupRequiredSchema,
  readySchema,
]);
const sessionSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("signedOut") }),
  signedInSchema,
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
export type ReadySession = z.infer<typeof readySchema>;

export async function getSession(signal?: AbortSignal) {
  const response = await api.get<unknown>("/session", {
    signal,
    timeout: sessionTimeout,
  });
  return sessionSchema.parse(response.data);
}

export async function getCsrf(signal?: AbortSignal) {
  const response = await api.get<unknown>("/csrf", {
    signal,
    timeout: sessionTimeout,
  });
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

export async function requestPasswordResetEmail(email: string, csrf: string) {
  const response = await api.post<unknown>(
    "/auth/password-reset/request",
    { email },
    { headers: { "X-CSRF-TOKEN": csrf }, timeout: sessionTimeout },
  );
  if (response.status !== 202)
    throw new Error("The password reset request was not acknowledged.");
}

export async function completePasswordReset(
  token: string,
  password: string,
  csrf: string,
) {
  const response = await api.post<unknown>(
    "/auth/password-reset/complete",
    { token, password },
    { headers: { "X-CSRF-TOKEN": csrf }, timeout: sessionTimeout },
  );
  if (response.status !== 204)
    throw new Error("The password reset was not acknowledged.");
}

export async function signIn(email: string, password: string, csrf: string) {
  const response = await api.post<unknown>(
    "/auth/sign-in",
    { email, password },
    { headers: { "X-CSRF-TOKEN": csrf }, timeout: sessionTimeout },
  );
  return signedInSchema.parse(response.data);
}

export async function signOut(csrf: string, signal: AbortSignal) {
  const response = await api.post<unknown>("/auth/sign-out", undefined, {
    headers: { "X-CSRF-TOKEN": csrf },
    signal,
    timeout: sessionTimeout,
  });
  if (response.status !== 204)
    throw new Error("The sign-out request was not acknowledged.");
}

export async function updateTimeZone(
  timeZone: string,
  csrf: string,
  signal: AbortSignal,
) {
  const response = await api.put<unknown>(
    "/account/time-zone",
    { timeZone },
    { headers: { "X-CSRF-TOKEN": csrf }, signal, timeout: sessionTimeout },
  );
  return readySchema.parse(response.data);
}

export function readProblem(error: unknown) {
  if (!axios.isAxiosError(error)) return undefined;
  const result = problemSchema.safeParse(error.response?.data);
  return result.success && result.data.status === error.response?.status
    ? result.data
    : undefined;
}
