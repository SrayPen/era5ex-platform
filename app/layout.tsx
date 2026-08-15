import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://era5-explorer.pengshilei10.chatgpt.site"),
  title: {
    default: "ERA5—EX | Extreme climate, indexed",
    template: "%s | ERA5—EX",
  },
  description:
    "A unified catalogue and access toolkit for ERA5—EX annual and monthly extreme-climate indices, 1950–2025.",
  openGraph: {
    title: "ERA5—EX | Extreme climate, indexed",
    description:
      "Explore 66 monthly and 34 annual extreme-climate layers on a 0.1° global grid.",
    type: "website",
    images: [{ url: "/og.png", width: 1731, height: 909 }],
  },
  twitter: {
    card: "summary_large_image",
    title: "ERA5—EX | Extreme climate, indexed",
    description:
      "Explore annual and monthly ERA5—EX extreme-climate indices.",
    images: ["/og.png"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${geistSans.variable} ${geistMono.variable}`}>
        {children}
      </body>
    </html>
  );
}
