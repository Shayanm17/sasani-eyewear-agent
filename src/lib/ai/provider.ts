import { Buffer } from "node:buffer";
import { setTimeout as delay } from "node:timers/promises";
import { getTryOnPrompt, type TryOnView } from "../prompts.ts";
import { categoryLabels, faceLabels, inferFaceAdvice, type FaceAdvice, type FaceRatios, type FaceShape } from "../face-profile.ts";

export interface TryOnImage {
  buffer: Buffer;
  mimeType: string;
}

export interface TryOnInput {
  personImage: TryOnImage;
  frameImage: TryOnImage;
  frameSideImage?: TryOnImage;
  view: TryOnView;
  signal?: AbortSignal;
  faceShape?: FaceShape;
}

export interface TryOnProvider {
  generateTryOn(input: TryOnInput): Promise<TryOnImage>;
}

const temporaryStatuses = new Set([408, 500, 502, 503, 504, 529]);
const timeoutMs = 60_000;
const avalaiBase = "https://api.avalai.ir/v1";

export class TryOnError extends Error {
  readonly status: 429 | 502 | 503 | 504;

  constructor(message: string, status: 429 | 502 | 503 | 504) {
    super(message);
    this.status = status;
  }
}

class AvalaiError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`AvalAI HTTP ${status}`);
    this.status = status;
  }
}

function getApiKey() {
  const apiKey = process.env.AVALAI_API_KEY?.trim();
  if (!apiKey) {
    throw new TryOnError("کلید API را در AVALAI_API_KEY تنظیم کنید. (Missing API key)", 503);
  }
  return apiKey;
}

export function isImageGenerationAllowed(): boolean {
  const setting = process.env.IMAGE_GENERATION_ENABLED?.trim();
  return setting ? setting === "true" : process.env.NODE_ENV !== "production";
}

function getImageConfiguration() {
  if (!isImageGenerationAllowed()) {
    throw new TryOnError("تولید تصویر در این نسخه غیرفعال است.", 503);
  }
  const apiKey = getApiKey();
  const model = process.env.IMAGE_MODEL?.trim();
  if (!model) {
    throw new TryOnError("شناسه مدل را در IMAGE_MODEL تنظیم کنید. (Missing IMAGE_MODEL)", 503);
  }
  return { apiKey, model };
}

async function postAvalai<T>(
  path: "/responses" | "/images/edits" | "/chat/completions",
  apiKey: string,
  body: FormData | string,
  signal: AbortSignal,
): Promise<T> {
  const headers = new Headers({ Authorization: `Bearer ${apiKey}` });
  if (typeof body === "string") headers.set("Content-Type", "application/json");
  const response = await fetch(`${avalaiBase}${path}`, { method: "POST", headers, body, signal, redirect: "error" });
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new AvalaiError(response.status);
  }
  return response.json() as Promise<T>;
}

type ReasoningResponse = {
  output_text?: string;
  output?: Array<{ type: string; content?: Array<{ type: string; text?: string }> }>;
};

export async function recommendFrameCategories(ratios: FaceRatios, signal: AbortSignal) {
  const fallback = inferFaceAdvice(ratios);
  const model = process.env.REASONING_MODEL?.trim();
  if (!model) return { ...fallback, assisted: false };
  try {
    const response = await postAvalai<ReasoningResponse>("/responses", getApiKey(), JSON.stringify({
      model,
      input: [
        "Classify the approximate face shape from ratios relative to cheekbone width, and suggest two complementary eyewear frame categories. The supplied baseline is a rough heuristic.",
        "Return JSON with shape and categories only. These are style recommendations, with no claims about physical fit or millimeters.",
        "Allowed shapes: round, oval, square, heart, rectangle. Allowed categories: round, oval, square, rectangle, polygon.",
        JSON.stringify({ ratios, baseline: fallback }),
      ].join("\n"),
      reasoning: { effort: "low" },
      max_output_tokens: 512,
      store: false,
      text: {
        format: {
          type: "json_schema",
          name: "face_advice",
          strict: true,
          schema: {
            type: "object",
            properties: {
              shape: { type: "string", enum: Object.keys(faceLabels) },
              categories: { type: "array", items: { type: "string", enum: Object.keys(categoryLabels) } },
            },
            required: ["shape", "categories"],
            additionalProperties: false,
          },
        },
      },
    }), AbortSignal.any([signal, AbortSignal.timeout(12_000)]));
    const text = response.output_text ?? response.output
      ?.filter(({ type }) => type === "message")
      .flatMap(({ content }) => content ?? [])
      .filter(({ type }) => type === "output_text")
      .map(({ text }) => text ?? "")
      .join("");
    const advice = JSON.parse(text ?? "") as FaceAdvice;
    if (!Object.hasOwn(faceLabels, advice.shape) || !Array.isArray(advice.categories)) throw new Error("Invalid advice");
    const categories = [...new Set(advice.categories)].filter((value) => Object.hasOwn(categoryLabels, value));
    if (categories.length !== 2) throw new Error("Invalid categories");
    return { shape: advice.shape, categories, assisted: true };
  } catch {
    return { ...fallback, assisted: false };
  }
}

