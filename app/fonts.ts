import { Bodoni_Moda, Inter, Syne } from "next/font/google";

export const serif = Bodoni_Moda({ subsets: ["latin"], weight: ["700", "900"], style: ["normal", "italic"], variable: "--nf-serif", display: "swap" });
export const wide = Syne({ subsets: ["latin"], weight: ["800"], variable: "--nf-wide", display: "swap" });
export const sans = Inter({ subsets: ["latin"], weight: ["400", "700", "800"], variable: "--nf-sans", display: "swap" });
