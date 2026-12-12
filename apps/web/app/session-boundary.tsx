"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import {
  getCsrf,
  getSession,
  type ReadySession,
  type Session,
} from "../lib/session";

const channelName = "tandaan-session";
const authChanged = "session-changed";
const signOutConfirmed = "sign-out-confirmed";

type SessionRead = (signal: AbortSignal) => Promise<{
  session: Session;
  token?: string;
}>;

type AccountScope = { revision: number; signal: AbortSignal };

type CheckedSession = { session: Session; account?: AccountScope };

type WriteSession =
  | { state: "signedOut" }
  | { state: "signedIn"; accountSignal: AbortSignal };

type TimeZoneUpdate =
  | { saved: ReadySession }
  | { onSessionRead: (session: Session) => void };

type BrowserSession = {
  session: Session | undefined;
  account: AccountScope | undefined;
  status: "checking" | "available" | "unavailable";
  timeZoneSaveConfirmed: boolean;
  refreshSession: () => Promise<Session | undefined>;
  refreshCsrf: () => Promise<string | undefined>;
  getCsrfToken: (expectedSession?: WriteSession) => Promise<string>;
  authenticationChanged: (result?: typeof signOutConfirmed) => void;
  reconcileTimeZoneUpdate: (
    signal: AbortSignal,
    update: TimeZoneUpdate,
  ) => Promise<void>;
  recoverCsrf: (
    expectedSession: WriteSession,
    retryMessage: string,
  ) => Promise<string | undefined>;
  recoverTrackingWriteSession: (
    expectedSession: WriteSession,
    problemType: string | undefined,
    csrfRetryMessage: string,
  ) => Promise<
    { kind: "csrf"; message?: string } | { kind: "access" } | undefined
  >;
  recoverAuthentication: (
    expectedSession: WriteSession,
    problemType: string | undefined,
  ) => Promise<string | undefined>;
};

const SessionContext = createContext<BrowserSession | null>(null);

