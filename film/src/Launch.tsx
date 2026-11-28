import type { CSSProperties, ReactNode } from "react";
import { AbsoluteFill, Audio, Easing, Img, interpolate, OffthreadVideo, Sequence, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";

export const FPS = 60;
export const LAUNCH_SECONDS = 58;
export const LOOP_SECONDS = 14;

const s = (seconds: number) => Math.round(seconds * FPS);
const ease = Easing.bezier(0.16, 1, 0.3, 1);

const INK = "#07070c";
const TEXT = "#f2f1f7";
const SOFT = "rgba(242,241,247,0.56)";
const INDIGO = "#5b6cff";
const VIOLET = "#8b5cf6";
const SERIF = "'Instrument Serif', Georgia, serif";
const SANS = "Inter, -apple-system, sans-serif";

/** 0→1 over [from, from+dur] seconds, eased. */
function useIn(from: number, dur = 0.9) {
  const frame = useCurrentFrame();
  return interpolate(frame, [s(from), s(from + dur)], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease });
}

function useOut(at: number, dur = 0.6) {
  const frame = useCurrentFrame();
  return interpolate(frame, [s(at), s(at + dur)], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.in(Easing.quad) });
}

function useVertical() {
  const { width, height } = useVideoConfig();
  return height > width;
}

/** A line that rises out of a soft blur. */
function Line({ at, out, children, style }: { at: number; out?: number; children: ReactNode; style?: CSSProperties }) {
  const v = useIn(at, 1.1);
  const o = useOut(out ?? 9999);
  return (
    <div style={{ opacity: v * o, transform: `translateY(${(1 - v) * 18}px)`, filter: `blur(${(1 - v) * 10 + (1 - o) * 6}px)`, ...style }}>{children}</div>
  );
}

const gradientText: CSSProperties = {
  background: `linear-gradient(100deg, #a7b0ff 0%, ${VIOLET} 55%, #c4a6ff 100%)`,
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  color: "transparent",
};

/** Slow-moving light behind everything, and film grain on top. */
function Atmosphere({ strength = 1 }: { strength?: number }) {
  const frame = useCurrentFrame();
  const t = frame / FPS;
  const orb = (x: number, y: number, size: number, color: string, phase: number): CSSProperties => ({
    position: "absolute",
    left: `${x + Math.sin(t * 0.13 + phase) * 6}%`,
    top: `${y + Math.cos(t * 0.11 + phase) * 5}%`,
    width: size,
    height: size,
    borderRadius: "50%",
    background: color,
    filter: "blur(140px)",
    opacity: 0.55 * strength,
    transform: "translate(-50%, -50%)",
  });
  return (
    <AbsoluteFill style={{ background: INK, overflow: "hidden" }}>
      <div style={orb(22, 30, 900, "#2b2f8f", 0)} />
      <div style={orb(78, 70, 1000, "#3b1f7a", 2)} />
      <div style={orb(55, 10, 600, "#1d3a7a", 4)} />
    </AbsoluteFill>
  );
}

function Grain() {
  const frame = useCurrentFrame();
  const seed = frame % 6;
  return (
    <AbsoluteFill style={{ pointerEvents: "none", mixBlendMode: "overlay", opacity: 0.16 }}>
      <svg width="100%" height="100%">
        <filter id={`g${seed}`}>
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed={seed} stitchTiles="stitch" />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <rect width="100%" height="100%" filter={`url(#g${seed})`} />
      </svg>
      <AbsoluteFill style={{ background: "radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,0.55) 100%)", mixBlendMode: "normal" }} />
    </AbsoluteFill>
  );
}

/** `focus` is the horizontal point (0-100%) a tall, vertical-format window keeps in view. */
type Shot = { clip: string; from: number; at: number; dur: number; zoom?: [number, number, number]; focus?: number };

