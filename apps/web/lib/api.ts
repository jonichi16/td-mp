import axios from "axios";
import { z } from "zod";

export const api = axios.create({ baseURL: "/api" });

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

export class ApiProblemError extends Error {
  constructor(readonly problem: z.infer<typeof problemSchema>) {
    super(problem.detail ?? problem.title);
  }
}

export function readProblem(error: unknown) {
  if (!axios.isAxiosError(error)) return undefined;
  const result = problemSchema.safeParse(error.response?.data);
  return result.success && result.data.status === error.response?.status
    ? result.data
    : undefined;
}
