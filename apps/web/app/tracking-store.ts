import { createStore } from "zustand/vanilla";
import type { AddTimeEntry, TimeEntry } from "../lib/time-entry";

type TimerAction =
  | { kind: "Start"; actionId: string }
  | { kind: "Stop"; timerId: string };

type HistoryDate = { date: string; timeZone: string };
type HistoryReset = { at: number };

export type DeleteSubmission = {
  entry: TimeEntry;
  historyDate: HistoryDate;
  historyReset?: HistoryReset;
  phase: "confirm" | "deleting" | "checking" | "check" | "retry" | "changed";
  message?: string;
};

type TrackingState = {
  historyDate?: HistoryDate;
  historyRevision: number;
  historyReset?: HistoryReset;
  deleteSubmission?: DeleteSubmission;
  deleteChecks: ReadonlyMap<string, DeleteSubmission>;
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
  return createStore<TrackingState>(() => ({
    historyRevision: 0,
    deleteChecks: new Map(),
  }));
}

export type TrackingStore = ReturnType<typeof createTrackingStore>;
