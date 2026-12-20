import "./globals.css";
import type { Metadata, Viewport } from "next";
import { NativeSelfUpdate, RegisterSW, ShareReceiver } from "./pwa";
import AppShell from "./appshell";

const base = process.env.NEXT_PUBLIC_BASE_PATH || "";

const SITE = "https://reaiding-companion.pages.dev";
const LANDING = "https://reaiding-home.pages.dev/";
const DESC = "Il compagno di lettura AI che non fa spoiler.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: "reAIding companion",
  description: DESC,
  // L'app non va indicizzata: chi cerca deve arrivare alla landing
  robots: { index: false, follow: false },
  openGraph: {
    type: "website", siteName: "reAIding companion", title: "reAIding companion", description: DESC,
    url: LANDING, images: [{ url: `${SITE}/og.png`, width: 1200, height: 630, alt: "reAIding companion" }],
  },
  twitter: { card: "summary_large_image", title: "reAIding companion", description: DESC, images: [`${SITE}/og.png`] },
  manifest: `${base}/manifest.webmanifest`,
  icons: {
    icon: [{ url: `${base}/icon.svg`, type: "image/svg+xml" }, { url: `${base}/icon-192.png`, sizes: "192x192", type: "image/png" }],
    apple: `${base}/apple-touch-icon.png`,
  },
  appleWebApp: { capable: true, title: "reAIding", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width", initialScale: 1, maximumScale: 1, userScalable: false, viewportFit: "cover",
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#F6F8FA" }, { media: "(prefers-color-scheme: dark)", color: "#0D161E" }],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="it" suppressHydrationWarning>
      <head>
        {/* Caratteri del lettore: foglio a parte con percorsi relativi al file,
            così i font valgono anche col base path di GitHub Pages e nell'APK */}
        <link rel="stylesheet" href={`${base}/fonts/fonts.css`} />
        <script dangerouslySetInnerHTML={{ __html: `try{var t=localStorage.getItem("rc_theme");if(t==="light"||t==="dark"||t==="eink")document.documentElement.setAttribute("data-theme",t)}catch(e){}` }} />
      </head>
      <body className="min-h-dvh">
        <RegisterSW />
        <ShareReceiver />
        <NativeSelfUpdate />
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
