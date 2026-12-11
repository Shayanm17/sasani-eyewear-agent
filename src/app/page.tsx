import { getAvailableFrames } from "@/lib/frame-assets";
import { isImageGenerationAllowed } from "@/lib/ai/provider";
import TryOn from "./try-on";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  return (
    <TryOn
      frames={await getAvailableFrames()}
      mode={process.env.DEFAULT_MODE === "sheet" ? "sheet" : "split"}
      requiresPasscode={Boolean(process.env.DEMO_PASSCODE?.trim())}
      imageEnabled={isImageGenerationAllowed() && Boolean(process.env.IMAGE_MODEL?.trim() && process.env.AVALAI_API_KEY?.trim())}
      reasoningEnabled={Boolean(process.env.REASONING_MODEL?.trim() && process.env.AVALAI_API_KEY?.trim())}
    />
  );
}
