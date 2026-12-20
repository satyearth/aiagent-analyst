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
  title: {
    default: "Cleanlytics — Turn Excel Files Into Clean Data and Dashboards",
    template: "%s",
  },
  applicationName: "Cleanlytics",
  description: "Upload Excel workbooks, review and clean messy spreadsheets, inspect your cleaned data in a full-width grid, and generate interactive dashboards 100% locally in your browser.",
  keywords: ["excel cleaner", "spreadsheet dashboard", "privacy-first analytics", "DuckDB-Wasm", "Apache ECharts", "local-first"],
  openGraph: {
    title: "Cleanlytics — Make Sense of Your Spreadsheets",
    description: "Turn messy Excel workbooks into clean data, interactive charts, and downloadable reports without uploading a single row.",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: "Cleanlytics — Make Sense of Your Spreadsheets",
    description: "100% browser-local Excel cleaning, spreadsheet preview, and automatic dashboards.",
  },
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
