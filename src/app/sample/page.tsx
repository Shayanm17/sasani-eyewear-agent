"use client";

import Image from "next/image";
import { useState } from "react";
import type { TryOnView } from "@/lib/prompts";

const labels: Record<TryOnView, string> = {
  sheet: "ترکیب سه نما",
  front: "روبه‌رو",
  three_quarter: "سه‌رخ",
  profile: "نیم‌رخ",
};

type Result = { view: TryOnView } & ({ image: string } | { error: string });
type TestResponse = { results: Result[] } | { error: string };

export default function SamplePage() {
  const [results, setResults] = useState<Result[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function generate() {
    setBusy(true);
    setError("");
    setResults([]);
    try {
      const response = await fetch("/api/sample-try-on", { method: "POST" });
      const data: TestResponse = await response.json();
      if ("error" in data) {
        setError(data.error);
      } else {
        setResults(data.results);
      }
    } catch {
      setError("ارتباط با صفحهٔ تست قطع شد. دوباره تلاش کنید.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-[960px] px-4 py-8 text-[#0F1B33] [font-family:Vazirmatn,Tahoma,sans-serif]">
      <h1 className="text-[32px] leading-[1.5] font-extrabold">تست پرو مجازی عینک</h1>
      <p className="mt-2 text-base leading-[1.9] text-[#55627A]">
        با عکس پیوست و فریم نمونه، چهار خروجی از AvalAI بگیر.
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={generate}
        className="mt-6 min-h-12 cursor-pointer rounded-[12px] bg-[#1048A0] px-6 font-bold text-white hover:bg-[#0E3D8A] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1048A0] disabled:cursor-wait disabled:opacity-70"
      >
        {busy ? "در حال تولید عکس…" : "تولید عکس"}
      </button>
      {busy && <p role="status" className="mt-3 text-[#55627A]">ساخت چهار خروجی ممکن است تا حدود دو دقیقه طول بکشد.</p>}
      {error && <p role="alert" className="mt-3 text-[#C53030]">{error}</p>}
      {results.length > 0 && (
        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          {results.map((result) => (
            <section key={result.view} className={`rounded-[20px] bg-[#F6F8FC] p-4 ${result.view === "sheet" ? "sm:col-span-3" : ""}`}>
              <h2 className="mb-3 text-[18px] font-bold">{labels[result.view]}</h2>
              {"image" in result ? (
                <Image
                  src={result.image}
                  alt={`تصویر پرو عینک، ${labels[result.view]}`}
                  unoptimized
                  width={1024}
                  height={1024}
                  className="mx-auto h-auto max-h-[560px] w-auto max-w-full rounded-lg"
                />
              ) : (
                <p className="text-[#C53030]">{result.error}</p>
              )}
            </section>
          ))}
        </div>
      )}
    </main>
  );
}
