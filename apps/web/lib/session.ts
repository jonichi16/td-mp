import axios from "axios";
import { z } from "zod";

const api = axios.create({ baseURL: "/api" });
const sessionSchema = z.object({ state: z.literal("signedOut") });

export function parseSession(data: unknown) {
  return sessionSchema.parse(data);
}

export async function getSession(signal: AbortSignal) {
  const response = await api.get<unknown>("/session", { signal });
  return parseSession(response.data);
}
