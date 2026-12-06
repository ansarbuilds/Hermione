import type { CSSProperties, ReactNode } from "react";
import { AbsoluteFill, Audio, Easing, Img, interpolate, Sequence, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";

export const FPS = 30;
export const LAUNCH_SECONDS = 48;
export const LOOP_SECONDS = 12;

const s = (seconds: number) => Math.round(seconds * FPS);
const ease = Easing.bezier(0.16, 1, 0.3, 1);

const GROUND = "#f4f3ef";
const INK = "#111318";
const INK2 = "#454b59";
const ACCENT = "#1d4ed8";
const SURFACE = "#fbfaf7";
const DISPLAY = "'Space Grotesk', Inter, sans-serif";
const SANS = "Inter, -apple-system, sans-serif";

/** Sentence timings from film/vo-subtitles.json, in seconds. The bed ducks under these. */
const SPEECH: Array<[number, number]> = [
  [0, 6.35],
  [7.14, 12.88],
  [13.57, 17.96],
  [18.1, 20.57],
  [21.32, 24.49],
  [25.08, 29.6],
  [30.29, 32.98],
  [33.12, 36.69],
  [37.43, 38.29],
  [38.7, 39.61],
  [40.02, 41.7],
  [42.65, 45.82],
];

function bedVolume(frame: number) {
  const t = frame / FPS;
  const fadeIn = interpolate(t, [0, 1.4], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const fadeOut = interpolate(t, [LAUNCH_SECONDS - 2.6, LAUNCH_SECONDS], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  let duck = 1;
  for (const [a, b] of SPEECH) {
    if (t < a - 0.08 || t >= b + 0.45) continue;
    const down = interpolate(t, [a - 0.08, a + 0.12], [1, 0.58], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
    const up = interpolate(t, [b, b + 0.45], [0.58, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
    duck = Math.min(duck, t < b ? down : up);
  }
  return fadeIn * fadeOut * duck;
}

function useIn(from: number, dur = 0.55) {
  const frame = useCurrentFrame();
  return interpolate(frame, [s(from), s(from + dur)], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease });
}

function useOut(at: number, dur = 0.4) {
  const frame = useCurrentFrame();
  return interpolate(frame, [s(at), s(at + dur)], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.in(Easing.quad) });
}

function useVertical() {
  const { width, height } = useVideoConfig();
  return height > width;
}

/** Where the Mac window sits, and where a caption above it belongs. */
function useStage() {
  const { width, height } = useVideoConfig();
  const vertical = height > width;
  const winW = vertical ? Math.min(940, width - 72) : 1320;
  const bar = Math.round(winW * 0.028);
  const contentH = winW * (980 / 1568);
  const total = contentH + bar;
  const top = (height - total) / 2 + (vertical ? 36 : 16);
  return { vertical, winW, bar, contentH, top, captionTop: top - (vertical ? 76 : 62) };
}

function Line({ at, out, children, style }: { at: number; out?: number; children: ReactNode; style?: CSSProperties }) {
  const v = useIn(at, 0.55);
  const o = useOut(out ?? 999);
  return <div style={{ opacity: v * o, transform: `translateY(${(1 - v) * 12}px)`, ...style }}>{children}</div>;
}

function Statement({ children, size, color = INK }: { children: ReactNode; size: number; color?: string }) {
  return (
    <div style={{ fontFamily: DISPLAY, fontWeight: 500, fontSize: size, lineHeight: 1.04, letterSpacing: "-0.035em", color, textAlign: "center" }}>
      {children}
    </div>
  );
}

type Shot = { src: string; at: number; dur: number; origin?: string; zoom?: number };

function AppWindow({ shots }: { shots: Shot[] }) {
  const frame = useCurrentFrame();
  const { winW, bar, contentH, top } = useStage();
  const v = useIn(0.05, 0.6);
  return (
    <AbsoluteFill>
      <div
        style={{
          position: "absolute",
          top,
          left: "50%",
          width: winW,
          opacity: v,
          transform: `translateX(-50%) translateY(${(1 - v) * 16}px) scale(${0.985 + v * 0.015})`,
          borderRadius: 14,
          overflow: "hidden",
          background: SURFACE,
          border: "1px solid rgba(17,19,24,0.08)",
          boxShadow: "0 1px 0 rgba(255,255,255,0.85) inset, 0 22px 50px rgba(17,19,24,0.12), 0 2px 6px rgba(17,19,24,0.05)",
        }}
      >
        <div style={{ height: bar, display: "flex", alignItems: "center", gap: bar * 0.28, paddingLeft: bar * 0.55, background: "#f7f6f2", borderBottom: "1px solid rgba(17,19,24,0.06)" }}>
          {["#ff5f57", "#febc2e", "#28c840"].map((c) => (
            <div key={c} style={{ width: bar * 0.36, height: bar * 0.36, borderRadius: "50%", background: c }} />
          ))}
        </div>
        <div style={{ position: "relative", width: winW, height: contentH, overflow: "hidden", background: GROUND }}>
          {shots.map((shot, i) => {
            const local = frame - s(shot.at);
            const fadeIn = interpolate(local, [0, s(0.32)], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
            const fadeOut = i === shots.length - 1 ? 1 : interpolate(local, [s(shot.dur - 0.32), s(shot.dur)], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
            const zoom = interpolate(local, [0, s(shot.dur)], [1, shot.zoom ?? 1.04], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.inOut(Easing.sin) });
            return (
              <Sequence key={`${shot.src}-${shot.at}`} from={s(shot.at)} durationInFrames={Math.max(1, s(shot.dur))} layout="none">
                <Img
                  src={staticFile(`stills/${shot.src}`)}
                  style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", opacity: fadeIn * fadeOut, transform: `scale(${zoom})`, transformOrigin: shot.origin ?? "58% 40%" }}
                />
              </Sequence>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
}

function Caption({ at, out, children }: { at: number; out?: number; children: ReactNode }) {
  const { captionTop, vertical } = useStage();
  return (
    <AbsoluteFill style={{ alignItems: "center", top: captionTop, height: vertical ? 56 : 40 }}>
      <Line at={at} out={out} style={{ fontFamily: SANS, fontWeight: 500, fontSize: vertical ? 30 : 26, color: INK2, textAlign: "center" }}>
        {children}
      </Line>
    </AbsoluteFill>
  );
}

function Keycap({ label, at }: { label: string; at: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const vertical = useVertical();
  const pop = spring({ frame: frame - s(at), fps, config: { damping: 16, stiffness: 140 } });
  const press = interpolate(frame, [s(at + 0.85), s(at + 0.96), s(at + 1.12)], [0, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const size = vertical ? 148 : 136;
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: 26,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontFamily: DISPLAY,
        fontSize: size * 0.46,
        fontWeight: 500,
        color: INK,
        background: "#fffcf8",
        border: "1px solid rgba(17,19,24,0.14)",
        boxShadow: `inset 0 1px 0 rgba(255,255,255,0.9), 0 ${8 - press * 5}px 0 #e4e0d8, 0 ${16 - press * 8}px 28px rgba(17,19,24,0.08)`,
        transform: `translateY(${press * 6}px) scale(${Math.min(1, pop)})`,
        opacity: Math.min(1, pop * 1.5),
      }}
    >
      {label}
    </div>
  );
}

export const Launch = () => {
  const vertical = useVertical();
  const big = vertical ? 60 : 80;
  return (
    <AbsoluteFill style={{ background: GROUND }}>
      <Audio src={staticFile("vo/narration-mix.wav")} />
      <Audio src={staticFile("bed-mix.wav")} volume={bedVolume} />

      <Sequence from={0} durationInFrames={s(7.1)}>
        <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", gap: 14, padding: vertical ? 72 : 160 }}>
          <Line at={0.15} out={6.45}>
            <Statement size={big}>Your plans. Your notes.</Statement>
          </Line>
          <Line at={1.35} out={6.45}>
            <Statement size={big}>The work you care about most.</Statement>
          </Line>
          <Line at={3.75} out={6.5} style={{ marginTop: 18 }}>
            <div style={{ fontFamily: SANS, fontWeight: 500, fontSize: vertical ? 30 : 32, color: INK2 }}>Usually, on someone else's server.</div>
          </Line>
        </AbsoluteFill>
      </Sequence>

      <Sequence from={s(6.85)} durationInFrames={s(6.5)}>
        <Reveal />
      </Sequence>

      <Sequence from={s(13.2)} durationInFrames={s(8.15)}>
        <AppWindow
          shots={[
            { src: "board.webp", at: 0.1, dur: 3.15, origin: "50% 46%", zoom: 1.02 },
            { src: "sprints.webp", at: 2.9, dur: 2.4, origin: "50% 40%", zoom: 1.02 },
            { src: "pages.webp", at: 4.95, dur: 3.15, origin: "50% 46%", zoom: 1.02 },
          ]}
        />
        <Caption at={0.25} out={4.55}>A board, sprints, a roadmap, and a wiki.</Caption>
        <Caption at={4.8} out={7.7}>One quiet window. One file you own.</Caption>
      </Sequence>

      <Sequence from={s(21.15)} durationInFrames={s(3.85)}>
        <Keys />
      </Sequence>
      <Sequence from={s(21.62)} durationInFrames={s(0.2)}>
        <Audio src={staticFile("click.wav")} volume={0.35} />
      </Sequence>

      <Sequence from={s(24.85)} durationInFrames={s(5.45)}>
        <AppWindow shots={[{ src: "assistant.webp", at: 0, dur: 5.4, origin: "50% 48%", zoom: 1.02 }]} />
        <Caption at={0.3} out={2.5}>A plan, before anything changes.</Caption>
        <Caption at={2.7} out={5.05}>And one undo, after.</Caption>
      </Sequence>

      <Sequence from={s(30.15)} durationInFrames={s(7.2)}>
        <Model />
      </Sequence>

      <Sequence from={s(37.15)} durationInFrames={s(5.35)}>
        <Negatives size={vertical ? 72 : 88} />
      </Sequence>

      <Sequence from={s(42.35)} durationInFrames={s(5.65)}>
        <EndCard />
      </Sequence>
    </AbsoluteFill>
  );
};

function Reveal() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const vertical = useVertical();
  const pop = spring({ frame: frame - s(0.08), fps, config: { damping: 18, stiffness: 120 } });
  const out = useOut(5.85, 0.45);
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", flexDirection: "column", opacity: out }}>
      <Img src={staticFile("icon.png")} style={{ width: vertical ? 148 : 168, height: vertical ? 148 : 168, transform: `scale(${pop})`, filter: "drop-shadow(0 16px 28px rgba(17,19,24,0.16))" }} />
      <Line at={0.28} style={{ marginTop: 22 }}>
        <div style={{ fontFamily: DISPLAY, fontWeight: 600, fontSize: vertical ? 72 : 84, letterSpacing: "-0.04em", color: INK }}>Hermione</div>
      </Line>
      <Line at={1.05}>
        <Statement size={vertical ? 36 : 40}>On your Mac, iPad, and iPhone.</Statement>
      </Line>
      <Line at={4.3} style={{ marginTop: 8 }}>
        <div style={{ fontFamily: SANS, fontWeight: 500, fontSize: vertical ? 26 : 28, color: INK2 }}>End to end encrypted.</div>
      </Line>
    </AbsoluteFill>
  );
}

function Keys() {
  const vertical = useVertical();
  const out = useOut(3.25, 0.4);
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 36, opacity: out }}>
      <div style={{ display: "flex", gap: vertical ? 22 : 18 }}>
        <Keycap label="⌘" at={0.12} />
        <Keycap label="J" at={0.28} />
      </div>
      <Line at={1.15}>
        <Statement size={vertical ? 36 : 40}>Say it the way you'd tell a teammate.</Statement>
      </Line>
    </AbsoluteFill>
  );
}

function Model() {
  const vertical = useVertical();
  const out = useOut(6.55, 0.45);
  const number = useIn(2.95, 0.5);
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", opacity: out, padding: vertical ? 64 : 80 }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: vertical ? 860 : 980 }}>
        <Line at={0.2}>
          <Statement size={vertical ? 46 : 54}>A small model, trained for one job.</Statement>
        </Line>
        <div style={{ marginTop: 28, opacity: number, transform: `translateY(${(1 - number) * 10}px)`, display: "flex", alignItems: "flex-end" }}>
          <span style={{ fontFamily: DISPLAY, fontWeight: 500, fontSize: vertical ? 128 : 152, letterSpacing: "-0.05em", lineHeight: 0.85, color: INK }}>95.8</span>
          <span style={{ fontFamily: DISPLAY, fontWeight: 500, fontSize: vertical ? 56 : 64, color: ACCENT, lineHeight: 1, marginBottom: 8 }}>%</span>
        </div>
        <Line at={3.15} style={{ marginTop: 18 }}>
          <div style={{ fontFamily: SANS, fontWeight: 500, fontSize: vertical ? 26 : 28, color: INK2 }}>exact, on 240 requests it never saw</div>
        </Line>
        <Line at={4.85} style={{ marginTop: 10 }}>
          <div style={{ fontFamily: SANS, fontWeight: 500, fontSize: vertical ? 26 : 28, color: INK }}>It never leaves your Mac.</div>
        </Line>
      </div>
    </AbsoluteFill>
  );
}

function Negatives({ size }: { size: number }) {
  const out = useOut(4.85, 0.4);
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", gap: 8, opacity: out }}>
      <Line at={0.2}>
        <Statement size={size}>No account.</Statement>
      </Line>
      <Line at={1.45}>
        <Statement size={size}>No cloud.</Statement>
      </Line>
      <Line at={2.8}>
        <Statement size={size} color={ACCENT}>Free and open source.</Statement>
      </Line>
    </AbsoluteFill>
  );
}

function EndCard() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const vertical = useVertical();
  const pop = spring({ frame: frame - s(0.1), fps, config: { damping: 18, stiffness: 110 } });
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", flexDirection: "column" }}>
      <Img src={staticFile("icon.png")} style={{ width: 120, height: 120, transform: `scale(${pop})`, filter: "drop-shadow(0 14px 24px rgba(17,19,24,0.14))" }} />
      <Line at={0.28} style={{ marginTop: 18 }}>
        <div style={{ fontFamily: DISPLAY, fontWeight: 600, fontSize: vertical ? 64 : 72, letterSpacing: "-0.04em", color: INK }}>Hermione</div>
      </Line>
      <Line at={0.55}>
        <Statement size={vertical ? 36 : 40} color={INK2}>Your work, on your Mac.</Statement>
      </Line>
      <Line at={1.9} style={{ marginTop: 36 }}>
        <div style={{ fontFamily: SANS, fontWeight: 500, fontSize: 22, color: INK2 }}>ansarbuilds.dev/p/hermione</div>
      </Line>
    </AbsoluteFill>
  );
}

/** Silent loop for a hero: the board, then the plan. */
export const Loop = () => (
  <AbsoluteFill style={{ background: GROUND }}>
    <AppWindow
      shots={[
        { src: "board.webp", at: 0, dur: 6.3, origin: "50% 46%", zoom: 1.02 },
        { src: "assistant.webp", at: 6, dur: 6, origin: "50% 48%", zoom: 1.02 },
      ]}
    />
  </AbsoluteFill>
);