export function validateTryOnConfiguration(): void {
  getImageConfiguration();
}

function isTemporary(error: unknown): boolean {
  if (error instanceof AvalaiError) return temporaryStatuses.has(error.status);
  // Node's fetch reports transport failures as a TypeError with an underlying cause.
  return error instanceof TypeError && error.cause instanceof Error;
}

function appendImage(form: FormData, name: string, image: TryOnImage) {
  const extension = image.mimeType === "image/jpeg" ? "jpg" : image.mimeType === "image/webp" ? "webp" : "png";
  form.append("image[]", new Blob([new Uint8Array(image.buffer)], { type: image.mimeType }), `${name}.${extension}`);
}

function imagePart(image: TryOnImage) {
  return {
    type: "image_url",
    image_url: { url: `data:${image.mimeType};base64,${image.buffer.toString("base64")}` },
  };
}

type ChatImageResponse = {
  choices?: Array<{ message?: { images?: Array<{ image_url?: { url?: string } }> } }>;
};

export const generateTryOn: TryOnProvider["generateTryOn"] = async ({
  personImage,
  frameImage,
  view,
  signal: clientSignal,
  faceShape,
}) => {
  const { apiKey, model } = getImageConfiguration();
  const prompt = getTryOnPrompt(view, faceShape);
  const deadline = AbortSignal.timeout(timeoutMs);
  const signal = clientSignal ? AbortSignal.any([clientSignal, deadline]) : deadline;
  signal.throwIfAborted();
  const chatMode = process.env.IMAGE_API_MODE?.trim() === "chat_completions";
  async function request(): Promise<TryOnImage | undefined> {
    if (chatMode) {
      const body = JSON.stringify({
        model,
        modalities: ["image", "text"],
        messages: [{ role: "user", content: [
          { type: "text", text: prompt },
          imagePart(personImage),
          imagePart(frameImage),
        ] }],
      });
      const response = await postAvalai<ChatImageResponse>("/chat/completions", apiKey, body, signal);
      for (const { image_url } of response.choices?.[0]?.message?.images ?? []) {
        const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/i.exec(image_url?.url ?? "");
        if (match) return { buffer: Buffer.from(match[2], "base64"), mimeType: match[1].toLowerCase() };
      }
      return;
    }

    const form = new FormData();
    form.set("model", model);
    appendImage(form, "person-reference", personImage);
    appendImage(form, "frame-reference", frameImage);
    form.set("prompt", prompt);
    form.set("size", view === "sheet" ? "1536x1024" : "1024x1536");
    form.set("quality", "medium");
    form.set("output_format", "png");
    form.set("n", "1");
    const response = await postAvalai<{ data?: Array<{ b64_json?: string }> }>("/images/edits", apiKey, form, signal);
    const image = response.data?.[0]?.b64_json;
    if (image) return { buffer: Buffer.from(image, "base64"), mimeType: "image/png" };
  }

  const response = await request().catch(async (error: unknown) => {
    if (signal.aborted || !isTemporary(error)) throw error;
    await delay(750, undefined, { signal });
    return request();
  }).catch((error: unknown) => {
    if (deadline.aborted) {
      throw new TryOnError("ساخت این نما بیشتر از ۶۰ ثانیه طول کشید. دوباره تلاش کنید.", 504);
    }
    if (clientSignal?.aborted) {
      throw new TryOnError("درخواست ساخت این نما لغو شد.", 502);
    }
    if (error instanceof AvalaiError && error.status === 402) {
      throw new TryOnError("اعتبار ساخت تصویر در AvalAI را بررسی کنید.", 429);
    }
    if (error instanceof AvalaiError && error.status === 429) {
      throw new TryOnError("AvalAI محدودیت درخواست دارد. کمی صبر کن و دوباره تلاش کن. اگر ادامه داشت، اعتبار و سقف مصرف حساب را بررسی کن.", 429);
    }
    if (error instanceof AvalaiError && [401, 403].includes(error.status)) {
      throw new TryOnError("دسترسی به سرویس ساخت تصویر برقرار نشد.", 503);
    }
    if (error instanceof AvalaiError && error.status === 404) {
      throw new TryOnError("سرویس ساخت تصویر فعلاً در دسترس نیست.", 503);
    }
    if (error instanceof TypeError && error.cause instanceof Error) {
      throw new TryOnError("ارتباط با سرویس ساخت تصویر برقرار نشد. دوباره تلاش کنید.", 502);
    }
    throw new TryOnError("ساخت این نما ناموفق بود. دوباره تلاش کنید.", 502);
  });

  if (response) return response;
  throw new TryOnError("سرویس تصویری برنگرداند. این نما را دوباره امتحان کنید.", 502);
};
