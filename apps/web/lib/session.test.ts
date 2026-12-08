import axios, { AxiosError, type AxiosResponse } from "axios";
import { afterEach, describe, expect, it, vi } from "vitest";

const transport = vi.hoisted(() => vi.fn());
vi.mock("axios", { spy: true });

async function loadClient() {
  vi.resetModules();
  const create = axios.create;
  vi.mocked(axios.create).mockImplementationOnce((config) =>
    create({ ...config, adapter: transport }),
  );
  return import("./session");
}

afterEach(() => {
  transport.mockReset();
});

describe("the session contract", () => {
  it("keeps the signed-out view distinct from an unknown response", async () => {
    const { getSession } = await loadClient();
    transport
      .mockResolvedValueOnce({ data: { state: "signedOut" } })
      .mockResolvedValueOnce({ data: { state: "unknown" } });
    await expect(getSession()).resolves.toEqual({ state: "signedOut" });
    await expect(getSession()).rejects.toThrow();
  });

  it("parses the session bound to a CSRF token and sends the token on a write", async () => {
    const { getCsrf, requestVerificationEmail } = await loadClient();
    transport
      .mockResolvedValueOnce({
        data: { token: "csrf-value", session: { state: "signedOut" } },
      })
      .mockResolvedValueOnce({ status: 202 })
      .mockResolvedValueOnce({
        data: {
          token: "csrf-value",
          session: { state: "setupRequired", timeZone: "UTC" },
        },
      });

    const credentials = await getCsrf();
    expect(credentials).toEqual({
      token: "csrf-value",
      session: { state: "signedOut" },
    });
    await requestVerificationEmail("person@example.com", credentials.token);
    expect(transport.mock.calls[1][0]).toMatchObject({
      baseURL: "/api",
      url: "/auth/verification/request",
      method: "post",
      headers: { "X-CSRF-TOKEN": "csrf-value" },
      data: '{"email":"person@example.com"}',
    });
    await expect(getCsrf()).rejects.toThrow();
  });

  it("parses Problem Details from a failed write and rejects malformed errors", async () => {
    const { completeVerification, readProblem } = await loadClient();
    const problem = {
      type: "/api/problems/validation-failed",
      title: "Validation failed",
      status: 422,
      errors: [
        {
          pointer: "/password",
          code: "password-blocked",
          detail: "Choose another password.",
        },
      ],
    };
    function rejectResponse(data: unknown) {
      transport.mockImplementationOnce((config) => {
        const response: AxiosResponse = {
          data,
          status: 422,
          statusText: "Unprocessable Content",
          headers: {},
          config,
        };
        return Promise.reject(
          new AxiosError(
            "Unprocessable Content",
            "ERR_BAD_REQUEST",
            config,
            undefined,
            response,
          ),
        );
      });
    }

    rejectResponse(problem);
    await expect(
      completeVerification("token", "password", "csrf-value").catch(
        readProblem,
      ),
    ).resolves.toEqual(problem);
    rejectResponse({ ...problem, status: 500 });
    await expect(
      completeVerification("token", "password", "csrf-value").catch(
        readProblem,
      ),
    ).resolves.toBeUndefined();
    rejectResponse({ ...problem, errors: [{ pointer: "/password" }] });
    await expect(
      completeVerification("token", "password", "csrf-value").catch(
        readProblem,
      ),
    ).resolves.toBeUndefined();
  });
});
