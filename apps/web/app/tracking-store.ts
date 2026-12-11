import { createStore } from "zustand/vanilla";
import type { AddTimeEntry } from "../lib/time-entry";

type TimerAction =
  | { kind: "Start"; actionId: string }
  | { kind: "Stop"; timerId: string };

type TrackingState = {
  historyDate?: { date: string; timeZone: string };
  historyRevision: number;
  historyReset?: { at: number };
  addSubmission?: {
    action: AddTimeEntry;
    phase: "writing" | "uncertain";
  };
  timerSubmission?: {
    action: TimerAction;
    phase: "writing" | "uncertain";
  };
};

export function createTrackingStore() {
  return createStore<TrackingState>(() => ({ historyRevision: 0 }));
}

export type TrackingStore = ReturnType<typeof createTrackingStore>;
