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

type BrowserSession = {
  session: Session | undefined;
  status: "checking" | "available" | "unavailable";
  refreshSession: () => Promise<void>;
  refreshCsrf: () => Promise<string | undefined>;
  writeToken: () => Promise<string>;
  authenticationChanged: () => void;
};

const SessionContext = createContext<BrowserSession | null>(null);

function accountEmail(session: Session | undefined) {
  return session?.state === "signedOut" ? undefined : session?.email;
}

export function SessionBoundary({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session>();
  const [status, setStatus] = useState<BrowserSession["status"]>("checking");
  const latest = useRef<Session>(undefined);
  const csrf = useRef<string>(undefined);
  const pending = useRef<AbortController>(undefined);
  const channel = useRef<BroadcastChannel>(undefined);

  const read = useCallback(async (fetchSession: SessionRead) => {
    pending.current?.abort();
    const request = new AbortController();
    pending.current = request;
    setStatus("checking");

    try {
      const result = await fetchSession(request.signal);
      if (request.signal.aborted) return;

      if (accountEmail(latest.current) !== accountEmail(result.session))
        csrf.current = undefined;
      if (result.token !== undefined) csrf.current = result.token;
      latest.current = result.session;
      setSession(result.session);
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
  }, []);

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

  async function writeToken() {
    const token =
      !pending.current && csrf.current ? csrf.current : await refreshCsrf();
    if (!token) throw new Error("The session check was interrupted.");
    return token;
  }

  function authenticationChanged() {
    csrf.current = undefined;
    channel.current?.postMessage(authChanged);
    void refreshSession();
  }

  useEffect(() => {
    function hideBeforeCaching(event: PageTransitionEvent) {
      if (!event.persisted) return;
      pending.current?.abort();
      // Commit the gate before the browser freezes the page.
      flushSync(() => setStatus("checking"));
    }

    function restorePage(event: PageTransitionEvent) {
      if (event.persisted) void refreshSession();
    }

    const sessionChannel = new BroadcastChannel(channelName);
    channel.current = sessionChannel;
    sessionChannel.onmessage = ({ data }) => {
      if (data !== authChanged) return;
      csrf.current = undefined;
      void refreshSession();
    };

    void refreshSession();
    window.addEventListener("focus", refreshSession);
    window.addEventListener("popstate", refreshSession);
    window.addEventListener("pagehide", hideBeforeCaching);
    window.addEventListener("pageshow", restorePage);

    return () => {
      pending.current?.abort();
      sessionChannel.close();
      channel.current = undefined;
      window.removeEventListener("focus", refreshSession);
      window.removeEventListener("popstate", refreshSession);
      window.removeEventListener("pagehide", hideBeforeCaching);
      window.removeEventListener("pageshow", restorePage);
    };
  }, [refreshSession]);

  return (
    <SessionContext.Provider
      value={{
        session,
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
