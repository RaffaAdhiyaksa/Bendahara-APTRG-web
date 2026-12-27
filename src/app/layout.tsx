import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans, Space_Grotesk } from "next/font/google";
import { connection } from "next/server";
import { OfflineBar } from "@/components/offline";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-jakarta" });
const grotesk = Space_Grotesk({ subsets: ["latin"], variable: "--font-grotesk" });

export const metadata: Metadata = {
  title: { default: "Ajukan Pembelian | APTRG Finance", template: "%s | APTRG Finance" },
  description: "Pengajuan reimburse dan pencatatan keuangan APTRG Telkom University.",
  robots: { index: false, follow: false },
  icons: { icon: "/favicon-32.png", apple: "/apple-touch-icon.png" },
  manifest: "/anggota.webmanifest", appleWebApp: { capable: true, title: "APTRG Finance" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#111111", interactiveWidget: "resizes-content" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await connection(); // CSP memakai nonce per permintaan.
  return (
    <html lang="id" className={`${jakarta.variable} ${grotesk.variable}`}>
      <body>
        <a href="#isi" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-4 focus:py-3">Lewati ke isi</a>
        <OfflineBar />
        {children}
      </body>
    </html>
  );
}
