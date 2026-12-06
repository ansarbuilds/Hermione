// Levels the voiceover and the music bed before Remotion mixes them.
// Voice lands at -16 LUFS. The bed lands at -28 LUFS, so speech stays in front
// even before the picture ducks it. Numbers come from a measure pass, not a guess.
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";

const film = path.resolve(import.meta.dirname, "..");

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

function normalize(input, output, integrated, pre = "") {
  const chain = [pre, `loudnorm=I=${integrated}:TP=-1.5:LRA=11:print_format=json`].filter(Boolean).join(",");
  const stats = measured(ffmpeg(["-i", input, "-af", chain, "-f", "null", "-"]));
  const loudnorm = [
    `loudnorm=I=${integrated}:TP=-1.5:LRA=11`,
    `measured_I=${stats.input_i}`,
    `measured_TP=${stats.input_tp}`,
    `measured_LRA=${stats.input_lra}`,
    `measured_thresh=${stats.input_thresh}`,
    `offset=${stats.target_offset}`,
    "linear=true",
  ].join(":");
  ffmpeg(["-i", input, "-af", [pre, loudnorm].filter(Boolean).join(","), "-ar", "48000", "-ac", "2", output]);
  console.log(path.basename(output), `${stats.input_i} LUFS -> ${integrated}`);
}

normalize(path.join(film, "public/vo/narration.mp3"), path.join(film, "public/vo/narration-mix.wav"), -16);

const bed = existsSync(path.join(film, "public/bed.mp3")) ? path.join(film, "public/bed.mp3") : path.join(film, "public/music.mp3");
normalize(bed, path.join(film, "public/bed-mix.wav"), -28, "highpass=f=120,lowpass=f=7000,atrim=0:48,asetpts=PTS-STARTPTS");
 