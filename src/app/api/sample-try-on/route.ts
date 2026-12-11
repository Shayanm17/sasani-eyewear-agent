import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { generateTryOn, validateTryOnConfiguration } from "@/lib/ai/provider";
import type { TryOnView } from "@/lib/prompts";

export const runtime = "nodejs";

const outputTypes = new Set(["image/png", "image/jpeg", "image/webp"]);
const headers = { "Cache-Control": "no-store" };
let generating = false;

export async function POST(request: Request) {
  const host = request.headers.get("host");
  if (!host || !/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(host)
    || request.headers.get("origin") !== `http://${host}`) {
    return Response.json({ error: "این تست فقط از صفحهٔ محلی اجرا می‌شود." }, { status: 403, headers });
  }
  if (generating) {
    return Response.json({ error: "تست قبلی هنوز در حال اجراست." }, { status: 409, headers });
  }

  generating = true;
  try {
    validateTryOnConfiguration();
    const [portrait, frame] = await Promise.all([
      readFile(join(process.cwd(), "test-photos", "lummi-portrait.jpg")),
      readFile(join(process.cwd(), "out", "avalai-smoke", "public", "frames", "f1.png")),
    ]);

    async function run(view: TryOnView) {
      try {
        const { buffer, mimeType } = await generateTryOn({
          personImage: { buffer: portrait, mimeType: "image/jpeg" },
          frameImage: { buffer: frame, mimeType: "image/png" },
          view,
        });
        if (!outputTypes.has(mimeType)) throw new Error("فرمت تصویر خروجی پشتیبانی نمی‌شود.");
        return { view, image: `data:${mimeType};base64,${buffer.toString("base64")}` };
      } catch (error) {
        return { view, error: error instanceof Error ? error.message : "ساخت تصویر ناموفق بود." };
      }
    }

    const sheet = await run("sheet");
    const split = await Promise.all([run("front"), run("three_quarter"), run("profile")]);
    return Response.json({ results: [sheet, ...split] }, { headers });
  } catch {
    return Response.json({ error: "تنظیمات اتصال و وجود عکس و فریم نمونه را بررسی کنید." }, {
      status: 500,
      headers,
    });
  } finally {
    generating = false;
  }
}
