import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import type { ReactNode } from "react";
import "@/styles/globals.css";

const geistSans = Geist({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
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
    <html suppressHydrationWarning lang="en" className={`${geistSans.variable} ${geistMono.variable}`} data-scroll-behavior="smooth">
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
