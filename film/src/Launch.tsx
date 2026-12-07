import React from "react";
import {
  AbsoluteFill,
  Audio,
  Img,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { FPS, useVertical } from "./motion";
import "./fonts";

export { FPS };
export const LAUNCH_SECONDS = 60;
export const LOOP_SECONDS = 12;

const FONT_DISPLAY = "'Inter', -apple-system, BlinkMacSystemFont, sans-serif";
const FONT_MONO = "ui-monospace, 'SF Mono', Menlo, monospace";
const FONT_SERIF = "'Iowan Old Style', 'New York', Georgia, serif";

// =============================================================================
// HERMIONE — 60-SECOND PURE KINETIC CINEMA & 3D MACRO UI LAUNCH FILM
// Warm obsidian, tungsten amber, terracotta & ivory palette · Zero stock photos
// Every scene is kinetic: 3D camera pushes, live-typed UI, anamorphic lighting
// =============================================================================

const A = {
  bgVoid: "#0B0A0B",
  bgDark: "#141213",
  bgCard: "#1B1819",
  bgElevated: "#231F20",
  borderSubtle: "rgba(245, 245, 243, 0.08)",
  borderCard: "rgba(245, 245, 243, 0.14)",
  borderWarm: "rgba(185, 121, 96, 0.36)",
  inkPrimary: "#F5F5F3",
  inkIvory: "#F4F1DA",
  inkMuted: "#A39B96",
  inkDim: "#6E6763",
  copper: "#C68367",
  terracotta: "#A75944",
  ember: "#6E3124",
  cobalt: "#5B8DEF",
  font: FONT_DISPLAY,
  serif: FONT_SERIF,
  mono: FONT_MONO,
};

const s = (sec: number) => Math.round(sec * FPS);

const easeOutExpo = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
const easeInOutCubic = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

// -----------------------------------------------------------------------------
// CINEMATIC ATMOSPHERE PRIMITIVES
// -----------------------------------------------------------------------------

function AnamorphicStage({
  x = 50,
  y = 48,
  intensity = 1,
  horizon = false,
}: {
  x?: number;
  y?: number;
  intensity?: number;
  horizon?: boolean;
}) {
  const frame = useCurrentFrame();
  const driftX = Math.sin(frame / 75) * 3.5;
  const driftY = Math.cos(frame / 90) * 2.5;
  const pulse = 0.94 + Math.sin(frame / 45) * 0.06;

  return (
    <AbsoluteFill style={{ pointerEvents: "none", overflow: "hidden" }}>
      {/* Deep warm volumetric tungsten halo */}
      <div
        style={{
          position: "absolute",
          inset: -160,
          opacity: intensity * pulse,
          background: `radial-gradient(ellipse 62% 52% at ${x + driftX}% ${y + driftY}%, rgba(198,131,103,0.22) 0%, rgba(167,89,68,0.12) 32%, rgba(72,29,23,0.06) 56%, rgba(11,10,11,0) 78%)`,
        }}
      />
      {/* Subtle architectural micro-grid */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          opacity: 0.045,
          backgroundImage:
            "linear-gradient(rgba(245,245,243,0.5) 1px, transparent 1px), linear-gradient(90deg, rgba(245,245,243,0.5) 1px, transparent 1px)",
          backgroundSize: "96px 96px",
          maskImage:
            "radial-gradient(ellipse 75% 70% at 50% 50%, black 20%, transparent 80%)",
          WebkitMaskImage:
            "radial-gradient(ellipse 75% 70% at 50% 50%, black 20%, transparent 80%)",
        }}
      />
      {/* Optional horizontal anamorphic lens streak */}
      {horizon ? (
        <div
          style={{
            position: "absolute",
            left: "8%",
            right: "8%",
            top: `${y}%`,
            height: 2,
            opacity: 0.55 * intensity,
            background:
              "linear-gradient(90deg, transparent 0%, rgba(198,131,103,0.25) 25%, rgba(244,241,218,0.85) 50%, rgba(198,131,103,0.25) 75%, transparent 100%)",
            boxShadow: "0 0 42px 8px rgba(198,131,103,0.28)",
          }}
        />
      ) : null}
    </AbsoluteFill>
  );
}

function CinemaFrame() {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const vertical = height > width;
  const barH = vertical ? 0 : 48;
  // Subtle animated 35mm grain seed via stepped transform
  const gx = ((frame * 37) % 120) - 60;
  const gy = ((frame * 53) % 120) - 60;

  return (
    <>
      {/* Subtle 35mm optical film grain */}
      <AbsoluteFill
        style={{
          pointerEvents: "none",
          opacity: 0.045,
          mixBlendMode: "overlay",
          overflow: "hidden",
        }}
      >
        <svg
          width="120%"
          height="120%"
          style={{ transform: `translate(${gx}px, ${gy}px)` }}
        >
          <filter id="cinemaGrain">
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.78"
              numOctaves="2"
              stitchTiles="stitch"
            />
          </filter>
          <rect width="100%" height="100%" filter="url(#cinemaGrain)" />
        </svg>
      </AbsoluteFill>

      {/* Subtle corner vignette */}
      <AbsoluteFill
        style={{
          pointerEvents: "none",
          background:
            "radial-gradient(ellipse 82% 76% at 50% 50%, transparent 55%, rgba(0,0,0,0.62) 100%)",
        }}
      />

      {/* 2.39:1 cinema letterbox */}
      {barH > 0 ? (
        <>
          <div
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              height: barH,
              background: "#000000",
              zIndex: 90,
            }}
          />
          <div
            style={{
              position: "absolute",
              bottom: 0,
              left: 0,
              right: 0,
              height: barH,
              background: "#000000",
              zIndex: 90,
            }}
          />
        </>
      ) : null}
    </>
  );
}

