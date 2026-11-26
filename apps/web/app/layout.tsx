import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans, Inter } from "next/font/google";
import { DesktopFrame } from "@/components/desktop-frame";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
});

const plex = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-plex",
});

const mono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-plex-mono",
});

const appearanceScript = `(function(){try{var s=JSON.parse(localStorage.getItem("hermione-appearance-v2")||"{}");var r=document.documentElement;if(s.theme==="dark"||s.theme==="light")r.dataset.theme=s.theme;if(["violet","teal","orange","blue"].indexOf(s.accent)>=0)r.dataset.accent=s.accent;if(["plex","system","mono","inter"].indexOf(s.font)>=0)r.dataset.font=s.font;}catch(e){}})();`;

export const metadata: Metadata = {
  title: {
    default: "Hermione",
    template: "%s · Hermione",
  },
  description: "A personal workspace for issues, a sprint board, and the pages that explain the work.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f5f7" },
    { media: "(prefers-color-scheme: dark)", color: "#161b20" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${plex.variable} ${mono.variable}`} data-theme="light" data-accent="blue" data-font="system" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: appearanceScript }} />
      </head>
      <body>
        <DesktopFrame />
        {children}
      </body>
    </html>
  );
}