/** The app in a Mac window, playing real recordings back to back, with a slow push-in. */
function AppWindow({ shots, start, end, width, y = 0, push = 0.035, dim = 0, tall = false }: { shots: Shot[]; start: number; end: number; width: number; y?: number; push?: number; dim?: number; tall?: boolean }) {
  const frame = useCurrentFrame();
  const v = useIn(start, 1.2);
  const o = useOut(end - 0.5, 0.5);
  const progress = interpolate(frame, [s(start), s(end)], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const scale = (0.94 + v * 0.06) * (1 + progress * push);
  const height = tall ? width * 1.44 : width * (1500 / 2400);
  const bar = width * 0.024;
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
      <div
        style={{
          width,
          height: height + bar,
          transform: `translateY(${y + (1 - v) * 40}px) scale(${scale})`,
          opacity: v * o,
          filter: `blur(${(1 - v) * 12}px)`,
          borderRadius: width * 0.012,
          overflow: "hidden",
          background: "#0d0d14",
          boxShadow: `0 ${width * 0.03}px ${width * 0.08}px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.09), 0 0 ${width * 0.12}px rgba(91,108,255,0.16)`,
        }}
      >
        <div style={{ height: bar, display: "flex", alignItems: "center", gap: bar * 0.32, paddingLeft: bar * 0.6, background: "#15151f", borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
          {["#ff5f57", "#febc2e", "#28c840"].map((c) => (
            <div key={c} style={{ width: bar * 0.38, height: bar * 0.38, borderRadius: "50%", background: c }} />
          ))}
        </div>
        <div style={{ position: "relative", width, height }}>
          {shots.map((shot) => {
            const local = frame - s(shot.at);
            const fade = interpolate(local, [0, s(0.35)], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
            return (
              <Sequence key={`${shot.clip}-${shot.at}`} from={s(shot.at)} durationInFrames={s(shot.dur + 0.35)} layout="none">
                <div style={{ position: "absolute", inset: 0, opacity: fade, transformOrigin: shot.zoom ? `${shot.zoom[0]}% ${shot.zoom[1]}%` : "50% 50%", transform: shot.zoom && !tall ? `scale(${interpolate(local, [0, s(shot.dur)], [1 + (shot.zoom[2] - 1) * 0.35, shot.zoom[2]], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.inOut(Easing.sin) })})` : undefined }}>
                  <OffthreadVideo src={staticFile(`clips/${shot.clip}.mp4`)} startFrom={s(shot.from)} muted style={{ width: "100%", height: "100%", objectFit: tall ? "cover" : undefined, objectPosition: tall ? `${shot.focus ?? 50}% 50%` : undefined }} />
                </div>
              </Sequence>
            );
          })}
          {dim > 0 && <AbsoluteFill style={{ background: `rgba(7,7,12,${dim})` }} />}
        </div>
      </div>
    </AbsoluteFill>
  );
}

function Kicker({ at, out, children, y }: { at: number; out?: number; children: ReactNode; y: number }) {
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "flex-start", top: y }}>
      <Line at={at} out={out} style={{ fontFamily: SANS, fontSize: useVertical() ? 34 : 26, fontWeight: 500, letterSpacing: "0.02em", color: SOFT }}>
        {children}
      </Line>
    </AbsoluteFill>
  );
}

function Keycap({ label, at, wide }: { label: string; at: number; wide?: boolean }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame: frame - s(at), fps, config: { damping: 14, stiffness: 160 } });
  const press = interpolate(frame, [s(at + 1.5), s(at + 1.62), s(at + 1.8)], [0, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <div
      style={{
        width: wide ? 200 : 170,
        height: 170,
        borderRadius: 36,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontFamily: SANS,
        fontSize: 84,
        fontWeight: 500,
        color: TEXT,
        background: "linear-gradient(180deg, #23232f 0%, #15151d 100%)",
        boxShadow: `0 ${14 - press * 10}px 0 #0b0b10, 0 ${30 - press * 18}px 60px rgba(0,0,0,0.6), inset 0 1px 0 rgba(255,255,255,0.12), 0 0 ${press * 80}px rgba(139,92,246,${press * 0.6})`,
        transform: `translateY(${press * 10}px) scale(${pop})`,
        opacity: Math.min(1, pop * 1.4),
      }}
    >
      {label}
    </div>
  );
}

