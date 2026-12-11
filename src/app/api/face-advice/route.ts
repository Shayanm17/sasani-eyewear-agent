import { recommendFrameCategories } from "@/lib/ai/provider";
import { parseRatios } from "@/lib/face-profile";
import { checkDemoAccess } from "@/lib/demo-access";

export async function POST(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  const admission = checkDemoAccess(request, undefined, false);
  if (admission) return Response.json({ error: admission.message }, { status: admission.status, headers });
  if (!request.headers.get("content-type")?.startsWith("application/json") ||
    Number(request.headers.get("content-length")) > 2048) {
    return Response.json({ error: "درخواست تحلیل معتبر نیست." }, { status: 400, headers });
  }
  let bytes = 0;
  const stream = request.body?.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      bytes += chunk.byteLength;
      if (bytes > 2048) controller.error(new Error("Request too large"));
      else controller.enqueue(chunk);
    },
  }));
  const body = await new Response(stream).json().catch(() => null);
  const access = checkDemoAccess(request, body?.passcode);
  if (access) return Response.json({ error: access.message }, { status: access.status, headers });
  const ratios = parseRatios(body?.ratios);
  if (!ratios || body?.consent !== true) {
    return Response.json({ error: "برای تحلیل صورت، عکس و اجازهٔ پردازش را بررسی کن." }, { status: 400, headers });
  }
  return Response.json(await recommendFrameCategories(ratios, request.signal), { headers });
}
