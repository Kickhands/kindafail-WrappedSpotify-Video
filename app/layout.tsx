import type { Metadata, Viewport } from "next";
import { sans, serif, wide } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: "Your Music Wrapped — Spotify File",
  description: "Turn your Spotify listening into a 25-second vertical video, rendered entirely in your browser.",
};

export const viewport: Viewport = {
  themeColor: "#05070F",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${serif.variable} ${wide.variable} ${sans.variable}`}>
      <body>{children}</body>
    </html>
  );
}