function Bar({ label, value, at, color, sub }: { label: string; value: number; at: number; color: string; sub: string }) {
  const frame = useCurrentFrame();
  const v = interpolate(frame, [s(at), s(at + 1.6)], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease });
  const shown = Math.round(value * v);
  const appear = useIn(at - 0.4, 0.7);
  return (
    <div style={{ opacity: appear, transform: `translateY(${(1 - appear) * 14}px)`, marginBottom: 46 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", fontFamily: SANS, marginBottom: 14 }}>
        <div>
          <div style={{ fontSize: 28, fontWeight: 600, color: TEXT }}>{label}</div>
          <div style={{ fontSize: 20, color: SOFT, marginTop: 4 }}>{sub}</div>
        </div>
        <div style={{ fontFamily: SERIF, fontSize: 96, lineHeight: 1, color: TEXT, fontVariantNumeric: "tabular-nums" }}>{shown}%</div>
      </div>
      <div style={{ height: 14, borderRadius: 7, background: "rgba(255,255,255,0.07)", overflow: "hidden" }}>
        <div style={{ width: `${value * v}%`, height: "100%", borderRadius: 7, background: color, boxShadow: `0 0 30px ${color}` }} />
      </div>
    </div>
  );
}

function Chip({ at, children }: { at: number; children: ReactNode }) {
  const v = useIn(at, 0.7);
  return (
    <div style={{ opacity: v, transform: `translateY(${(1 - v) * 12}px)`, padding: "14px 24px", borderRadius: 999, border: "1px solid rgba(255,255,255,0.12)", background: "rgba(255,255,255,0.04)", fontFamily: SANS, fontSize: 22, color: TEXT, whiteSpace: "nowrap" }}>
      {children}
    </div>
  );
}

function Statement({ children, size }: { children: ReactNode; size: number }) {
  return <div style={{ fontFamily: SERIF, fontSize: size, lineHeight: 1.08, color: TEXT, letterSpacing: "-0.01em", textAlign: "center" }}>{children}</div>;
}

export const Launch = () => {
  const vertical = useVertical();
  const winW = vertical ? 940 : 1440;
  const big = vertical ? 92 : 104;
  return (
    <AbsoluteFill style={{ background: INK }}>
      <Audio src={staticFile("soundtrack.wav")} />
      <Atmosphere />

      {/* 1. Cold open: where your work usually lives. */}
      <Sequence from={0} durationInFrames={s(8.2)}>
        <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", gap: 18, padding: vertical ? 80 : 0 }}>
          <Line at={0.9} out={7.2}>
            <Statement size={big}>Your plans. Your notes.</Statement>
          </Line>
          <Line at={2.6} out={7.2}>
            <Statement size={big}>
              <i style={{ color: SOFT }}>The work you care about most.</i>
            </Statement>
          </Line>
          <Line at={4.6} out={7.2} style={{ marginTop: 34 }}>
            <div style={{ fontFamily: SANS, fontSize: vertical ? 34 : 32, color: SOFT }}>Usually, on someone else's server.</div>
          </Line>
        </AbsoluteFill>
      </Sequence>

      {/* 2. The turn. */}
      <Sequence from={s(8)} durationInFrames={s(3.6)}>
        <Reveal vertical={vertical} />
      </Sequence>

      {/* 3. The workspace, for real. */}
      <Sequence from={s(11.2)} durationInFrames={s(9.6)}>
        <AppWindow
          start={0}
          end={9.6}
          width={winW}
          tall={vertical}
          y={vertical ? 70 : 30}
          shots={[
            { clip: "home-dark", from: 1.6, at: 0, dur: 2.2, focus: 22 },
            { clip: "board-dark", from: 0.7, at: 2.2, dur: 3.4, focus: 32 },
            { clip: "sprints-dark", from: 0.5, at: 5.6, dur: 1.9, focus: 25 },
            { clip: "page-dark", from: 1.4, at: 7.5, dur: 2.1, focus: 50 },
          ]}
        />
        <Kicker at={0.4} out={4.0} y={vertical ? 200 : 44}>Issues · Board · Sprints · Handbook</Kicker>
        <Kicker at={4.4} out={9.0} y={vertical ? 200 : 44}>Saved to one file, on your Mac.</Kicker>
      </Sequence>

      {/* 4. ⌘J. */}
      <Sequence from={s(20.6)} durationInFrames={s(3.8)}>
        <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", gap: 28, flexDirection: "column" }}>
          <div style={{ display: "flex", gap: 28 }}>
            <Keycap label="⌘" at={0.3} />
            <Keycap label="J" at={0.55} />
          </div>
          <Line at={1.2} out={3.2} style={{ marginTop: 40 }}>
            <Statement size={vertical ? 64 : 60}>
              <i style={gradientText}>Just say it.</i>
            </Statement>
          </Line>
        </AbsoluteFill>
      </Sequence>
      <Sequence from={s(24.3)} durationInFrames={s(8.6)}>
        <AppWindow
          start={0}
          end={8.6}
          width={winW}
          tall={vertical}
          y={vertical ? 70 : 30}
          push={0.05}
          shots={[
            { clip: "assistant-create-dark", from: 2.7, at: 0, dur: 3.6, zoom: [99, 74, 1.45], focus: 100 },
            { clip: "assistant-plan-dark", from: 3.4, at: 3.6, dur: 5.0, zoom: [99, 76, 1.42], focus: 100 },
          ]}
        />
        <Kicker at={0.4} out={3.2} y={vertical ? 200 : 44}>Type what you want.</Kicker>
        <Kicker at={3.7} out={6.2} y={vertical ? 200 : 44}>See the plan before anything changes.</Kicker>
        <Kicker at={6.5} out={8.1} y={vertical ? 200 : 44}>Undo any of it.</Kicker>
      </Sequence>

      {/* 5. The model. */}
      <Sequence from={s(32.8)} durationInFrames={s(11)}>
        <ModelScene vertical={vertical} />
      </Sequence>

      {/* 6. What it isn't. */}
      <Sequence from={s(43.8)} durationInFrames={s(5.5)}>
        <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", gap: 6 }}>
          <Line at={0.25} out={4.9}>
            <Statement size={big * 1.15}>No account.</Statement>
          </Line>
          <Line at={1.45} out={4.9}>
            <Statement size={big * 1.15}>No cloud.</Statement>
          </Line>
          <Line at={2.5} out={4.9}>
            <Statement size={big * 1.15}>
              <i style={gradientText}>Free and open source.</i>
            </Statement>
          </Line>
        </AbsoluteFill>
      </Sequence>

      {/* 7. End card. */}
      <Sequence from={s(49.2)} durationInFrames={s(8.8)}>
        <EndCard vertical={vertical} />
      </Sequence>

      <Grain />
    </AbsoluteFill>
  );
};

function Reveal({ vertical }: { vertical: boolean }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame: frame - s(0.1), fps, config: { damping: 16, stiffness: 120 } });
  const out = useOut(3.0, 0.6);
  const glow = interpolate(frame, [0, s(1.4)], [0, 1], { extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", flexDirection: "column", opacity: out }}>
      <div style={{ position: "absolute", width: 700, height: 700, borderRadius: "50%", background: `radial-gradient(circle, rgba(91,108,255,${0.35 * glow}) 0%, transparent 65%)` }} />
      <Img src={staticFile("icon.png")} style={{ width: 210, height: 210, transform: `scale(${pop})`, filter: `drop-shadow(0 30px 60px rgba(91,108,255,0.45))` }} />
      <Line at={0.35} style={{ marginTop: 26 }}>
        <div style={{ fontFamily: SANS, fontWeight: 600, fontSize: vertical ? 84 : 92, letterSpacing: "-0.04em", color: TEXT }}>Hermione</div>
      </Line>
      <Line at={0.75}>
        <Statement size={vertical ? 64 : 64}>
          <i style={gradientText}>lives on your Mac.</i>
        </Statement>
      </Line>
    </AbsoluteFill>
  );
}

