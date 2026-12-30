import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SpriteDoctor — Fix Messy AI Sprite Sheets in 60 Seconds",
  description:
    "Upload a messy AI-made sprite sheet and get a clean, feet-aligned, engine-ready animation in under one minute. 100% browser-based Web Worker pipeline with zero uploads and no API key.",
  openGraph: {
    title: "SpriteDoctor — Browser Sprite Sheet Cleaner & Feet Aligner",
    description:
      "Clean AI sprite backgrounds, align feet in whole pixels, check a 0-100 Sprite Health Score, and export PNG, ZIP, GIF, and Aseprite JSON locally.",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased min-h-screen">{children}</body>
    </html>
  );
}
