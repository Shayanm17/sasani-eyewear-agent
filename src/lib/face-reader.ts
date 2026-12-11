import type { FaceLandmarker } from "@mediapipe/tasks-vision";
import { parseRatios, type FaceRatios } from "./face-profile";

let detector: Promise<FaceLandmarker> | undefined;

function getDetector() {
  detector ??= import("@mediapipe/tasks-vision").then(async ({ FaceLandmarker, FilesetResolver }) => {
    const files = await FilesetResolver.forVisionTasks("/vision");
    return FaceLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: "/vision/face-landmarker.task", delegate: "CPU" },
      runningMode: "IMAGE",
      numFaces: 2,
    });
  }).catch((error: unknown) => {
    detector = undefined;
    throw error;
  });
  return detector;
}

export async function readFaceRatios(preview: string): Promise<FaceRatios> {
  const landmarkModel = await getDetector().catch(() => {
    throw new Error("تحلیل صورت در این مرورگر آماده نشد. دوباره تلاش کن.");
  });
  const image = new Image();
  image.src = preview;
  await image.decode().catch(() => {
    throw new Error("عکس باز نشد. یک عکس دیگر انتخاب کن.");
  });
  let faces;
  try {
    faces = landmarkModel.detect(image).faceLandmarks;
  } catch {
    throw new Error("تحلیل عکس در این مرورگر انجام نشد. صفحه را دوباره باز کن و تلاش کن.");
  }
  if (faces.length !== 1) throw new Error("یک عکس روشن با فقط یک چهرهٔ روبه‌رو انتخاب کن.");
  const points = faces[0];
  const distance = (a: number, b: number) => Math.hypot(
    (points[a].x - points[b].x) * image.naturalWidth,
    (points[a].y - points[b].y) * image.naturalHeight,
  );
  const center = (points[33].x + points[263].x) / 2;
  const cheek = distance(234, 454);
  const tilt = Math.abs(points[33].y - points[263].y) * image.naturalHeight / distance(33, 263);
  if (cheek < 80 || Math.abs(points[1].x - center) * image.naturalWidth / cheek > 0.17 || tilt > 0.22) {
    throw new Error("برای تحلیل، یک عکس نزدیک‌تر و مستقیم از روبه‌رو انتخاب کن.");
  }
  const relative = (size: number) => Math.round(size / cheek * 1000) / 1000;
  const ratios = parseRatios({
    length: relative(distance(10, 152)),
    forehead: relative(distance(54, 284)),
    jaw: relative(distance(172, 397)),
  });
  if (!ratios) throw new Error("فرم صورت از این عکس قابل تشخیص نیست. یک عکس دیگر امتحان کن.");
  return ratios;
}
