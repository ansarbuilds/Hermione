import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans, Instrument_Serif, Inter } from "next/font/google";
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

const serif = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
  variable: "--font-serif",
});

const mono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-plex-mono",
});

const appearanceScript = `(function(){try{var s=JSON.parse(localStorage.getItem("hermione-appearance-v2")||"{}");var r=document.documentElement;if(s.theme==="dark"||s.theme==="light")r.dataset.theme=s.theme;if(["violet","teal","orange","blue"].indexOf(s.accent)>=0)r.dataset.accent=s.accent;if(["plex","system","mono","inter"].indexOf(s.font)>=0)r.dataset.font=s.font;if(localStorage.getItem("hermione-sidebar")==="collapsed")r.dataset.sidebar="collapsed";}catch(e){}})();`;

export const metadata: Metadata = {
  title: {
    default: "Hermione",
    template: "%s · Hermione",
  },
  description: "A personal workspace for issues, a sprint board, and the pages that explain the work.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f5fb" },
    { media: "(prefers-color-scheme: dark)", color: "#0b0b12" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${plex.variable} ${mono.variable} ${serif.variable}`} data-theme="light" data-accent="blue" data-font="inter" suppressHydrationWarning>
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
