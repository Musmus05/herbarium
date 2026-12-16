import { Composition } from "remotion";
import { Film } from "./Composition";

export const RemotionRoot = () => (
  <>
    <Composition
      id="HerbariumFR"
      component={Film}
      width={1600}
      height={1000}
      fps={30}
      durationInFrames={1290}
      defaultProps={{ fr: true }}
    />
    <Composition
      id="HerbariumEN"
      component={Film}
      width={1600}
      height={1000}
      fps={30}
      durationInFrames={1290}
      defaultProps={{ fr: false }}
    />
  </>
);
