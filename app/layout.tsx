import type { Metadata } from "next";
import { withBasePath } from "./lib/base-path";
import "./globals.css";
import "./earth.css";
import "./monthly-atlas.css";
import "./duckdb.css";
import "./apogee-earth.css";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://192.168.11.95:8510";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "ERA5-EX | Every extreme. One Earth.",
    template: "%s | ERA5-EX",
  },
  description:
    "A unified catalogue and access toolkit for ERA5-EX annual and monthly extreme-climate indices, 1950–2025.",
  openGraph: {
    title: "ERA5-EX | Every extreme. One Earth.",
    description:
      "Explore 66 monthly and 34 annual extreme-climate layers on a 0.1° global grid.",
    type: "website",
    images: [{ url: "/og.png", width: 1731, height: 909 }],
  },
  twitter: {
    card: "summary_large_image",
    title: "ERA5-EX | Every extreme. One Earth.",
    description:
      "Explore annual and monthly ERA5-EX extreme-climate indices.",
    images: ["/og.png"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const fontCss = `@font-face{font-family:"Atlas Sans";src:url('${withBasePath("/fonts/geist-latin.woff2")}') format('woff2');font-style:normal;font-weight:100 900;font-display:swap;}@font-face{font-family:"Atlas Mono";src:url('${withBasePath("/fonts/geist-mono-latin.woff2")}') format('woff2');font-style:normal;font-weight:100 900;font-display:swap;}`;
  return (
    <html lang="en">
      <head>
        <style dangerouslySetInnerHTML={{ __html: fontCss }} />
      </head>
      <body>
        {children}
      </body>
    </html>
  );
}
