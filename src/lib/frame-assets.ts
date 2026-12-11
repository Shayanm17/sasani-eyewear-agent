import { readdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { frames, sampleFrame } from "./frames";

const directory = join(process.cwd(), "public", "frames");

export async function getAvailableFrames() {
  const files = new Set(await readdir(directory));
  const available = frames.filter((frame) => files.has(basename(frame.image)));
  if (available.length === 0 && files.has(basename(sampleFrame.image))) return [sampleFrame];
  return available;
}

export async function readFrameImage(path: string) {
  try {
    return { buffer: await readFile(join(directory, basename(path))), mimeType: "image/png" };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}
