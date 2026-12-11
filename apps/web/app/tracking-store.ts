import { createStore } from "zustand/vanilla";

type TimerAction =
  | { kind: "Start"; actionId: string }
  | { kind: "Stop"; timerId: string };

type TrackingState = {
  timerSubmission?: {
    action: TimerAction;
    phase: "writing" | "uncertain";
  };
};

export function createTrackingStore() {
  return createStore<TrackingState>(() => ({}));
}

export type TrackingStore = ReturnType<typeof createTrackingStore>;