function KineticReveal({
  at = 0,
  dur = 0.65,
  y = 32,
  blur = 10,
  children,
  style,
}: {
  at?: number;
  dur?: number;
  y?: number;
  blur?: number;
  children: React.ReactNode;
  style?: React.CSSProperties;
}) {
  const frame = useCurrentFrame();
  const p = interpolate(frame, [s(at), s(at + dur)], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: easeOutExpo,
  });
  return (
    <div
      style={{
        opacity: p,
        transform: `translateY(${(1 - p) * y}px)`,
        filter: `blur(${(1 - p) * blur}px)`,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

function MacCursor({
  x,
  y,
  clickAt,
  scale = 1,
}: {
  x: number;
  y: number;
  clickAt?: number;
  scale?: number;
}) {
  const frame = useCurrentFrame();
  let clickScale = 1;
  let ripple = 0;
  if (clickAt !== undefined) {
    const dt = frame - s(clickAt);
    if (dt >= 0 && dt <= 24) {
      clickScale =
        dt < 6
          ? interpolate(dt, [0, 6], [1, 0.84])
          : interpolate(dt, [6, 16], [0.84, 1], { extrapolateRight: "clamp" });
      ripple = interpolate(dt, [0, 24], [0, 1], { extrapolateRight: "clamp" });
    }
  }

  return (
    <div
      style={{
        position: "absolute",
        left: x,
        top: y,
        zIndex: 80,
        pointerEvents: "none",
      }}
    >
      {ripple > 0 && ripple < 1 ? (
        <div
          style={{
            position: "absolute",
            left: -24,
            top: -24,
            width: 48,
            height: 48,
            borderRadius: "50%",
            border: `2px solid ${A.inkIvory}`,
            opacity: 1 - ripple,
            transform: `scale(${0.4 + ripple * 1.4})`,
          }}
        />
      ) : null}
      <svg
        width={30 * scale}
        height={36 * scale}
        viewBox="0 0 24 28"
        style={{
          transform: `scale(${clickScale})`,
          transformOrigin: "2px 2px",
          filter: "drop-shadow(0 6px 14px rgba(0,0,0,0.65))",
        }}
      >
        <path
          d="M2 2 L2 23 L7.6 17.8 L11.4 26 L14.8 24.4 L11 16.4 L18.5 16.4 Z"
          fill="#FFFFFF"
          stroke="#0B0A0B"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

// -----------------------------------------------------------------------------
// SCENE 1 (0.0s – 5.8s): KINETIC ANAMORPHIC TIME-AXIS OPENING (2016 → 2026)
// -----------------------------------------------------------------------------

function SceneOpeningAxis() {
  const frame = useCurrentFrame();
  const vertical = useVertical();

  const p = interpolate(frame, [s(0.7), s(3.8)], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: easeInOutCubic,
  });
  const year = Math.round(2016 + p * 10);
  const scale = interpolate(frame, [0, s(5.8)], [0.96, 1.05], {
    extrapolateRight: "clamp",
  });
  const outOp = interpolate(frame, [s(5.2), s(5.8)], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Animated timeline ruler ticks gliding horizontally
  const tickShift = interpolate(p, [0, 1], [0, -520]);

  return (
    <AbsoluteFill
      style={{
        background: A.bgVoid,
        alignItems: "center",
        justifyContent: "center",
        fontFamily: A.font,
        opacity: outOp,
      }}
    >
      <AnamorphicStage x={50} y={50} intensity={1.15} horizon />

      {/* Precision horizontal year ruler */}
      <div
        style={{
          position: "absolute",
          top: "50%",
          left: 0,
          right: 0,
          height: 90,
          marginTop: -45,
          overflow: "hidden",
          opacity: 0.28,
          maskImage:
            "linear-gradient(90deg, transparent 0%, black 22%, black 78%, transparent 100%)",
          WebkitMaskImage:
            "linear-gradient(90deg, transparent 0%, black 22%, black 78%, transparent 100%)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 44,
            transform: `translateX(${tickShift + 380}px)`,
            height: "100%",
          }}
        >
          {Array.from({ length: 42 }).map((_, i) => (
            <div
              key={i}
              style={{
                width: 1,
                height: i % 5 === 0 ? 52 : 20,
                background: i % 5 === 0 ? A.copper : A.inkPrimary,
                flexShrink: 0,
              }}
            />
          ))}
        </div>
      </div>

      <div
        style={{
          transform: `scale(${scale})`,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 18,
          zIndex: 5,
        }}
      >
        <KineticReveal at={0.1} dur={0.6} y={14} blur={8}>
          <div
            style={{
              fontFamily: A.mono,
              fontSize: 15,
              letterSpacing: "0.24em",
              color: A.copper,
            }}
          >
            TEN YEARS OF CLOUD TAX
          </div>
        </KineticReveal>

        <KineticReveal at={0.25} dur={0.75} y={24} blur={16}>
          <div
            style={{
              fontSize: vertical ? 150 : 210,
              fontWeight: 700,
              letterSpacing: "-0.06em",
              lineHeight: 0.92,
              fontVariantNumeric: "tabular-nums",
              color: A.inkIvory,
              textShadow: "0 24px 90px rgba(198,131,103,0.28)",
            }}
          >
            {year}
          </div>
        </KineticReveal>

        <KineticReveal at={1.1} dur={0.7} y={16} blur={6}>
          <div
            style={{
              fontSize: vertical ? 24 : 26,
              color: A.inkMuted,
              textAlign: "center",
              maxWidth: 680,
              lineHeight: 1.45,
            }}
          >
            Teams still pay per seat to track tasks on someone else’s cloud.
          </div>
        </KineticReveal>
      </div>
    </AbsoluteFill>
  );
}

// -----------------------------------------------------------------------------
// SCENE 2 (5.8s – 12.6s): THE 3D SAAS BILL STACK → SLICED TO $0
// -----------------------------------------------------------------------------

function SceneSaaSTaxMachine() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const vertical = useVertical();

  const items = [
    { name: "Jira", role: "Issue tracking & sprints", price: "$16 / seat", at: 0.25 },
    { name: "Confluence", role: "Team handbook & docs", price: "$11 / seat", at: 1.05 },
    { name: "AI Add-ons", role: "Cloud API wrapper", price: "+$20 / seat", at: 1.85 },
  ];

  // Odometer rises smoothly to $3,600, then slices to $0 at 5.0s!
  const riseP = interpolate(frame, [s(0.4), s(3.8)], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: easeOutExpo,
  });
  const sliceP = interpolate(frame, [s(4.9), s(5.65)], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: easeOutExpo,
  });

  const billVal = Math.round(3600 * riseP * (1 - sliceP));
  const strikeW = interpolate(frame, [s(4.65), s(5.15)], [0, 100], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: easeOutExpo,
  });

  const cameraRotY = interpolate(frame, [0, s(6.8)], [-6, 4], {
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill
      style={{
        background: A.bgDark,
        fontFamily: A.font,
        justifyContent: "center",
        padding: vertical ? "0 48px" : "0 130px",
      }}
    >
      <AnamorphicStage x={68} y={50} intensity={0.95} />

      <div
        style={{
          width: "100%",
          maxWidth: 1460,
          margin: "0 auto",
          display: "grid",
          gridTemplateColumns: vertical ? "1fr" : "1.15fr 0.85fr",
          gap: vertical ? 44 : 84,
          alignItems: "center",
        }}
      >
        {/* Left: 3D-tilted stacked SaaS invoice cards */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 18,
            perspective: 1800,
          }}
        >
          <KineticReveal at={0.05} dur={0.5} y={14} blur={4}>
            <div
              style={{
                fontFamily: A.mono,
                fontSize: 14,
                letterSpacing: "0.2em",
                color: A.copper,
                marginBottom: 8,
              }}
            >
              TYPICAL 10-PERSON TEAM · ANNUAL CLOUD BILL
            </div>
          </KineticReveal>

          {items.map((it, idx) => {
            const sp = spring({
              frame: Math.max(0, frame - s(it.at)),
              fps,
              config: { damping: 18, stiffness: 120, mass: 0.9 },
            });
            const dimAfterSlice = 1 - sliceP * 0.58;
            return (
              <div
                key={it.name}
                style={{
                  opacity: sp * dimAfterSlice,
                  transform: `perspective(1400px) rotateY(${cameraRotY}deg) translateY(${(1 - sp) * 34}px) scale(${0.96 + sp * 0.04})`,
                  background:
                    "linear-gradient(135deg, rgba(35,31,32,0.92) 0%, rgba(22,19,20,0.95) 100%)",
                  border: `1px solid ${idx === 2 ? A.borderWarm : A.borderCard}`,
                  borderRadius: 16,
                  padding: "24px 30px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  boxShadow: "0 24px 60px rgba(0,0,0,0.45)",
                  position: "relative",
                  overflow: "hidden",
                }}
              >
                <div>
                  <div
                    style={{
                      fontSize: 30,
                      fontWeight: 600,
                      letterSpacing: "-0.03em",
                      color: A.inkPrimary,
                    }}
                  >
                    {it.name}
                  </div>
                  <div style={{ fontSize: 17, color: A.inkMuted, marginTop: 4 }}>
                    {it.role}
                  </div>
                </div>
                <div
                  style={{
                    fontFamily: A.mono,
                    fontSize: 22,
                    fontWeight: 500,
                    color: idx === 2 ? A.copper : A.inkIvory,
                  }}
                >
                  {it.price}
                </div>

                {/* Tungsten slice line across cards at 4.65s */}
                {strikeW > 0 ? (
                  <div
                    style={{
                      position: "absolute",
                      left: 0,
                      top: "50%",
                      height: 2,
                      width: `${strikeW}%`,
                      background: `linear-gradient(90deg, ${A.terracotta}, ${A.inkIvory})`,
                      boxShadow: "0 0 18px rgba(198,131,103,0.8)",
                    }}
                  />
                ) : null}
              </div>
            );
          })}
        </div>

        {/* Right: Monumental kinetic odometer ($3,600 → $0) */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: vertical ? "flex-start" : "flex-end",
            justifyContent: "center",
            gap: 16,
          }}
        >
          <div
            style={{
              fontFamily: A.mono,
              fontSize: 14,
              letterSpacing: "0.2em",
              color: sliceP > 0.5 ? A.copper : A.inkMuted,
            }}
          >
            {sliceP > 0.5 ? "WITH HERMIONE" : "EVERY SINGLE YEAR"}
          </div>
          <div
            style={{
              fontSize: vertical ? 112 : 148,
              fontWeight: 700,
              letterSpacing: "-0.06em",
              lineHeight: 0.94,
              fontVariantNumeric: "tabular-nums",
              color: sliceP > 0.5 ? A.copper : A.inkIvory,
              textShadow:
                sliceP > 0.5
                  ? "0 0 80px rgba(198,131,103,0.45)"
                  : "0 20px 60px rgba(0,0,0,0.6)",
            }}
          >
            ${billVal.toLocaleString()}
          </div>
          <div style={{ fontSize: 22, color: A.inkMuted }}>
            {sliceP > 0.5
              ? "Zero seat tax. Zero paid cloud."
              : "per year — on someone else’s servers."}
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
}

// -----------------------------------------------------------------------------
// SCENE 3 (12.6s – 17.6s): THE ANAMORPHIC REVEAL — HERMIONE
// -----------------------------------------------------------------------------

function SceneRevealEclipse() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const vertical = useVertical();

  const orbP = spring({
    frame: Math.max(0, frame - s(1.6)),
    fps,
    config: { damping: 22, stiffness: 70, mass: 1.2 },
  });
  const tracking = interpolate(frame, [s(1.7), s(4.2)], [0.22, 0.06], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: easeOutExpo,
  });

  return (
    <AbsoluteFill
      style={{
        background: A.bgVoid,
        fontFamily: A.font,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {/* Beat 1 (12.6s – 14.3s): What if it were free? */}
      <Sequence from={0} durationInFrames={s(1.85)} layout="none">
        <AnamorphicStage x={50} y={50} intensity={0.85} />
        <AbsoluteFill
          style={{
            alignItems: "center",
            justifyContent: "center",
            flexDirection: "column",
            gap: 14,
            padding: 60,
          }}
        >
          <KineticReveal at={0.05} dur={0.55} y={24} blur={12}>
            <div
              style={{
                fontSize: vertical ? 60 : 88,
                fontWeight: 700,
                letterSpacing: "-0.045em",
                color: A.inkIvory,
                textAlign: "center",
              }}
            >
              What if it were{" "}
              <span
                style={{
                  fontFamily: A.serif,
                  fontStyle: "italic",
                  fontWeight: 400,
                  color: A.copper,
                }}
              >
                free?
              </span>
            </div>
          </KineticReveal>
          <KineticReveal at={0.35} dur={0.5} y={14} blur={6}>
            <div style={{ fontSize: 24, color: A.inkMuted }}>
              Open source. Shared with your whole team. Zero paid cloud.
            </div>
          </KineticReveal>
        </AbsoluteFill>
      </Sequence>

      {/* Beat 2 (14.3s – 17.6s): Anamorphic Tungsten Eclipse + HERMIONE */}
      <Sequence from={s(1.75)} durationInFrames={s(3.25)} layout="none">
        <AnamorphicStage x={50} y={48} intensity={1.35} horizon />

        {/* Glowing sculptural tungsten eclipse ring */}
        <div
          style={{
            position: "absolute",
            width: vertical ? 420 : 540,
            height: vertical ? 420 : 540,
            borderRadius: "50%",
            border: `1px solid rgba(198,131,103,${0.32 * orbP})`,
            boxShadow:
              "0 0 140px rgba(167,89,68,0.28), inset 0 0 90px rgba(198,131,103,0.14)",
            transform: `scale(${0.72 + orbP * 0.28})`,
            opacity: orbP,
          }}
        />

        <AbsoluteFill
          style={{
            alignItems: "center",
            justifyContent: "center",
            flexDirection: "column",
            gap: 20,
          }}
        >
          <KineticReveal at={0.08} dur={0.5} y={14} blur={6}>
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <Img
                src={staticFile("icon.png")}
                style={{
                  width: 54,
                  height: 54,
                  borderRadius: 14,
                  boxShadow: "0 14px 40px rgba(0,0,0,0.65)",
                }}
              />
              <span
                style={{
                  fontFamily: A.mono,
                  fontSize: 15,
                  letterSpacing: "0.26em",
                  color: A.copper,
                }}
              >
                INTRODUCING
              </span>
            </div>
          </KineticReveal>

          <div
            style={{
              fontSize: vertical ? 88 : 138,
              fontWeight: 700,
              letterSpacing: `${tracking}em`,
              lineHeight: 0.94,
              color: A.inkIvory,
              opacity: orbP,
              transform: `scale(${0.92 + orbP * 0.08})`,
              textShadow: "0 24px 90px rgba(0,0,0,0.8)",
            }}
          >
            HERMIONE
          </div>

          <KineticReveal at={0.45} dur={0.55} y={14} blur={4}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 22,
                fontFamily: A.mono,
                fontSize: 15,
                letterSpacing: "0.14em",
                color: A.inkPrimary,
                opacity: 0.82,
              }}
            >
              <span>MAC</span>
              <span style={{ color: A.copper }}>·</span>
              <span>IPAD</span>
              <span style={{ color: A.copper }}>·</span>
              <span>IPHONE</span>
              <span style={{ color: A.copper }}>·</span>
              <span>END-TO-END ENCRYPTED</span>
            </div>
          </KineticReveal>
        </AbsoluteFill>
      </Sequence>
    </AbsoluteFill>
  );
}