function ModelScene({ vertical }: { vertical: boolean }) {
  const out = useOut(10.4, 0.6);
  return (
    <AbsoluteFill style={{ opacity: out }}>
      <AppWindow start={0} end={11} width={vertical ? 1000 : 1440} y={vertical ? 0 : 30} dim={0.82} push={0.02} shots={[{ clip: "models-dark", from: 0.4, at: 0, dur: 5.6 }, { clip: "models-dark", from: 0.4, at: 5.6, dur: 5.4 }]} />
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
        <div style={{ width: vertical ? 880 : 1180 }}>
          <Line at={0.3}>
            <div style={{ fontFamily: SERIF, fontSize: vertical ? 64 : 72, color: TEXT, lineHeight: 1.05, marginBottom: 56 }}>
              A small model, <i style={gradientText}>trained for one job.</i>
            </div>
          </Line>
          <Bar label="Qwen3.5 2B, as it comes" sub="Exact tool calls on 500 held-out requests" value={47} at={3.0} color="rgba(242,241,247,0.45)" />
          <Bar label="Hermione 2B" sub="The same model, fine-tuned on Hermione's 19 tools" value={93} at={4.6} color={`linear-gradient(90deg, ${INDIGO}, ${VIOLET})`} />
          <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginTop: 10 }}>
            <Chip at={7.2}>1.3 GB, 4-bit</Chip>
            <Chip at={7.45}>Runs on Apple silicon</Chip>
            <Chip at={7.7}>Signed and checksum-verified</Chip>
            <Chip at={7.95}>Works offline</Chip>
          </div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

