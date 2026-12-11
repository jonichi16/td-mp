import { createStore } from "zustand/vanilla";

type TimerAction =
  | { kind: "Start"; actionId: string }
  | { kind: "Stop"; timerId: string };

type TrackingState = {
  historyDate?: { date: string; timeZone: string };
  historyRevision: number;
  historyResetAt?: number;
  timerSubmission?: {
    action: TimerAction;
    phase: "writing" | "uncertain";
  };
};

export function createTrackingStore() {
  return createStore<TrackingState>(() => ({ historyRevision: 0 }));
}

export type TrackingStore = ReturnType<typeof createTrackingStore>;
