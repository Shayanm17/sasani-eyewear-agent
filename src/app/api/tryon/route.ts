import { generateTryOn, isImageGenerationAllowed, TryOnError } from "@/lib/ai/provider";
import { checkDemoAccess } from "@/lib/demo-access";
import { faceLabels, type FaceShape } from "@/lib/face-profile";
import { getAvailableFrames, readFrameImage } from "@/lib/frame-assets";
import type { TryOnView } from "@/lib/prompts";

export const runtime = "nodejs";
export const maxDuration = 65;

const views = new Set<TryOnView>(["sheet", "front", "three_quarter", "profile"]);
const outputTypes = new Set(["image/png", "image/jpeg", "image/webp"]);
const maxPhoto = 4 * 1024 * 1024;
const maxRequest = maxPhoto + 32 * 1024;
const headers = { "Cache-Control": "no-store" };

function failure(error: string, status: number) {
  return Response.json({ error }, { status, headers });
}

async function readUpload(request: Request, contentType: string) {
  let bytes = 0;
  const body = request.body?.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      bytes += chunk.byteLength;
      if (bytes > maxRequest) controller.error(new Error("Upload too large"));
      else controller.enqueue(chunk);
    },
  }));
  const form = await new Response(body, {
    headers: { "Content-Type": contentType },
  }).formData().catch(() => null);
  return { form, tooLarge: bytes > maxRequest };
}

export async function POST(request: Request) {
  if (!isImageGenerationAllowed()) return failure("تولید تصویر در این نسخه غیرفعال است.", 503);
  const admission = checkDemoAccess(request, undefined, false);
  if (admission) return failure(admission.message, admission.status);
  if (Number(request.headers.get("content-length")) > maxRequest) {
    return failure("عکس بزرگ است. عکس کوچک‌تری انتخاب کنید.", 413);
  }
  const contentType = request.headers.get("content-type");
  if (!contentType?.startsWith("multipart/form-data;")) {
    return failure("عکس را دوباره انتخاب کنید.", 400);
  }

  const { form, tooLarge } = await readUpload(request, contentType);
  if (tooLarge) return failure("عکس بزرگ است. عکس کوچک‌تری انتخاب کنید.", 413);
  if (!form) return failure("عکس را دوباره انتخاب کنید.", 400);
  const access = checkDemoAccess(request, form.get("passcode"));
  if (access) return failure(access.message, access.status);
  if (form.get("consent") !== "yes") return failure("برای ادامه، اجازهٔ پردازش عکس را بدهید.", 400);

  const photo = form.get("photo");
  if (!(photo instanceof File) || photo.size === 0 || photo.size > maxPhoto) {
    return failure("یک عکس JPG یا PNG تا ۴ مگابایت انتخاب کنید.", 400);
  }
  const view = form.get("view");
  if (typeof view !== "string" || !views.has(view as TryOnView)) {
    return failure("این نما در دسترس نیست.", 400);
  }
  const buffer = Buffer.from(await photo.arrayBuffer());
  const jpeg = photo.type === "image/jpeg" && buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
  const png = photo.type === "image/png" && buffer.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
  if (!jpeg && !png) return failure("یک عکس سالم JPG یا PNG انتخاب کنید.", 400);
  const shape = form.get("faceShape");
  const faceShape = typeof shape === "string" && Object.hasOwn(faceLabels, shape)
    ? shape as FaceShape
    : undefined;

  try {
    const frame = (await getAvailableFrames()).find(({ id }) => id === form.get("frameId"));
    if (!frame) return failure("این فریم در دسترس نیست.", 404);
    const [frameImage, frameSideImage] = await Promise.all([
      readFrameImage(frame.image),
      frame.sideImage ? readFrameImage(frame.sideImage) : undefined,
    ]);
    if (!frameImage) return failure("عکس این فریم در دسترس نیست.", 404);
    const start = performance.now();
    const image = await generateTryOn({
      personImage: { buffer, mimeType: photo.type },
      frameImage,
      frameSideImage,
      view: view as TryOnView,
      signal: request.signal,
      faceShape,
    });
    if (!outputTypes.has(image.mimeType)) return failure("فرمت تصویر خروجی پشتیبانی نمی‌شود.", 502);
    return Response.json({
      image: `data:${image.mimeType};base64,${image.buffer.toString("base64")}`,
      ms: Math.round(performance.now() - start),
    }, { headers });
  } catch (error) {
    if (error instanceof TryOnError) {
      return failure(error.status === 503 ? "سرویس ساخت تصویر فعلاً در دسترس نیست." : error.message, error.status);
    }
    return failure("ساخت تصویر ناموفق بود. دوباره تلاش کنید.", 502);
  }
}
