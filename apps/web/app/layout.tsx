/*
 * Fonts and metadata follow Aceraa's layout.tsx (itself adapted from getnao/nao index.html,
 * Copyright 2025 nao Labs · Apache-2.0 · see /licenses/NAO-APACHE-2.0.txt). Light theme only: no dark pre-paint.
 */
import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import type { ReactNode } from "react";
import { Providers } from "./providers";
import "./globals.css";

const geist = Geist({ subsets: ["latin"], variable: "--font-geist", display: "swap" });
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Disruption Planner", template: "%s · Disruption Planner" },
  description: "Keep customer promises after a supply disruption.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "oklch(1 0 0)",
  colorScheme: "light",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${geist.variable} ${geistMono.variable}`}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
