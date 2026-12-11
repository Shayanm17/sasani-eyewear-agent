"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import type { Frame } from "@/lib/frames";
import { categoryLabels, faceLabels, inferFaceAdvice, type FaceAdvice, type FrameCategory } from "@/lib/face-profile";
import { photoAccept, preparePhoto } from "@/lib/photo";
import type { TryOnView } from "@/lib/prompts";

const viewLabels: Record<TryOnView, string> = {
  sheet: "ترکیب سه نما",
  front: "روبه‌رو",
  three_quarter: "سه‌رخ",
  profile: "نیم‌رخ",
};
const primary = "action action-yellow";
const secondary = "action action-secondary";

type ViewResult = { pending: true } | { image: string } | { error: string };
type Photo = { blob: Blob; preview: string };
const requestTimeoutMs = 75_000;

export default function TryOn({
  frames,
  mode,
  requiresPasscode,
  imageEnabled,
  reasoningEnabled,
}: {
  frames: Frame[];
  mode: "sheet" | "split";
  requiresPasscode: boolean;
  imageEnabled: boolean;
  reasoningEnabled: boolean;
}) {
  const [selected, setSelected] = useState<Frame>();
  const [photo, setPhoto] = useState<Photo>();
  const [consent, setConsent] = useState(false);
  const [passcode, setPasscode] = useState("");
  const [preparing, setPreparing] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const [results, setResults] = useState<Partial<Record<TryOnView, ViewResult>>>({});
  const [category, setCategory] = useState<FrameCategory | "suggested">("round");
  const [advice, setAdvice] = useState<(FaceAdvice & { assisted: boolean })>();
  const [analysisError, setAnalysisError] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const uploadTitle = useRef<HTMLHeadingElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const resultTitle = useRef<HTMLHeadingElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const photoRequest = useRef(0);
  const analysisRequest = useRef<AbortController | null>(null);
  const activeViews = useRef(new Set<TryOnView>());
  const views: TryOnView[] = mode === "sheet" ? ["sheet"] : ["front", "three_quarter", "profile"];
  const showResults = Object.keys(results).length > 0;
  const busy = Object.values(results).some((result) => "pending" in result);
  const ready = Boolean(photo && consent && !preparing && (!requiresPasscode || passcode.trim()));
  const visibleFrames = frames.filter((frame) => frame.category === undefined ||
    (category === "suggested" ? advice?.categories.includes(frame.category) : frame.category === category));

  useEffect(() => {
    return () => { if (photo) URL.revokeObjectURL(photo.preview); };
  }, [photo]);

  useEffect(() => () => analysisRequest.current?.abort(), []);

  useEffect(() => {
    const panel = thread.current;
    if (panel) panel.scrollTop = panel.scrollHeight;
  }, [selected, photo, preparing, photoError, analyzing, advice, analysisError, busy, showResults]);

  function chooseFrame(frame: Frame) {
    if (activeViews.current.size > 0) return;
    setSelected(frame);
    setResults({});
    uploadTitle.current?.focus({ preventScroll: true });
    uploadTitle.current?.scrollIntoView({ block: "nearest" });
  }

  async function choosePhoto(file: File) {
    if (activeViews.current.size > 0) return;
    const request = ++photoRequest.current;
    analysisRequest.current?.abort();
    analysisRequest.current = null;
    setAdvice(undefined);
    setAnalysisError("");
    setAnalyzing(false);
    if (category === "suggested") setCategory("round");
    setPreparing(true);
    setPhotoError("");
    setPhoto(undefined);
    setResults({});
    try {
      const blob = await preparePhoto(file);
      if (request === photoRequest.current) {
        setPhoto({ blob, preview: URL.createObjectURL(blob) });
      }
    } catch (error) {
      if (request === photoRequest.current) {
        setPhotoError(error instanceof Error ? error.message : "آماده‌سازی عکس ممکن نبود.");
      }
    } finally {
      if (request === photoRequest.current) setPreparing(false);
    }
  }

  async function analyze() {
    if (analyzing || preparing || busy || analysisRequest.current) return;
    if (!photo) {
      photoInput.current?.click();
      return;
    }
    const request = new AbortController();
    analysisRequest.current = request;
    setAnalyzing(true);
    setAnalysisError("");
    let analysisTimeout: number | undefined;
    try {
      const ratios = await Promise.race([
        import("@/lib/face-reader").then(({ readFaceRatios }) => readFaceRatios(photo.preview)),
        new Promise<never>((_, reject) => {
          analysisTimeout = window.setTimeout(
            () => reject(new Error("آماده شدن تحلیل چهره طول کشید. دوباره تلاش کن.")),
            15_000,
          );
        }),
      ]);
      window.clearTimeout(analysisTimeout);
      if (request.signal.aborted) return;
      const fallback = { ...inferFaceAdvice(ratios), assisted: false };
      setAdvice(fallback);
      setCategory("suggested");
      setAnalyzing(false);
      if (reasoningEnabled && ready) {
        const response = await fetch("/api/face-advice", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ratios, consent: true, passcode }),
          signal: AbortSignal.any([request.signal, AbortSignal.timeout(12_000)]),
        }).catch(() => undefined);
        if (response?.ok && !request.signal.aborted) {
          const next = await response.json().catch(() => null) as (FaceAdvice & { assisted: boolean }) | null;
          if (next && !request.signal.aborted) setAdvice(next);
        }
      }
    } catch (error) {
      if (!request.signal.aborted) setAnalysisError(error instanceof Error ? error.message : "تحلیل صورت انجام نشد.");
    } finally {
      window.clearTimeout(analysisTimeout);
      if (analysisRequest.current === request) {
        analysisRequest.current = null;
        setAnalyzing(false);
      }
    }
  }

  function onPhotoChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (file) void choosePhoto(file);
  }

  async function runView(view: TryOnView) {
    if (!selected || !photo || !ready || activeViews.current.has(view)) return;
    activeViews.current.add(view);
    setResults((previous) => ({ ...previous, [view]: { pending: true } }));

    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), requestTimeoutMs);
    let result: ViewResult;
    let rateLimited = false;
    try {
      const form = new FormData();
      form.append("photo", photo.blob, "portrait.jpg");
      form.append("frameId", selected.id);
      form.append("view", view);
      form.append("consent", "yes");
      if (advice) form.append("faceShape", advice.shape);
      if (requiresPasscode) form.append("passcode", passcode);

      const response = await fetch("/api/tryon", { method: "POST", body: form, signal: controller.signal });
      const body = await response.json().catch(() => null) as { image?: string; error?: string } | null;
      rateLimited = response.status === 429;
      if (controller.signal.aborted) throw controller.signal.reason;
      result = response.ok && typeof body?.image === "string"
        ? { image: body.image }
        : { error: body?.error ?? "ساخت این نما ناموفق بود. دوباره تلاش کنید." };
    } catch {
      result = {
        error: controller.signal.aborted
          ? "زمان انتظار این نما تمام شد. دوباره تلاش کنید."
          : "ارتباط قطع شد. اتصال اینترنت را بررسی کنید و دوباره تلاش کنید.",
      };
    } finally {
      window.clearTimeout(timeout);
      activeViews.current.delete(view);
    }
    setResults((previous) => ({ ...previous, [view]: result }));
    return rateLimited;
  }

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!imageEnabled || !ready || !selected || analyzing || showResults || activeViews.current.size > 0) return;
    setResults(Object.fromEntries(views.map((view) => [view, { pending: true }])));
    requestAnimationFrame(() => resultTitle.current?.focus());
    let rateLimited = false;
    for (const view of views) {
      if (rateLimited) {
        setResults((previous) => ({
          ...previous,
          [view]: { error: "این نما منتظر بود. پس از رفع محدودیت سرویس، دوباره تلاش کن." },
        }));
      } else {
        rateLimited = (await runView(view)) === true;
      }
    }
  }

  const featured = frames.find((frame) => frame.category === "square") ?? frames[0];
  const completed = views.filter((view) => results[view] && "image" in results[view]).length;

  return (
    <div className="tryon-page">
      <header className="site-bar">
        <div className="work-width site-nav">
          <a href="#" className="wordmark"><span aria-hidden="true">✦</span> عینک ساسانی</a>
          <a className="nav-chat" href="#assistant">دستیار پرو <span aria-hidden="true">↙</span></a>
        </div>
      </header>
      <main className="tryon-workspace">
        <aside id="assistant" aria-labelledby="upload-title" className="chat-rail">
          <div className="chat-panel">
            <div className="chat-header">
              <span className="chat-avatar" aria-hidden="true">✦</span>
              <h2 id="upload-title" ref={uploadTitle} tabIndex={-1}>دستیار پرو ساسانی</h2>
            </div>
            <div ref={thread} className="chat-thread">
              <p className="chat-message">سلام! یک عکس روبه‌رو انتخاب کن تا فریم‌های مناسب فرم صورتت را پیشنهاد بدهم.</p>
              {selected && <p className="chat-reply"><bdi>{selected.name}</bdi> را انتخاب کردم.</p>}
              {photo && (
                <div className="chat-reply chat-photo">
                  <Image src={photo.preview} alt="پیش‌نمایش عکس شما" width={144} height={144} unoptimized />
                  <p>عکس من آماده است.</p>
                </div>
              )}
              {preparing && <p role="status" className="chat-message typing">دارم عکس را آماده می‌کنم<span>…</span></p>}
              {photoError && <p role="alert" className="chat-message message-warn">{photoError}</p>}
              {analyzing && <p role="status" className="chat-message typing">دارم فرم صورت را بررسی می‌کنم<span>…</span></p>}
              {analysisError && <p role="alert" className="chat-message message-warn">{analysisError}</p>}
              {advice && (
                <div className="chat-message advice-message">
                  <p><strong>فرم احتمالی صورت {faceLabels[advice.shape]}</strong></p>
                  <p>این طرح‌ها را امتحان کن {advice.categories.map((key) => categoryLabels[key]).join(" و ")}.</p>
                  <a className={secondary} href="#gallery" onClick={() => setCategory("suggested")}>دیدن فریم‌های پیشنهادی</a>
                </div>
              )}
              {busy && <p role="status" className="chat-message typing">دارم نماهای پرو را می‌سازم<span>…</span></p>}
              {showResults && !busy && <a className={`chat-message ${completed > 0 ? "message-success" : "message-warn"}`} href="#results-title">
                {completed > 0 ? `${completed.toLocaleString("fa-IR")} نتیجه آماده است. دیدن نتیجه ←` : "نماها آماده نشدند. تلاش دوباره ←"}
              </a>}
            </div>

            <form onSubmit={generate} className="chat-compose">
              <label className={`file-control ${secondary}`}>
                {photo ? "تغییر عکس" : "انتخاب عکس"}
                <input ref={photoInput} aria-label={photo ? "تغییر عکس" : "انتخاب عکس"} type="file" accept={photoAccept} disabled={busy} onChange={onPhotoChange} />
              </label>
              <label className={`file-control mobile-camera ${secondary}`}>
                گرفتن عکس
                <input aria-label="گرفتن عکس با دوربین" type="file" accept="image/*" capture="user" disabled={busy} onChange={onPhotoChange} />
              </label>
              <p className="chat-hint">عکس روشن، از روبه‌رو و بدون عینک. تا ۲۰ مگابایت.</p>
              {photo && (imageEnabled || reasoningEnabled) && (
                <label className="consent-row">
                  <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
                  <span>{imageEnabled
                    ? "برای تولید تصویر با ارسال عکس به AvalAI موافقم. برای تحلیل فقط نسبت‌های صورت ارسال می‌شوند."
                    : "با ارسال نسبت‌های صورت به AvalAI برای پیشنهاد فریم موافقم. عکس در مرورگر می‌ماند."}</span>
                </label>
              )}
              {photo && requiresPasscode && (imageEnabled || reasoningEnabled) && (
                <label className="demo-passcode">رمز دمو
                  <input type="password" dir="ltr" value={passcode} onChange={(event) => setPasscode(event.target.value)} />
                </label>
              )}
              <div className="composer-actions">
                <button type="button" className={imageEnabled ? secondary : primary} disabled={analyzing || busy || preparing} onClick={() => void analyze()}>تحلیل فرم صورت</button>
                <button type="submit" className={primary} disabled={!imageEnabled || !ready || !selected || analyzing || showResults}>تولید عکس</button>
              </div>
            </form>
          </div>
        </aside>

        <div className="tryon-content">
          <section className="tryon-hero">
            <div className="work-width hero-inner">
              <div className="hero-copy">
                <h1>عینک مناسب خودت را ببین</h1>
                <p>با یک عکس روبه‌رو، فریم‌های مناسب فرم صورتت را پیدا کن.</p>
                <a href="#gallery" className={primary}>دیدن فریم‌ها <span aria-hidden="true">↓</span></a>
              </div>
              {featured && (
                <div className="hero-visual">
                  <Image src={featured.image} alt="" fill unoptimized preload className="hero-product" />
                  <span className="hero-product-name"><bdi>{featured.name}</bdi></span>
                </div>
              )}
            </div>
          </section>
          <section id="gallery" aria-labelledby="gallery-title" className="gallery-panel">
            <div className="gallery-heading">
              <h2 id="gallery-title">گالری فریم‌ها</h2>
              <span>{frames.length.toLocaleString("fa-IR")} مدل</span>
            </div>
            <div className="filters" aria-label="طرح فریم">
              {(Object.keys(categoryLabels) as FrameCategory[]).map((key) => (
                <button key={key} type="button" aria-pressed={category === key} onClick={() => setCategory(key)}>
                  {categoryLabels[key]}
                </button>
              ))}
              {advice && <button type="button" aria-pressed={category === "suggested"} onClick={() => setCategory("suggested")}>پیشنهاد برای تو</button>}
            </div>
            {visibleFrames.length === 0 && <p className="text-muted">فعلاً مدلی در این دسته در دسترس نیست.</p>}
            <ul className="frame-grid">
              {visibleFrames.map((frame) => (
                <li key={frame.id} className={`frame-tile ${selected?.id === frame.id ? "is-selected" : ""}`}>
                  <div className="frame-picture">
                    <Image src={frame.image} alt={frame.name} fill unoptimized className="frame-image" />
                  </div>
                  <div className="frame-meta">
                    <h3><bdi>{frame.name}</bdi></h3>
                    {frame.kind && <span>{frame.kind}</span>}
                  </div>
                  <button type="button" className={secondary} disabled={busy} onClick={() => chooseFrame(frame)} aria-pressed={selected?.id === frame.id}>
                    امتحانش کن <span aria-hidden="true">{selected?.id === frame.id ? "✓" : "←"}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="results-title" className="result-panel">
            <div className="result-header">
              <h2 id="results-title" ref={resultTitle} tabIndex={-1}>نتیجهٔ پرو</h2>
              <p>{!imageEnabled ? "تولید عکس در این دمو خاموش است." : "تصویر ساخته‌شده با هوش مصنوعی؛ تقریبی است."}</p>
            </div>
            <div className={`result-grid ${mode === "split" ? "is-split" : ""}`}>
              {views.map((view) => {
                const result = results[view];
                return (
                  <article key={view} className="result-tile" data-view={view}>
                    <h3>{viewLabels[view]}</h3>
                    <div className="result-media">
                      {!result ? (
                        <p className="result-pending">هنوز تصویری آماده نشده است.</p>
                      ) : "pending" in result ? (
                        <div className="result-pending" role="status">
                          <span aria-hidden="true" />
                          <p>در حال ساخت این نما…</p>
                        </div>
                      ) : "image" in result ? (
                        <Image src={result.image} alt={`پرو عینک در نمای ${viewLabels[view]}`} fill unoptimized className="result-image" />
                      ) : <p className="result-error" role="alert">{result.error}</p>}
                    </div>
                    {result && "image" in result && (
                      <a href={result.image} download={`tryon-${view}`} className={secondary}>دانلود تصویر <span aria-hidden="true">↓</span></a>
                    )}
                    {result && "error" in result && (
                      <button type="button" className={primary} disabled={!ready || busy} onClick={() => void runView(view)}>
                        تلاش دوباره <span className="sr-only">برای {viewLabels[view]}</span>
                      </button>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        </div>

      </main>
    </div>
  );
}
