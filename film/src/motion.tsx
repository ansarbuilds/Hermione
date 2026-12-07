import type { CSSProperties, ReactNode } from "react";
import { AbsoluteFill, Easing, interpolate, useCurrentFrame, useVideoConfig } from "remotion";

export const FPS = 60;
export const LAUNCH_SECONDS = 60;
export const LOOP_SECONDS = 12;

export const s = (seconds: number) => Math.round(seconds * FPS);

// High-craft studio easing curves
export const expoOut = Easing.bezier(0.16, 1, 0.3, 1);
export const expoIn = Easing.bezier(0.7, 0, 0.84, 0);
export const expoIO = Easing.bezier(0.85, 0, 0.15, 1);
export const silky = Easing.bezier(0.22, 1, 0.36, 1);
export const snapOut = Easing.bezier(0.12, 0.98, 0.24, 1);

// Editorial & Studio Palette (Lovio / Atlas / Hermione Stone+Cobalt)
export const BG_OBSIDIAN = "#040712";
export const BG_PURE = "#fbfbf9";
export const BG_STONE = "#f4f3ef";
export const INK_WHITE = "#ffffff";
export const INK_SOFT = "rgba(255,255,255,0.72)";
export const INK_DARK = "#0c0f17";
export const INK_DARK_SOFT = "#525866";
export const COBALT = "#2563eb";
export const COBALT_BRIGHT = "#3b82f6";
export const COBALT_GLOW = "#93c5fd";
export const COBALT_DEEP = "#1d4ed8";

export const DISPLAY = "'Space Grotesk', Inter, -apple-system, sans-serif";
export const SERIF = "'Instrument Serif', Georgia, serif";
export const SANS = "Inter, -apple-system, sans-serif";
export const MONO = "ui-monospace, 'SF Mono', Menlo, monospace";

export function clamp01(v: number) {
  return Math.max(0, Math.min(1, v));
}

export function useVertical() {
  const { width, height } = useVideoConfig();
  return height > width;
}

/** Lush Zelios/Lovio-style royal-cobalt & deep-indigo atmospheric studio canvas. */
export function CobaltStudioStage({
  intensity = 1,
  shift = 0,
}: {
  intensity?: number;
  shift?: number;
}) {
  const frame = useCurrentFrame();
  const t = frame / FPS;
  const x1 = 50 + Math.sin(t * 0.45 + shift) * 16;
  const y1 = 22 + Math.cos(t * 0.35 + shift) * 10;
  const x2 = 24 + Math.cos(t * 0.3 + shift) * 14;
  const y2 = 82 + Math.sin(t * 0.4 + shift) * 8;

  return (
    <AbsoluteFill style={{ background: BG_OBSIDIAN, overflow: "hidden" }}>
      {/* Primary sweeping royal-cobalt light cloud */}
      <div
        style={{
          position: "absolute",
          inset: -220,
          background: `radial-gradient(ellipse 72% 58% at ${x1}% ${y1}%, rgba(59,130,246,${0.62 * intensity}), rgba(29,78,216,${0.28 * intensity}) 44%, transparent 74%)`,
        }}
      />
      {/* Secondary violet-indigo studio bounce */}
      <div
        style={{
          position: "absolute",
          inset: -220,
          background: `radial-gradient(ellipse 64% 52% at ${x2}% ${y2}%, rgba(99,102,241,${0.42 * intensity}), rgba(37,99,235,${0.22 * intensity}) 42%, transparent 72%)`,
        }}
      />
      {/* Bright top-right specular rim haze */}
      <div
        style={{
          position: "absolute",
          inset: -160,
          background: `radial-gradient(ellipse 46% 36% at ${82 - Math.sin(t * 0.3) * 8}% 78%, rgba(147,197,253,${0.32 * intensity}), transparent 65%)`,
        }}
      />
    </AbsoluteFill>
  );
}

/** Crisp Apple/Atlas luminous pure-white editorial studio canvas. */
export function PureLightStage({ warm = false }: { warm?: boolean }) {
  return (
    <AbsoluteFill
      style={{
        background: warm
          ? "radial-gradient(ellipse 90% 80% at 50% 42%, #ffffff 0%, #f4f2ec 100%)"
          : "radial-gradient(ellipse 90% 80% at 50% 45%, #ffffff 0%, #f5f6fa 100%)",
      }}
    />
  );
}

/**
 * Optical Focus-Bloom Typography (Lovio / Atlas signature).
 * Words emerge smoothly from soft optical bokeh blur into razor-sharp focus
 * with subtle scale compression and optional exit blur.
 */
