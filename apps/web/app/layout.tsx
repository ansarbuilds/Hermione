import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans, Instrument_Serif, Inter } from "next/font/google";
import { DesktopFrame } from "@/components/desktop-frame";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const plex = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-plex",
  preload: false,
  display: "swap",
});

const serif = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
  variable: "--font-serif",
  preload: false,
  display: "swap",
});

const mono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-plex-mono",
  preload: false,
  display: "swap",
});

// Runs before first paint so the theme, colour, font, density and sidebar never flash.
// Page transitions are skipped by the browser while the window is hidden, and
// React reports that as an error. It's harmless, so don't let it surface.
const transitionGuard = `(function(){function aborted(r){return r&&r.name==="InvalidStateError"&&/Transition was aborted/.test(r.message||"")}window.addEventListener("unhandledrejection",function(e){if(aborted(e.reason)){e.preventDefault();e.stopImmediatePropagation();}});window.addEventListener("error",function(e){if(aborted(e.error)){e.preventDefault();e.stopImmediatePropagation();}});})();`;

const appearanceScript = `(function(){try{var s=JSON.parse(localStorage.getItem("hermione-appearance-v2")||"{}");var r=document.documentElement;var t=s.theme==="light"||s.theme==="dark"?s.theme:(window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");r.dataset.theme=t;r.dataset.themeChoice=s.theme||"system";if(["violet","teal","orange","blue","rose","amber","slate","custom"].indexOf(s.accent)>=0)r.dataset.accent=s.accent;if(s.accent==="custom"&&/^#[0-9a-f]{6}$/i.test(s.custom||"")){r.style.setProperty("--accent",s.custom);r.style.setProperty("--accent-soft",s.custom+"1a");r.style.setProperty("--accent-glow",s.custom+"59");}if(["plex","system","mono","inter"].indexOf(s.font)>=0)r.dataset.font=s.font;if(s.density==="compact")r.dataset.density="compact";if(["small","large","larger"].indexOf(s.text)>=0)r.dataset.text=s.text;if(localStorage.getItem("hermione-sidebar")==="collapsed")r.dataset.sidebar="collapsed";}catch(e){}})();`;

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
        <script dangerouslySetInnerHTML={{ __html: appearanceScript + transitionGuard }} />
      </head>
      <body>
        <DesktopFrame />
        {children}
      </body>
    </html>
  );
}
