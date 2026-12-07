// Masters ONE SINGLE UNBROKEN 60-second symphonic arc from film/public/hollywood-score-raw.mp3.
// Zero mid-track splices, zero uneven volume jumps — preserves the real natural dynamic arc:
//   0-16s: intimate quiet grand piano & sub-bass
//  16-32s: driving strings & rhythmic pulse entering organically
//  32-47s: soaring orchestral build
//  48-58s: massive natural orchestral climax
//  58-60s: smooth theatrical fade-out
import { spawnSync } from "node:child_process";
import path from "node:path";

const film = path.resolve(import.meta.dirname, "..");
const rawScore = path.join(film, "public/hollywood-score-raw.mp3");
const trimmedWav = path.join(film, "public/hollywood-continuous-trim.wav");
const masterWav = path.join(film, "public/hollywood-score.wav");

function ffmpeg(args) {
  const result = spawnSync("ffmpeg", ["-hide_banner", "-y", ...args], { encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || "ffmpeg failed");
  }
  return result.stderr ?? "";
}

function measured(stderr) {
  const start = stderr.lastIndexOf("{");
  const end = stderr.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error(`no loudnorm measurement\n${stderr.slice(-600)}`);
  return JSON.parse(stderr.slice(start, end + 1));
}

// Single continuous 0.00s -> 60.00s cut with gentle organic fade-in/out
ffmpeg([
  "-i",
  rawScore,
  "-af",
  "atrim=start=0:end=60,asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.35,afade=t=out:st=56.8:d=3.2",
  "-ar",
  "48000",
  "-ac",
  "2",
  trimmedWav,
]);

// Audiophile two-pass normalization preserving wide organic dynamic range (LRA=16)
const stats = measured(ffmpeg(["-i", trimmedWav, "-af", "loudnorm=I=-15:TP=-1.0:LRA=16:print_format=json", "-f", "null", "-"]));
const loudnorm = [
  "loudnorm=I=-15:TP=-1.0:LRA=16",
  `measured_I=${stats.input_i}`,
  `measured_TP=${stats.input_tp}`,
  `measured_LRA=${stats.input_lra}`,
  `measured_thresh=${stats.input_thresh}`,
  `offset=${stats.target_offset}`,
  "linear=true",
].join(":");

ffmpeg(["-i", trimmedWav, "-af", loudnorm, "-ar", "48000", "-ac", "2", masterWav]);
console.log(`hollywood-score.wav (unbroken 60s): ${stats.input_i} LUFS -> -15.0 LUFS`);
