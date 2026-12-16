import { V, mix } from "../ui/colors.ts";
import { useCompanionExpression } from "./expression.ts";

export function ghostColors() {
  const state = useCompanionExpression.getState().state;

  const target =
    state === "thinking" ? "#a77bff" :
    state === "speaking" ? "#66f0ff" :
    state === "curious" ? "#42e6c8" :
    V.blue;

  return {
    blue: target,
    blueMid: mix(target, "#000000", 0.25),
    blueDim: mix(target, "#000000", 0.55),
  };
}