export function SessionBoundary({ children }: { children: ReactNode }) {
  const [checked, setChecked] = useState<CheckedSession>();
  const [status, setStatus] = useState<BrowserSession["status"]>("checking");
  const [timeZoneSaveConfirmed, setTimeZoneSaveConfirmed] = useState(false);
  const revision = useRef(0);
  const activeAccount = useRef<{
    email: string;
    controller: AbortController;
    scope: AccountScope;
  }>(undefined);
  const csrf = useRef<string>(undefined);
  const pending = useRef<AbortController>(undefined);
  const channel = useRef<BroadcastChannel>(undefined);
  const uncertainTimeZoneSave = useRef<{
    signal: AbortSignal;
    onSessionRead: (session: Session) => void;
  }>(undefined);

  const applySession = useCallback((session: Session) => {
    const email = session.state === "signedOut" ? undefined : session.email;
    if (email !== activeAccount.current?.email) {
      activeAccount.current?.controller.abort();
      activeAccount.current = undefined;
      csrf.current = undefined;
      if (email !== undefined) {
        const controller = new AbortController();
        activeAccount.current = {
          email,
          controller,
          scope: { revision: ++revision.current, signal: controller.signal },
        };
      }
    }
    setChecked({ session, account: activeAccount.current?.scope });
    setTimeZoneSaveConfirmed(false);
  }, []);

  const read = useCallback(
    async (fetchSession: SessionRead) => {
      pending.current?.abort();
      const request = new AbortController();
      pending.current = request;
      setStatus("checking");

      try {
        const result = await fetchSession(request.signal);
        if (request.signal.aborted) return;

        applySession(result.session);
        if (result.token !== undefined) csrf.current = result.token;
        setStatus("available");
        const uncertainSave = uncertainTimeZoneSave.current;
        uncertainTimeZoneSave.current = undefined;
        if (uncertainSave && !uncertainSave.signal.aborted) {
          uncertainSave.onSessionRead(result.session);
          if (result.session.state === "ready") {
            channel.current?.postMessage(authChanged);
          }
        }
        return result;
      } catch (error) {
        if (request.signal.aborted) return;
        csrf.current = undefined;
        setStatus("unavailable");
        throw error;
      } finally {
        if (pending.current === request) pending.current = undefined;
      }
    },
    [applySession],
  );

  const checkSession = useCallback(
    () => read(async (signal) => ({ session: await getSession(signal) })),
    [read],
  );

  const refreshSession = useCallback(async () => {
    const result = await checkSession().catch(() => undefined);
    return result?.session;
  }, [checkSession]);

  const refreshCsrf = useCallback(async () => {
    csrf.current = undefined;
    const result = await read(getCsrf);
    return result?.token;
  }, [read]);

  function isCurrentSession(expectedSession: WriteSession) {
    const current = activeAccount.current?.scope.signal;
    return expectedSession.state === "signedOut"
      ? current === undefined
      : current === expectedSession.accountSignal;
  }

  async function getCsrfToken(expectedSession?: WriteSession) {
    const token =
      !pending.current && csrf.current ? csrf.current : await refreshCsrf();
    if (!token || (expectedSession && !isCurrentSession(expectedSession))) {
      throw new Error("The session check was interrupted.");
    }
    return token;
  }

  function authenticationChanged(result?: typeof signOutConfirmed) {
    csrf.current = undefined;
    if (result === signOutConfirmed) applySession({ state: "signedOut" });
    channel.current?.postMessage(result ?? authChanged);
    void refreshSession();
  }

  async function reconcileTimeZoneUpdate(
    signal: AbortSignal,
    update: TimeZoneUpdate,
  ) {
    if (
      activeAccount.current?.scope.signal !== signal ||
      ("saved" in update && activeAccount.current.email !== update.saved.email)
    ) {
      return;
    }

    if ("saved" in update) {
      setTimeZoneSaveConfirmed(true);
      channel.current?.postMessage(authChanged);
    } else {
      uncertainTimeZoneSave.current = {
        signal,
        onSessionRead: update.onSessionRead,
      };
    }
    // Another tab can change the zone before this tab receives its save response.
    await refreshSession();
  }

  async function recoverCsrf(
    expectedSession: WriteSession,
    retryMessage: string,
  ) {
    if (!isCurrentSession(expectedSession)) return;
    const refreshed = await refreshCsrf().catch(() => undefined);
    if (!isCurrentSession(expectedSession)) return;
    return refreshed ? retryMessage : "Couldn’t check your session. Try again.";
  }

  async function recoverTrackingWriteSession(
    expectedSession: WriteSession,
    problemType: string | undefined,
    csrfRetryMessage: string,
  ) {
    switch (problemType) {
      case "/api/problems/csrf-rejected":
        return {
          kind: "csrf",
          message: await recoverCsrf(expectedSession, csrfRetryMessage),
        } as const;
      case "/api/problems/authentication-required":
      case "/api/problems/setup-required":
        if (isCurrentSession(expectedSession)) await refreshSession();
        return { kind: "access" } as const;
    }
  }

  async function recoverAuthentication(
    expectedSession: WriteSession,
    problemType: string | undefined,
  ) {
    if (!isCurrentSession(expectedSession)) return;

    const signingOut = expectedSession.state === "signedIn";
    if (problemType === "/api/problems/csrf-rejected") {
      return recoverCsrf(
        expectedSession,
        signingOut
          ? "Your session was refreshed. Try signing out again."
          : "Your session was refreshed. Try signing in again.",
      );
    }

    if (signingOut) {
      csrf.current = undefined;
      const result = await checkSession().catch(() => undefined);
      channel.current?.postMessage(
        result?.session.state === "signedOut" ? signOutConfirmed : authChanged,
      );
      if (isCurrentSession(expectedSession)) {
        return "Couldn’t confirm sign-out. Try signing out again.";
      }
      return;
    }

    authenticationChanged();
    return "Couldn’t confirm sign-in. Try signing in again.";
  }

  useEffect(() => {
    function recheckBeforeShowingPrivateContent() {
      flushSync(() => setStatus("checking"));
      void refreshSession();
    }

    function hideBeforeCaching(event: PageTransitionEvent) {
      if (!event.persisted) return;
      pending.current?.abort();
      csrf.current = undefined;
      // Commit the gate before the browser freezes the page.
      flushSync(() => setStatus("checking"));
    }

    function restorePage(event: PageTransitionEvent) {
      if (event.persisted) recheckBeforeShowingPrivateContent();
    }

    const sessionChannel = new BroadcastChannel(channelName);
    channel.current = sessionChannel;
    sessionChannel.onmessage = ({ data }) => {
      if (data !== authChanged && data !== signOutConfirmed) return;
      csrf.current = undefined;
      flushSync(() => {
        if (data === signOutConfirmed) applySession({ state: "signedOut" });
        setStatus("checking");
      });
      void refreshSession();
    };

    void refreshSession();
    window.addEventListener("focus", recheckBeforeShowingPrivateContent);
    window.addEventListener("popstate", recheckBeforeShowingPrivateContent);
    window.addEventListener("pagehide", hideBeforeCaching);
    window.addEventListener("pageshow", restorePage);

    return () => {
      pending.current?.abort();
      activeAccount.current?.controller.abort();
      activeAccount.current = undefined;
      sessionChannel.close();
      channel.current = undefined;
      window.removeEventListener("focus", recheckBeforeShowingPrivateContent);
      window.removeEventListener(
        "popstate",
        recheckBeforeShowingPrivateContent,
      );
      window.removeEventListener("pagehide", hideBeforeCaching);
      window.removeEventListener("pageshow", restorePage);
    };
  }, [applySession, refreshSession]);

  return (
    <SessionContext.Provider
      value={{
        session: checked?.session,
        account: checked?.account,
        status,
        timeZoneSaveConfirmed,
        refreshSession,
        refreshCsrf,
        getCsrfToken,
        authenticationChanged,
        reconcileTimeZoneUpdate,
        recoverCsrf,
        recoverTrackingWriteSession,
        recoverAuthentication,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useBrowserSession() {
  const browserSession = useContext(SessionContext);
  if (!browserSession)
    throw new Error("A session boundary must wrap browser Account forms.");
  return browserSession;
}
