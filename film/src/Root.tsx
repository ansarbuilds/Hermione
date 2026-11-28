import { Composition } from "remotion";
import { Launch, Loop, FPS, LAUNCH_SECONDS, LOOP_SECONDS } from "./Launch";
import "./fonts";

export const Root = () => (
  <>
    <Composition id="HermioneLaunch" component={Launch} durationInFrames={LAUNCH_SECONDS * FPS} fps={FPS} width={1920} height={1080} />
    <Composition id="HermioneVertical" component={Launch} durationInFrames={LAUNCH_SECONDS * FPS} fps={FPS} width={1080} height={1920} />
    <Composition id="HermioneLoop" component={Loop} durationInFrames={LOOP_SECONDS * FPS} fps={FPS} width={1920} height={1200} />
  </>
);
