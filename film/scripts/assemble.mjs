// Turns each recorded screencast (film/footage/<clip>/frames.json + JPEGs)
// into a constant 60 fps H.264 clip in film/public/clips, holding each frame
// for as long as it was on screen.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const film = path.resolve(import.meta.dirname, "..");
const footage = path.join(film, "footage");
for (const clip of readdirSync(footage)) {
  const dir = path.join(footage, clip);
  const index = path.join(dir, "frames.json");
  if (!existsSync(index)) continue;
  const frames = JSON.parse(readFileSync(index, "utf8"));
  const lines = [];
  frames.forEach((frame, i) => {
    const next = frames[i + 1]?.t ?? frame.t + 0.9;
    lines.push(`file '${frame.file}'`, `duration ${Math.max(1 / 60, next - frame.t).toFixed(4)}`);
  });
  lines.push(`file '${frames.at(-1).file}'`);
  writeFileSync(path.join(dir, "list.txt"), lines.join("\n"));
  const out = path.join(film, "public/clips", `${clip}.mp4`);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", "list.txt", "-vf", "scale=2400:1500:flags=lanczos,fps=60,format=yuv420p", "-c:v", "libx264", "-preset", "slow", "-crf", "15", "-movflags", "+faststart", out], { cwd: dir });
  console.log(clip, (frames.at(-1).t - frames[0].t + 0.9).toFixed(1) + "s");
}