function EndCard({ vertical }: { vertical: boolean }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame: frame - s(0.1), fps, config: { damping: 18, stiffness: 110 } });
  const fade = interpolate(frame, [s(7.4), s(8.8)], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", flexDirection: "column", opacity: fade }}>
      <Img src={staticFile("icon.png")} style={{ width: 150, height: 150, transform: `scale(${pop})`, filter: "drop-shadow(0 24px 50px rgba(91,108,255,0.45))" }} />
      <Line at={0.3} style={{ marginTop: 18 }}>
        <div style={{ fontFamily: SANS, fontWeight: 600, fontSize: 80, letterSpacing: "-0.04em", color: TEXT }}>Hermione</div>
      </Line>
      <Line at={0.6}>
        <Statement size={vertical ? 60 : 58}>
          <i style={{ color: SOFT }}>Your work, on your Mac.</i>
        </Statement>
      </Line>
      <Line at={2.0} style={{ marginTop: 54 }}>
        <div style={{ fontFamily: SANS, fontSize: 24, color: SOFT, letterSpacing: "0.04em", textAlign: "center" }}>
          Free for macOS · Apache-2.0 · ansarbuilds.dev/hermione
        </div>
      </Line>
    </AbsoluteFill>
  );
}

/** A silent loop for the README and the portfolio hero: the board, then the assistant. */
export const Loop = () => (
  <AbsoluteFill style={{ background: INK }}>
    <Atmosphere strength={0.8} />
    <AppWindow
      start={-2}
      end={LOOP_SECONDS + 1}
      width={1680}
      push={0.025}
      shots={[
        { clip: "board-dark", from: 0.7, at: 0, dur: 4.2 },
        { clip: "assistant-create-dark", from: 2.2, at: 4.2, dur: 4.4 },
        { clip: "assistant-plan-dark", from: 3.4, at: 8.6, dur: 5.4 },
      ]}
    />
    <Grain />
  </AbsoluteFill>
);
