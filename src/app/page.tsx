import { getAvailableFrames } from "@/lib/frame-assets";
import TryOn from "./try-on";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  return (
    <TryOn
      frames={await getAvailableFrames()}
      mode={process.env.DEFAULT_MODE === "sheet" ? "sheet" : "split"}
      requiresPasscode={Boolean(process.env.DEMO_PASSCODE?.trim())}
    />
  );
}
