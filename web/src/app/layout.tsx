import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SpriteDoctor — Instant Browser Sprite Sheet Cleaner & Aligner",
  description:
    "Upload a messy AI-made sprite sheet and get a clean, feet-aligned, engine-ready animation in under one minute. 100% client-side, zero uploads.",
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