export function OpticalText({
  at = 0,
  out = 999,
  dur = 0.65,
  blurFrom = 20,
  scaleFrom = 1.08,
  children,
  style,
}: {
  at?: number;
  out?: number;
  dur?: number;
  blurFrom?: number;
  scaleFrom?: number;
  children: ReactNode;
  style?: CSSProperties;
}) {
  const frame = useCurrentFrame();
  const enter = interpolate(frame, [s(at), s(at + dur)], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: expoOut,
  });
  const exit = interpolate(frame, [s(out), s(out + 0.4)], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: expoIn,
  });

  const blur = (1 - enter) * blurFrom + exit * (blurFrom * 0.9);
  const scale = interpolate(enter, [0, 1], [scaleFrom, 1]) * (1 - exit * 0.06);
  const opacity = clamp01(enter * 1.35) * (1 - exit);

  return (
    <div
      style={{
        opacity,
        transform: `scale(${scale})`,
        filter: blur > 0.2 ? `blur(${blur.toFixed(1)}px)` : undefined,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

/** Apple/Lovio Liquid-Glass frosted container with specular top/bottom edge highlights. */
export function LiquidGlass({
  children,
  radius = 28,
  dark = true,
  style,
}: {
  children: ReactNode;
  radius?: number;
  dark?: boolean;
  style?: CSSProperties;
}) {
  return (
    <div
      style={{
        borderRadius: radius,
        background: dark
          ? "linear-gradient(155deg, rgba(255,255,255,0.16) 0%, rgba(255,255,255,0.06) 100%)"
          : "linear-gradient(155deg, rgba(255,255,255,0.78) 0%, rgba(255,255,255,0.48) 100%)",
        backdropFilter: "blur(28px) saturate(165%)",
        WebkitBackdropFilter: "blur(28px) saturate(165%)",
        border: dark ? "1px solid rgba(255,255,255,0.28)" : "1px solid rgba(255,255,255,0.85)",
        boxShadow: dark
          ? "inset 0 1px 0 rgba(255,255,255,0.45), inset 0 -1px 0 rgba(255,255,255,0.12), 0 32px 80px rgba(0,0,0,0.45)"
          : "inset 0 1px 0 rgba(255,255,255,0.95), 0 28px 70px rgba(15,23,42,0.16)",
        ...style,
      }}
    >
      {children}
    </div>
  );
}

/** Smooth animated macOS pointer cursor with click recoil & ripple. */
export function MacCursor({
  x,
  y,
  clickAt,
  scale = 1,
  opacity = 1,
}: {
  x: number;
  y: number;
  clickAt?: number;
  scale?: number;
  opacity?: number;
}) {
  const frame = useCurrentFrame();
  const clickPress =
    clickAt !== undefined
      ? interpolate(frame, [s(clickAt), s(clickAt + 0.08), s(clickAt + 0.2)], [0, 1, 0], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      : 0;
  const ripple =
    clickAt !== undefined
      ? interpolate(frame, [s(clickAt + 0.05), s(clickAt + 0.55)], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: expoOut,
        })
      : 0;

  return (
    <div
      style={{
        position: "absolute",
        left: x,
        top: y,
        zIndex: 80,
        opacity,
        pointerEvents: "none",
      }}
    >
      {/* Subtle luminous click ripple */}
      {ripple > 0 && ripple < 1 ? (
        <div
          style={{
            position: "absolute",
            left: -24 * ripple,
            top: -24 * ripple,
            width: 48 * ripple,
            height: 48 * ripple,
            borderRadius: "50%",
            border: `2px solid rgba(147,197,253,${(1 - ripple) * 0.9})`,
            boxShadow: `0 0 20px rgba(59,130,246,${(1 - ripple) * 0.7})`,
          }}
        />
      ) : null}
      <svg
        width={34 * scale}
        height={38 * scale}
        viewBox="0 0 28 32"
        style={{
          transform: `scale(${1 - clickPress * 0.16})`,
          transformOrigin: "2px 2px",
          filter: "drop-shadow(0 6px 12px rgba(0,0,0,0.45))",
        }}
      >
        <path
          d="M3 2.5 L3 25.5 L9.2 19.8 L13.8 29 L17.4 27.2 L12.8 18.2 L21.5 18.2 Z"
          fill="#0b0e14"
          stroke="#ffffff"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

/** Soft optical light flare / bloom flash on major musical phrase transitions. */
export function OpticalFlash({
  at,
  dur = 0.55,
  color = "rgba(255,255,255,0.85)",
}: {
  at: number;
  dur?: number;
  color?: string;
}) {
  const frame = useCurrentFrame();
  const local = frame - s(at);
  if (local < 0 || local > s(dur)) return null;
  const p = local / s(dur);
  const opacity = p < 0.16 ? p / 0.16 : Math.pow(1 - (p - 0.16) / 0.84, 2.0);
  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(circle at 50% 50%, ${color}, transparent 75%)`,
        opacity,
        pointerEvents: "none",
        zIndex: 75,
      }}
    />
  );
}
