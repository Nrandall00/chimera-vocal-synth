import { useStore } from "../ui/store.ts";
import { useSpeech, speakText } from "../ui/speech.ts";

export async function companionSpeak(text: string): Promise<void> {
  const message = text.trim();

  if (!message) return;

  const store = useStore.getState();

  // Ensure CHIMERA is in speaking mode.
  if (store.mode !== "speak") {
    store.setMode("speak");
  }

  // Initialize the existing physical audio engine.
  await useStore.getState().start();

  const state = useStore.getState();

  if (!state.started) {
    throw new Error(state.startError ?? "CHIMERA audio failed to start");
  }

  // Read CHIMERA's current voice configuration.
  const speech = useSpeech.getState();

  // Generate physical speech and synchronized anatomy.
  await speakText(message, {
    ipa: false,
    lang: "en",
    body: state.body,
    rate: speech.rate,
    f0: state.source.f0,
  });
}