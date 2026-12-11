import type { ReactNode } from "react";
import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

export const metadata: Metadata = { title: "پرو مجازی عینک ساسانی" };
const vazirmatn = localFont({
  src: "./fonts/Vazirmatn.ttf",
  weight: "100 900",
  variable: "--font-vazirmatn",
});

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fa" dir="rtl" className={vazirmatn.variable}>
      <body>{children}</body>
    </html>
  );
}
