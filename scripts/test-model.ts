import { mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { basename, extname, join, relative, sep } from "node:path";
import { parseArgs } from "node:util";
import { generateTryOn, validateTryOnConfiguration, type TryOnImage } from "../src/lib/ai/provider.ts";
import { frames } from "../src/lib/frames.ts";
import type { TryOnView } from "../src/lib/prompts.ts";

const photosDir = "test-photos";
const framesDir = join("public", "frames");
const outDir = "out";
const reportPath = join(outDir, "report.html");
const splitViews = ["front", "three_quarter", "profile"] as const;
const viewLabels = {
  sheet: "ترکیبی (سه نما)",
  front: "روبه‌رو",
  three_quarter: "سه‌رخ",
  profile: "نیم‌رخ",
} satisfies Record<TryOnView, string>;
const inputMimeTypes = new Map([
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".png", "image/png"],
  [".webp", "image/webp"],
]);
const outputExtensions = new Map([
  ["image/jpeg", ".jpg"],
  ["image/png", ".png"],
  ["image/webp", ".webp"],
]);

type TestResult = { view: TryOnView; ms: number } & (
  { path: string } | { error: string }
);

function getLimit(): number {
  const { values } = parseArgs({ options: { limit: { type: "string" } } });
  if (values.limit === undefined) return Infinity;
  const limit = Number(values.limit);
  if (!/^\d+$/.test(values.limit) || !Number.isSafeInteger(limit) || limit < 1) {
    throw new Error("برای --limit یک عدد صحیح بزرگ‌تر از صفر وارد کنید.");
  }
  return limit;
}

async function listFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  return entries.filter((entry) => entry.isFile()).map((entry) => entry.name).sort();
}

function escapeHtml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function reportImage(path: string, label: string, details = ""): string {
  const url = relative(outDir, path).split(sep).map(encodeURIComponent).join("/");
  return `<figure><img src="${escapeHtml(url)}" alt="${escapeHtml(label)}" loading="lazy"><figcaption>${escapeHtml(label + details)}</figcaption></figure>`;
}

function reportResult(result: TestResult): string {
  const label = viewLabels[result.view];
  const time = ` · ${(result.ms / 1000).toLocaleString("fa-IR", { maximumFractionDigits: 2 })} ثانیه`;
  if ("path" in result) return reportImage(result.path, label, time);
  return `<figure><figcaption>${label}${time}</figcaption><p>${escapeHtml(result.error)}</p></figure>`;
}

