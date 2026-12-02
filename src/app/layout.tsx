import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Cleanlytics — Privacy-First Browser Analytics & BI",
    template: "%s",
  },
  applicationName: "Cleanlytics",
  description: "Clean, profile, query, visualize, and report on your datasets 100% locally in your browser using DuckDB-Wasm, Apache ECharts, Gridstack, and optional WebLLM.",
  keywords: ["browser analytics", "privacy-first BI", "DuckDB-Wasm", "data cleaning", "Apache ECharts", "WebLLM", "local-first"],
  openGraph: {
    title: "Cleanlytics — Privacy-First Browser Analytics & BI",
    description: "In-browser data cleaning, SQL, interactive dashboards, local AI, and PDF/XLSX/Parquet exports without sending your files to a server.",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: "Cleanlytics — Privacy-First Browser Analytics & BI",
    description: "100% browser-local business intelligence powered by DuckDB-Wasm, ECharts, and optional WebGPU AI.",
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body>{children}</body>
    </html>
  );
}
