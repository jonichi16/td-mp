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
import { getCsrf, getSession, type Session } from "../lib/session";

const channelName = "tandaan-session";
const authChanged = "session-changed";

type SessionRead = (signal: AbortSignal) => Promise<{
  session: Session;
  token?: string;
}>;

type AccountScope = { revision: number; signal: AbortSignal };

type CheckedSession = { session: Session; account?: AccountScope };

type BrowserSession = {
  session: Session | undefined;
  account: AccountScope | undefined;
  status: "checking" | "available" | "unavailable";
  refreshSession: () => Promise<void>;
  refreshCsrf: () => Promise<string | undefined>;
  writeToken: (expectedAccount?: AbortSignal | "signedOut") => Promise<string>;
  authenticationChanged: (result?: { signedOut: true }) => void;
};

const SessionContext = createContext<BrowserSession | null>(null);

export function SessionBoundary({ children }: { children: ReactNode }) {
  const [checked, setChecked] = useState<CheckedSession>();
  const [status, setStatus] = useState<BrowserSession["status"]>("checking");
  const revision = useRef(0);
  const activeAccount = useRef<{
    email: string;
    controller: AbortController;
    scope: AccountScope;
  }>(undefined);
  const csrf = useRef<string>(undefined);
  const pending = useRef<AbortController>(undefined);
  const channel = useRef<BroadcastChannel>(undefined);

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

  const refreshSession = useCallback(async () => {
    await read(async (signal) => ({
      session: await getSession(signal),
    })).catch(() => {});
  }, [read]);

  const refreshCsrf = useCallback(async () => {
    csrf.current = undefined;
    const result = await read(getCsrf);
    return result?.token;
  }, [read]);

  async function writeToken(expectedAccount?: AbortSignal | "signedOut") {
    const token =
      !pending.current && csrf.current ? csrf.current : await refreshCsrf();
    if (
      !token ||
      (expectedAccount !== undefined &&
        expectedAccount !==
          (activeAccount.current?.scope.signal ?? "signedOut"))
    ) {
      throw new Error("The session check was interrupted.");
    }
    return token;
  }

  function authenticationChanged(result?: { signedOut: true }) {
    csrf.current = undefined;
    if (result?.signedOut) applySession({ state: "signedOut" });
    channel.current?.postMessage(authChanged);
    void refreshSession();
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
      if (data !== authChanged) return;
      csrf.current = undefined;
      recheckBeforeShowingPrivateContent();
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
  }, [refreshSession]);

  return (
    <SessionContext.Provider
      value={{
        session: checked?.session,
        account: checked?.account,
        status,
        refreshSession,
        refreshCsrf,
        writeToken,
        authenticationChanged,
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
