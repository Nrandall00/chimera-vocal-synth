import { create } from "zustand";

export type CompanionState =
  | "idle"
  | "thinking"
  | "speaking"
  | "curious";

interface ExpressionState {
  state: CompanionState;
  setState: (state: CompanionState) => void;
}

export const useCompanionExpression = create<ExpressionState>((set) => ({
  state: "idle",
  setState: (state) => set({ state }),
}));
