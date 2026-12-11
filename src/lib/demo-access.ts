import { timingSafeEqual } from "node:crypto";

export function checkDemoAccess(request: Request, suppliedPasscode: unknown, checkPasscode = true) {
  const host = request.headers.get("host");
  const origin = request.headers.get("origin");
  if (!host || (origin !== `https://${host}` && origin !== `http://${host}`)) {
    return { message: "درخواست را از صفحهٔ پرو مجازی بفرستید.", status: 403 };
  }
  const passcode = process.env.DEMO_PASSCODE?.trim();
  const isLocal = /^(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(host);
  if (!passcode && !isLocal) return { message: "رمز دمو هنوز تنظیم نشده است.", status: 403 };
  if (passcode && checkPasscode) {
    const actual = Buffer.from(typeof suppliedPasscode === "string" ? suppliedPasscode : "");
    const expected = Buffer.from(passcode);
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      return { message: "رمز دمو را بررسی کنید.", status: 401 };
    }
  }
}
