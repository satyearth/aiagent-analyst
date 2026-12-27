import type { Metadata } from "next";
import { Inter, JetBrains_Mono, Source_Serif_4 } from "next/font/google";
import type { ReactNode } from "react";
import "@/styles/globals.css";

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});

const sourceSerif = Source_Serif_4({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-serif",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Analyst — Your Personal AI Data Analyst",
  applicationName: "Analyst",
  description: "Explore, clean and visualize your data locally with optional AI assistance.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      suppressHydrationWarning
      lang="en"
      className={`${inter.variable} ${sourceSerif.variable} ${jetbrainsMono.variable}`}
      data-scroll-behavior="smooth"
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: `try {
          const choice = localStorage.getItem("cleanlytics.workspace.theme");
          if (choice === "dark" || (choice === "system" && matchMedia("(prefers-color-scheme: dark)").matches))
            document.documentElement.dataset.initialDark = "true";
        } catch {}` }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