// -----------------------------------------------------------------------------
// SCENE 4 (17.6s – 25.0s): LIVE-TYPED PLAIN-ENGLISH COMMAND STAGE (⌘J)
// -----------------------------------------------------------------------------

function SceneLiveCommandStage() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const vertical = useVertical();

  const demos = [
    {
      tag: "CREATE",
      prompt: "Create an epic for the Q4 launch and link 4 tasks.",
      result: "Epic HER-14 created · 4 subtasks linked in active sprint",
    },
    {
      tag: "COLLABORATE",
      prompt: "Add a comment to Priya's task: design approved, ship today.",
      result: "Comment posted on HER-8 · synced to team via E2E encryption",
    },
    {
      tag: "HISTORY",
      prompt: "What happened to the login bug last week?",
      result: "Found 2 comments & 1 status move — resolved by Mina on Tue",
    },
    {
      tag: "WEB + DOCS",
      prompt: "Search the web for OAuth PKCE best practices and write a handbook page.",
      result: "Handbook page drafted with live citations & native SVG flow",
    },
  ];

  const slotSec = 1.85;
  const idx = Math.min(demos.length - 1, Math.floor(frame / s(slotSec)));
  const localFrame = frame - idx * s(slotSec);
  const cur = demos[idx];

  const typedChars = Math.min(
    cur.prompt.length,
    Math.floor(
      interpolate(localFrame, [s(0.12), s(1.05)], [0, cur.prompt.length], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      })
    )
  );
  const resP = spring({
    frame: Math.max(0, localFrame - s(1.12)),
    fps,
    config: { damping: 18, stiffness: 160 },
  });

  const caretOn = Math.floor(frame / 14) % 2 === 0;
  const bgTiltY = interpolate(frame, [0, s(7.4)], [5, -5]);

  return (
    <AbsoluteFill
      style={{
        background: A.bgVoid,
        fontFamily: A.font,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
      }}
    >
      {/* Softly defocused real Hermione workspace in 3D depth behind the palette */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          opacity: 0.24,
          filter: "blur(10px) saturate(0.8)",
          transform: `perspective(2000px) rotateX(12deg) rotateY(${bgTiltY}deg) scale(1.12)`,
        }}
      >
        <Img
          src={staticFile("screens/board-dark.webp")}
          style={{ width: 1560, borderRadius: 20 }}
        />
      </div>

      <AnamorphicStage x={50} y={46} intensity={1.0} />

      <div
        style={{
          width: vertical ? "88%" : 1140,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 32,
          zIndex: 10,
        }}
      >
        <div style={{ textAlign: "center" }}>
          <div
            style={{
              fontFamily: A.mono,
              fontSize: 14,
              letterSpacing: "0.22em",
              color: A.copper,
              marginBottom: 12,
            }}
          >
            EVERYDAY WORK · PLAIN ENGLISH · NO JARGON
          </div>
          <div
            style={{
              fontSize: vertical ? 48 : 66,
              fontWeight: 700,
              letterSpacing: "-0.045em",
              color: A.inkIvory,
              lineHeight: 1.04,
            }}
          >
            Just say what you want done.
          </div>
        </div>

        {/* Sculpted 3D floating Ask Hermione ⌘J Command Glass */}
        <div
          style={{
            width: "100%",
            background:
              "linear-gradient(180deg, rgba(31,27,28,0.94) 0%, rgba(19,17,18,0.97) 100%)",
            border: `1px solid ${A.borderWarm}`,
            borderRadius: 22,
            padding: "30px 36px",
            boxShadow:
              "0 44px 120px rgba(0,0,0,0.82), 0 0 90px rgba(198,131,103,0.16), inset 0 1px 0 rgba(255,255,255,0.12)",
          }}
        >
          {/* Top bar */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              marginBottom: 22,
              paddingBottom: 16,
              borderBottom: `1px solid ${A.borderSubtle}`,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <div
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: "50%",
                  background: A.copper,
                  boxShadow: `0 0 16px ${A.copper}`,
                }}
              />
              <span
                style={{
                  fontFamily: A.mono,
                  fontSize: 14,
                  letterSpacing: "0.16em",
                  color: A.inkPrimary,
                }}
              >
                ASK HERMIONE · ⌘J
              </span>
            </div>

            {/* 4 interactive step pills */}
            <div style={{ display: "flex", gap: 10 }}>
              {demos.map((d, i) => (
                <div
                  key={d.tag}
                  style={{
                    fontFamily: A.mono,
                    fontSize: 12,
                    letterSpacing: "0.12em",
                    padding: "5px 12px",
                    borderRadius: 999,
                    background:
                      i === idx ? "rgba(198,131,103,0.22)" : "rgba(255,255,255,0.04)",
                    border: `1px solid ${i === idx ? A.copper : A.borderSubtle}`,
                    color: i === idx ? A.inkIvory : A.inkDim,
                  }}
                >
                  {d.tag}
                </div>
              ))}
            </div>
          </div>

          {/* Live typed prompt */}
          <div
            style={{
              fontSize: vertical ? 26 : 34,
              fontWeight: 500,
              letterSpacing: "-0.025em",
              color: A.inkPrimary,
              minHeight: 88,
              lineHeight: 1.32,
            }}
          >
            “{cur.prompt.slice(0, typedChars)}
            <span
              style={{
                display: "inline-block",
                width: 3,
                height: 34,
                background: A.copper,
                marginLeft: 4,
                verticalAlign: "middle",
                opacity: caretOn ? 1 : 0,
              }}
            />
            ”
          </div>

          {/* Instant local AI execution badge */}
          <div
            style={{
              marginTop: 18,
              padding: "16px 20px",
              borderRadius: 12,
              background: "rgba(198,131,103,0.11)",
              border: `1px solid rgba(198,131,103,0.28)`,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              opacity: resP,
              transform: `translateY(${(1 - resP) * 12}px)`,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <span style={{ color: A.copper, fontWeight: 700, fontSize: 18 }}>✓</span>
              <span style={{ fontSize: 19, color: A.inkIvory, fontWeight: 500 }}>
                {cur.result}
              </span>
            </div>
            <span
              style={{
                fontFamily: A.mono,
                fontSize: 13,
                color: A.inkMuted,
              }}
            >
              ON-DEVICE · 0.00¢
            </span>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
}

// -----------------------------------------------------------------------------
// SCENE 5 (25.0s – 35.8s): 3D MACRO UI CINEMATOGRAPHY (REAL HERMIONE SCREENS)
// -----------------------------------------------------------------------------

function SceneMacro3DUI() {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const vertical = height > width;

  const shotDur = 2.7;
  const idx = Math.min(3, Math.floor(frame / s(shotDur)));
  const localP = (frame - idx * s(shotDur)) / s(shotDur);
  const smoothP = easeInOutCubic(Math.max(0, Math.min(1, localP)));

  const shots = [
    {
      src: "board-dark.webp",
      tag: "THE BOARD",
      caption: "Issues, epics, and sprints — native, instant, offline.",
      ryFrom: -9,
      ryTo: -2,
      rxFrom: 6,
      rxTo: 2,
      scaleFrom: 0.94,
      scaleTo: 1.0,
    },
    {
      src: "assistant-plan-dark.webp",
      tag: "ASK HERMIONE · ⌘J",
      caption: "Review every action before it runs. One undo after.",
      ryFrom: 6,
      ryTo: 0,
      rxFrom: 4,
      rxTo: 0,
      scaleFrom: 0.96,
      scaleTo: 1.0,
    },
    {
      src: "issue-dark.webp",
      tag: "COMMENTS & HISTORY",
      caption: "Full project memory & teammate threads on every device.",
      ryFrom: -7,
      ryTo: 2,
      rxFrom: 5,
      rxTo: 1,
      scaleFrom: 0.94,
      scaleTo: 1.0,
    },
    {
      src: "diagrams-dark.webp",
      tag: "HANDBOOK & SVG DIAGRAMS",
      caption: "Search the web and write docs with native vector diagrams.",
      ryFrom: 8,
      ryTo: -1,
      rxFrom: 5,
      rxTo: 1,
      scaleFrom: 0.94,
      scaleTo: 1.0,
    },
  ];

  const cur = shots[idx];
  const ry = interpolate(smoothP, [0, 1], [cur.ryFrom, cur.ryTo]);
  const rx = interpolate(smoothP, [0, 1], [cur.rxFrom, cur.rxTo]);
  const sc = interpolate(smoothP, [0, 1], [cur.scaleFrom, cur.scaleTo]);
  const sheenX = interpolate(smoothP, [0, 1], [-40, 130]);

  // Crisp cursor clicking Apply 6 of 6 during shot 1 (2.7s - 5.4s local)
  const cP = interpolate(frame, [s(3.25), s(4.65)], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: easeOutExpo,
  });
  const cX = interpolate(cP, [0, 1], [width * 0.77, width * 0.652]);
  const cY = interpolate(cP, [0, 1], [height * 0.45, height * 0.684]);

  const frameW = vertical ? width - 64 : 1280;
  const frameH = Math.round(frameW * (980 / 1568));

  return (
    <AbsoluteFill
      style={{
        background: A.bgVoid,
        alignItems: "center",
        justifyContent: "center",
        fontFamily: A.font,
        overflow: "hidden",
      }}
    >
      <AnamorphicStage x={50} y={48} intensity={1.15} />

      {/* 3D-mounted Titanium Glass Viewport */}
      <div
        style={{
          perspective: 2200,
          marginTop: vertical ? -36 : -30,
        }}
      >
        <div
          style={{
            width: frameW,
            height: frameH,
            borderRadius: 16,
            overflow: "hidden",
            position: "relative",
            background: "#121316",
            border: "1px solid rgba(244,241,218,0.22)",
            boxShadow:
              "0 60px 150px rgba(0,0,0,0.88), 0 0 110px rgba(198,131,103,0.18)",
            transform: `rotateX(${rx}deg) rotateY(${ry}deg) scale(${sc})`,
            transformStyle: "preserve-3d",
          }}
        >
          <Img
            src={staticFile(`screens/${cur.src}`)}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "contain",
              display: "block",
            }}
          />

          {/* Subtle diagonal specular glass sheen */}
          <div
            style={{
              position: "absolute",
              inset: 0,
              pointerEvents: "none",
              background: `linear-gradient(112deg, transparent ${sheenX - 18}%, rgba(244,241,218,0.08) ${sheenX}%, transparent ${sheenX + 18}%)`,
            }}
          />
        </div>
      </div>

      {/* Precision caption bar anchored above bottom letterbox */}
      <div
        style={{
          position: "absolute",
          bottom: vertical ? 110 : 72,
          left: 0,
          right: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 18,
          padding: "0 48px",
        }}
      >
        <span
          style={{
            fontFamily: A.mono,
            fontSize: 14,
            fontWeight: 600,
            letterSpacing: "0.16em",
            color: A.copper,
          }}
        >
          {cur.tag}
        </span>
        <span style={{ color: A.borderCard }}>|</span>
        <span style={{ fontSize: 22, color: A.inkPrimary, fontWeight: 400 }}>
          {cur.caption}
        </span>
      </div>

      {idx === 1 ? <MacCursor x={cX} y={cY} clickAt={4.75} scale={1.1} /> : null}
    </AbsoluteFill>
  );
}