function renderReport(rows: string[]): string {
  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>گزارش تست پرو مجازی عینک</title>
  <style>
    body { margin: 16px; font: 16px/1.9 Vazirmatn, Tahoma, sans-serif; color: #0F1B33; }
    section { margin-block: 24px; padding: 16px; border-radius: 20px; background: #F6F8FC; }
    h1 { font-size: 32px; } h2 { font-size: 22px; overflow-wrap: anywhere; }
    .comparison, .images { display: grid; gap: 12px; min-width: 0; }
    .images { grid-template-columns: repeat(auto-fit, minmax(min(100%, 112px), 1fr)); }
    figure { min-width: 0; margin: 0; text-align: center; }
    img { display: block; width: 100%; max-height: 320px; object-fit: contain; }
    @media (min-width: 800px) { .comparison { grid-template-columns: 2fr 5fr; } }
  </style>
</head>
<body>
  <h1>گزارش تست پرو مجازی عینک</h1>
  <p>برای هر نما، حفظ هویت چهره، شباهت شکل و رنگ فریم و طبیعی بودن قرارگیری عینک را از ۱ تا ۵ امتیاز بدهید.</p>
  ${rows.join("\n  ")}
</body>
</html>
`;
}

function uniqueStem(filename: string, used: Set<string>): string {
  const stem = basename(filename, extname(filename));
  let candidate = stem;
  for (let suffix = 2; used.has(candidate.toLowerCase()); suffix++) {
    candidate = `${stem}_${suffix}`;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

async function main() {
  let remaining = getLimit();
  const [photoFiles, frameFiles] = await Promise.all([listFiles(photosDir), listFiles(framesDir)]);
  const available = new Set(frameFiles);
  const photos = photoFiles.flatMap((name) => {
    const mimeType = inputMimeTypes.get(extname(name).toLowerCase());
    return mimeType ? [{ name, mimeType }] : [];
  });
  const testFrames = frames.flatMap((frame) => {
    if (!available.has(basename(frame.image))) return [];
    const sideName = frame.sideImage && basename(frame.sideImage);
    return [{
      ...frame,
      path: join(framesDir, basename(frame.image)),
      sidePath: sideName && available.has(sideName) ? join(framesDir, sideName) : undefined,
    }];
  });

  if (photos.length === 0) throw new Error("در test-photos هیچ عکس JPG، PNG یا WebP پیدا نشد.");
  if (testFrames.length === 0) throw new Error("برای مدل‌های کاتالوگ دست‌کم یک عکس در public/frames بگذارید.");
  validateTryOnConfiguration();

  await mkdir(outDir, { recursive: true });
  const runDir = await mkdtemp(join(outDir, "run-"));
  const rows: string[] = [];
  const usedStems = new Set<string>();
  let failures = 0;
  let count = 0;

  for (const { name: photo, mimeType } of photos) {
    const photoPath = join(photosDir, photo);
    const stem = uniqueStem(photo, usedStems);
    const personImage: TryOnImage = {
      buffer: await readFile(photoPath),
      mimeType,
    };

    for (const frame of testFrames) {
      const [frameBuffer, sideBuffer] = await Promise.all([
        readFile(frame.path),
        frame.sidePath ? readFile(frame.sidePath) : undefined,
      ]);
      const frameImage = { buffer: frameBuffer, mimeType: "image/png" };
      const frameSideImage = sideBuffer && { buffer: sideBuffer, mimeType: "image/png" };

      async function testView(view: TryOnView): Promise<TestResult> {
        remaining--;
        count++;
        const startedAt = performance.now();
        let ms: number;
        let image: TryOnImage;
        try {
          image = await generateTryOn({ personImage, frameImage, frameSideImage, view });
          ms = performance.now() - startedAt;
        } catch (error) {
          failures++;
          return {
            view,
            ms: performance.now() - startedAt,
            error: error instanceof Error ? error.message : "ساخت تصویر ناموفق بود.",
          };
        }

        const extension = outputExtensions.get(image.mimeType);
        if (!extension) {
          failures++;
          return { view, ms, error: "فرمت تصویر خروجی پشتیبانی نمی‌شود." };
        }
        const path = join(runDir, `${stem}_${frame.id}_${view}${extension}`);
        await writeFile(path, image.buffer);
        return { view, ms, path };
      }

      const sheet = await testView("sheet");
      const split = await Promise.all(splitViews.slice(0, remaining).map(testView));
      const inputs = [
        reportImage(photoPath, "عکس تست"),
        reportImage(frame.path, "فریم روبه‌رو"),
        ...(frame.sidePath ? [reportImage(frame.sidePath, "فریم از کنار")] : []),
      ];
      rows.push(`<section>
  <h2><bdi>${escapeHtml(photo)}</bdi> · ${frame.name}</h2>
  <div class="comparison">
    <div class="images">${inputs.join("")}</div>
    <div>
      ${reportResult(sheet)}
      <div class="images">${split.map(reportResult).join("")}</div>
    </div>
  </div>
</section>`);
      console.log(`پایان ترکیب ${rows.length}، ${count} فراخوانی، ${failures} ناموفق`);
      if (remaining === 0) break;
    }
    if (remaining === 0) break;
  }

  await writeFile(reportPath, renderReport(rows), "utf8");
  console.log("گزارش در out/report.html ذخیره شد.");
  if (failures > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "اجرای تست ناموفق بود.");
  process.exitCode = 1;
});