// -----------------------------------------------------------------------------
// SCENE 6 (35.8s – 43.2s): OWN OPEN-SOURCE AI — $25 ON RENTED GPUS
// -----------------------------------------------------------------------------

function SceneOwnAI() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const vertical = useVertical();

  const cards = [
    {
      kicker: "TRAINING COST",
      big: "$25",
      sub: "Total training cost on rented GPUs",
      accent: true,
      at: 0.12,
    },
    {
      kicker: "FOOTPRINT",
      big: "1.32 GB",
      sub: "Runs completely offline on your Mac",
      accent: false,
      at: 0.34,
    },
    {
      kicker: "INFERENCE",
      big: "$0.00",
      sub: "Per token, forever — zero API bills",
      accent: false,
      at: 0.56,
    },
  ];

  return (
    <AbsoluteFill
      style={{
        background: A.bgDark,
        fontFamily: A.font,
        overflow: "hidden",
      }}
    >
      <AnamorphicStage x={50} y={48} intensity={1.1} horizon />

      {/* Beat 1 (35.8s – 38.8s): 9 out of 10 apps wrap a cloud API */}
      <Sequence from={0} durationInFrames={s(3.0)} layout="none">
        <AbsoluteFill
          style={{
            alignItems: "center",
            justifyContent: "center",
            flexDirection: "column",
            gap: 20,
            padding: 80,
          }}
        >
          <KineticReveal at={0.05} dur={0.55} y={24} blur={12}>
            <div
              style={{
                fontSize: vertical ? 56 : 82,
                fontWeight: 700,
                letterSpacing: "-0.045em",
                color: A.inkPrimary,
                textAlign: "center",
                lineHeight: 1.04,
              }}
            >
              9 out of 10 apps wrap a cloud API.
            </div>
          </KineticReveal>
          <KineticReveal at={0.75} dur={0.55} y={18} blur={8}>
            <div
              style={{
                fontSize: vertical ? 32 : 42,
                fontFamily: A.serif,
                fontStyle: "italic",
                color: A.copper,
                textAlign: "center",
              }}
            >
              We trained our own open-source 2B models.
            </div>
          </KineticReveal>
        </AbsoluteFill>
      </Sequence>

      {/* Beat 2 (38.8s – 43.2s): 3 Sculpted Monolith Spec Cards */}
      <Sequence from={s(3.0)} durationInFrames={s(4.4)} layout="none">
        <AbsoluteFill
          style={{
            justifyContent: "center",
            padding: vertical ? "0 48px" : "0 130px",
          }}
        >
          <div style={{ width: "100%", maxWidth: 1460, margin: "0 auto" }}>
            <KineticReveal at={0.05} dur={0.45} y={12} blur={4}>
              <div
                style={{
                  fontFamily: A.mono,
                  fontSize: 14,
                  letterSpacing: "0.2em",
                  color: A.copper,
                  marginBottom: 28,
                }}
              >
                OPEN-WEIGHT LOCAL AI · APACHE-2.0
              </div>
            </KineticReveal>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: vertical ? "1fr" : "1fr 1fr 1fr",
                gap: 28,
              }}
            >
              {cards.map((c) => {
                const sp = spring({
                  frame: Math.max(0, frame - s(3.0 + c.at)),
                  fps,
                  config: { damping: 18, stiffness: 115 },
                });
                return (
                  <div
                    key={c.big}
                    style={{
                      opacity: sp,
                      transform: `translateY(${(1 - sp) * 38}px) scale(${0.95 + sp * 0.05})`,
                      background: c.accent
                        ? "linear-gradient(155deg, rgba(167,89,68,0.22) 0%, rgba(27,24,25,0.96) 65%)"
                        : "linear-gradient(155deg, rgba(35,31,32,0.92) 0%, rgba(20,18,19,0.96) 100%)",
                      border: `1px solid ${c.accent ? A.borderWarm : A.borderCard}`,
                      borderRadius: 20,
                      padding: "40px 34px",
                      boxShadow: c.accent
                        ? "0 30px 90px rgba(0,0,0,0.6), 0 0 60px rgba(198,131,103,0.16)"
                        : "0 24px 70px rgba(0,0,0,0.5)",
                    }}
                  >
                    <div
                      style={{
                        fontFamily: A.mono,
                        fontSize: 13,
                        letterSpacing: "0.18em",
                        color: c.accent ? A.copper : A.inkMuted,
                        marginBottom: 20,
                      }}
                    >
                      {c.kicker}
                    </div>
                    <div
                      style={{
                        fontSize: vertical ? 78 : 102,
                        fontWeight: 700,
                        letterSpacing: "-0.055em",
                        lineHeight: 0.94,
                        color: c.accent ? A.copper : A.inkIvory,
                      }}
                    >
                      {c.big}
                    </div>
                    <div
                      style={{
                        fontSize: 21,
                        color: A.inkMuted,
                        marginTop: 18,
                        lineHeight: 1.4,
                      }}
                    >
                      {c.sub}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </AbsoluteFill>
      </Sequence>
    </AbsoluteFill>
  );
}

// -----------------------------------------------------------------------------
// SCENE 7 (43.2s – 50.8s): ARCHITECTURAL BENCHMARK STAGE (96.7%)
// -----------------------------------------------------------------------------

function SceneBenchmarks() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const vertical = useVertical();

  const rows = [
    {
      name: "Qwen3.5-2B",
      meta: "Untrained base model",
      score: 42.5,
      tier: "base",
      at: 0.35,
    },
    {
      name: "Qwen3-4B",
      meta: "2× larger model",
      score: 74.8,
      tier: "mid",
      at: 0.75,
    },
    {
      name: "Hermione AI 2B",
      meta: "100% right tools · +53.3 pts",
      score: 95.8,
      tier: "warm",
      at: 1.2,
    },
    {
      name: "Hermione AI + Web 2B",
      meta: "Offline + live web search",
      score: 96.7,
      tier: "hero",
      at: 1.65,
    },
  ];

  const badgeP = spring({
    frame: Math.max(0, frame - s(2.7)),
    fps,
    config: { damping: 16, stiffness: 150 },
  });

  return (
    <AbsoluteFill
      style={{
        background: A.bgVoid,
        fontFamily: A.font,
        justifyContent: "center",
        padding: vertical ? "0 48px" : "0 140px",
      }}
    >
      <AnamorphicStage x={72} y={56} intensity={1.05} />

      <div style={{ width: "100%", maxWidth: 1440, margin: "0 auto" }}>
        <div
          style={{
            display: "flex",
            alignItems: "flex-end",
            justifyContent: "space-between",
            marginBottom: 44,
          }}
        >
          <div>
            <KineticReveal at={0.05} dur={0.45} y={12} blur={4}>
              <div
                style={{
                  fontFamily: A.mono,
                  fontSize: 14,
                  letterSpacing: "0.2em",
                  color: A.copper,
                  marginBottom: 10,
                }}
              >
                THE PROOF · 240 UNSEEN WORKSPACE REQUESTS
              </div>
            </KineticReveal>
            <KineticReveal at={0.14} dur={0.6} y={20} blur={10}>
              <div
                style={{
                  fontSize: vertical ? 46 : 64,
                  fontWeight: 700,
                  letterSpacing: "-0.045em",
                  color: A.inkIvory,
                  lineHeight: 1.04,
                }}
              >
                Beats models twice its size.
              </div>
            </KineticReveal>
          </div>

          {/* Animated +53.3 pts delta badge */}
          {!vertical ? (
            <div
              style={{
                opacity: badgeP,
                transform: `scale(${0.88 + badgeP * 0.12})`,
                padding: "14px 24px",
                borderRadius: 14,
                background: "rgba(198,131,103,0.14)",
                border: `1px solid ${A.borderWarm}`,
                textAlign: "right",
              }}
            >
              <div
                style={{
                  fontFamily: A.mono,
                  fontSize: 12,
                  letterSpacing: "0.16em",
                  color: A.copper,
                }}
              >
                GAIN OVER BASE 2B
              </div>
              <div
                style={{
                  fontSize: 34,
                  fontWeight: 700,
                  letterSpacing: "-0.04em",
                  color: A.inkIvory,
                }}
              >
                +53.3 pts
              </div>
            </div>
          ) : null}
        </div>

        {/* Precision benchmark bars */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 28,
            padding: "36px 40px",
            borderRadius: 22,
            background: "rgba(24,21,22,0.88)",
            border: `1px solid ${A.borderCard}`,
            boxShadow: "0 36px 100px rgba(0,0,0,0.65)",
          }}
        >
          {rows.map((r) => {
            const p = interpolate(frame, [s(r.at), s(r.at + 1.45)], [0, 1], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
              easing: easeOutExpo,
            });
            const pct = r.score * p;
            const isHero = r.tier === "hero";
            const isWarm = r.tier === "warm";

            return (
              <div key={r.name} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "baseline",
                    justifyContent: "space-between",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "baseline", gap: 14 }}>
                    <span
                      style={{
                        fontSize: 25,
                        fontWeight: isHero || isWarm ? 700 : 500,
                        color: isHero
                          ? A.inkIvory
                          : isWarm
                          ? A.inkPrimary
                          : A.inkMuted,
                      }}
                    >
                      {r.name}
                    </span>
                    <span style={{ fontSize: 16, color: A.inkDim }}>{r.meta}</span>
                  </div>
                  <div
                    style={{
                      fontFamily: A.mono,
                      fontSize: 28,
                      fontWeight: 700,
                      fontVariantNumeric: "tabular-nums",
                      color: isHero
                        ? A.inkIvory
                        : isWarm
                        ? A.copper
                        : A.inkMuted,
                    }}
                  >
                    {pct.toFixed(1)}%
                  </div>
                </div>

                <div
                  style={{
                    height: isHero || isWarm ? 16 : 10,
                    borderRadius: 999,
                    background: "rgba(255,255,255,0.06)",
                    overflow: "hidden",
                    position: "relative",
                  }}
                >
                  <div
                    style={{
                      height: "100%",
                      width: `${pct}%`,
                      borderRadius: 999,
                      background: isHero
                        ? `linear-gradient(90deg, ${A.copper} 0%, ${A.inkIvory} 100%)`
                        : isWarm
                        ? `linear-gradient(90deg, ${A.terracotta} 0%, ${A.copper} 100%)`
                        : r.tier === "mid"
                        ? "#6D6764"
                        : "#3F3B39",
                      boxShadow: isHero
                        ? "0 0 28px rgba(244,241,218,0.45)"
                        : isWarm
                        ? "0 0 20px rgba(198,131,103,0.35)"
                        : "none",
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            marginTop: 22,
            fontFamily: A.mono,
            fontSize: 13,
            letterSpacing: "0.14em",
            color: A.inkDim,
          }}
        >
          <span>54 WORKSPACE TOOLS + LIVE WEB SEARCH</span>
          <span>OPEN WEIGHTS ON HUGGING FACE · APACHE-2.0</span>
        </div>
      </div>
    </AbsoluteFill>
  );
}

// -----------------------------------------------------------------------------
// SCENE 8 (50.8s – 60.0s): CLIMAX SYNC + RAPID BEATS + ICONIC FINALE
// -----------------------------------------------------------------------------

function SceneClimaxFinale() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const vertical = useVertical();

  const endFade = interpolate(frame, [s(8.5), s(9.2)], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const finalScale = interpolate(frame, [s(5.6), s(9.2)], [1.05, 0.98], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Animated sync pulse progress for Beat 1
  const pulseX = interpolate(frame % s(1.4), [0, s(1.4)], [0, 100]);

  return (
    <AbsoluteFill
      style={{
        background: A.bgVoid,
        fontFamily: A.font,
        opacity: endFade,
      }}
    >
      {/* 50.8s – 53.6s: Share with your whole team + encrypted device constellation */}
      <Sequence from={0} durationInFrames={s(2.8)} layout="none">
        <AnamorphicStage x={50} y={50} intensity={1.15} horizon />
        <AbsoluteFill
          style={{
            alignItems: "center",
            justifyContent: "center",
            flexDirection: "column",
            gap: 28,
            padding: 64,
          }}
        >
          <KineticReveal at={0.05} dur={0.5} y={22} blur={10}>
            <div
              style={{
                fontSize: vertical ? 56 : 82,
                fontWeight: 700,
                letterSpacing: "-0.045em",
                color: A.inkIvory,
                textAlign: "center",
                lineHeight: 1.04,
              }}
            >
              Share with your whole team.
            </div>
          </KineticReveal>

          {/* Animated E2E sync nodes: Mac <-> iPad <-> iPhone */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 20,
              marginTop: 8,
            }}
          >
            {["Mac", "iPad", "iPhone"].map((dev, i) => {
              const dp = spring({
                frame: Math.max(0, frame - s(0.2 + i * 0.14)),
                fps,
                config: { damping: 16, stiffness: 150 },
              });
              return (
                <React.Fragment key={dev}>
                  <div
                    style={{
                      opacity: dp,
                      transform: `scale(${0.9 + dp * 0.1})`,
                      padding: "12px 26px",
                      borderRadius: 999,
                      background: "rgba(35,31,32,0.92)",
                      border: `1px solid ${A.borderWarm}`,
                      fontFamily: A.mono,
                      fontSize: 16,
                      letterSpacing: "0.12em",
                      color: A.inkIvory,
                      boxShadow: "0 12px 36px rgba(0,0,0,0.5)",
                    }}
                  >
                    {dev}
                  </div>
                  {i < 2 ? (
                    <div
                      style={{
                        width: 72,
                        height: 2,
                        background: "rgba(255,255,255,0.12)",
                        position: "relative",
                        overflow: "hidden",
                      }}
                    >
                      <div
                        style={{
                          position: "absolute",
                          top: -1,
                          left: `${pulseX - 30}%`,
                          width: "40%",
                          height: 4,
                          background: A.copper,
                          boxShadow: `0 0 12px ${A.copper}`,
                        }}
                      />
                    </div>
                  ) : null}
                </React.Fragment>
              );
            })}
          </div>

          <KineticReveal at={0.45} dur={0.5} y={12} blur={4}>
            <div style={{ fontSize: 23, color: A.inkMuted, textAlign: "center" }}>
              End-to-end encrypted sync. Zero paid cloud.
            </div>
          </KineticReveal>
        </AbsoluteFill>
      </Sequence>

      {/* 53.6s – 56.4s: 3 crisp symphonic title hits */}
      <Sequence from={s(2.8)} durationInFrames={s(0.95)} layout="none">
        <AbsoluteFill
          style={{
            background: A.bgVoid,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <AnamorphicStage x={50} y={50} intensity={0.9} />
          <div
            style={{
              fontSize: vertical ? 98 : 148,
              fontWeight: 700,
              letterSpacing: "-0.055em",
              color: A.inkIvory,
            }}
          >
            $0 / seat.
          </div>
        </AbsoluteFill>
      </Sequence>

      <Sequence from={s(3.75)} durationInFrames={s(0.95)} layout="none">
        <AbsoluteFill
          style={{
            background: A.bgVoid,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <AnamorphicStage x={50} y={50} intensity={1.0} />
          <div
            style={{
              fontSize: vertical ? 98 : 148,
              fontWeight: 700,
              letterSpacing: "-0.055em",
              color: A.inkPrimary,
            }}
          >
            $0 / token.
          </div>
        </AbsoluteFill>
      </Sequence>

      <Sequence from={s(4.7)} durationInFrames={s(0.95)} layout="none">
        <AbsoluteFill
          style={{
            background: A.bgVoid,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <AnamorphicStage x={50} y={50} intensity={1.15} horizon />
          <div
            style={{
              fontSize: vertical ? 86 : 132,
              fontFamily: A.serif,
              fontStyle: "italic",
              fontWeight: 400,
              color: A.copper,
            }}
          >
            Free &amp; open source.
          </div>
        </AbsoluteFill>
      </Sequence>

      {/* 56.45s – 60.0s: Final Anamorphic Eclipse Pull-Back — Hermione */}
      <Sequence from={s(5.65)} durationInFrames={s(3.55)} layout="none">
        <AnamorphicStage x={50} y={50} intensity={1.35} horizon />
        <AbsoluteFill
          style={{
            alignItems: "center",
            justifyContent: "center",
            flexDirection: "column",
            gap: 20,
            transform: `scale(${finalScale})`,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
            <Img
              src={staticFile("icon.png")}
              style={{
                width: vertical ? 84 : 102,
                height: vertical ? 84 : 102,
                borderRadius: 26,
                boxShadow:
                  "0 24px 70px rgba(0,0,0,0.8), 0 0 60px rgba(198,131,103,0.28)",
              }}
            />
            <div
              style={{
                fontSize: vertical ? 86 : 112,
                fontWeight: 700,
                letterSpacing: "-0.05em",
                color: A.inkIvory,
              }}
            >
              Hermione
            </div>
          </div>
          <div
            style={{
              fontFamily: A.mono,
              fontSize: 20,
              color: A.inkMuted,
              letterSpacing: "0.1em",
            }}
          >
            ansarbuilds.dev/p/hermione · Apache-2.0
          </div>
        </AbsoluteFill>
      </Sequence>
    </AbsoluteFill>
  );
}

// -----------------------------------------------------------------------------
// MASTER 60-SECOND 60FPS FILM
// -----------------------------------------------------------------------------

export const Launch = () => {
  return (
    <AbsoluteFill style={{ background: A.bgVoid }}>
      {/* Single unbroken 60s symphonic score */}
      <Audio src={staticFile("hollywood-score.wav")} volume={1} />

      <Sequence from={s(0)} durationInFrames={s(5.8)}>
        <SceneOpeningAxis />
      </Sequence>

      <Sequence from={s(5.8)} durationInFrames={s(6.8)}>
        <SceneSaaSTaxMachine />
      </Sequence>

      <Sequence from={s(12.6)} durationInFrames={s(5.0)}>
        <SceneRevealEclipse />
      </Sequence>

      <Sequence from={s(17.6)} durationInFrames={s(7.4)}>
        <SceneLiveCommandStage />
      </Sequence>

      <Sequence from={s(25.0)} durationInFrames={s(10.8)}>
        <SceneMacro3DUI />
      </Sequence>

      <Sequence from={s(35.8)} durationInFrames={s(7.4)}>
        <SceneOwnAI />
      </Sequence>

      <Sequence from={s(43.2)} durationInFrames={s(7.6)}>
        <SceneBenchmarks />
      </Sequence>

      <Sequence from={s(50.8)} durationInFrames={s(9.2)}>
        <SceneClimaxFinale />
      </Sequence>

      <CinemaFrame />
    </AbsoluteFill>
  );
};

export const Loop = () => (
  <AbsoluteFill style={{ background: A.bgVoid }}>
    <SceneMacro3DUI />
    <CinemaFrame />
  </AbsoluteFill>
);
