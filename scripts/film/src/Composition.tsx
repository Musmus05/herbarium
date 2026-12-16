import { example } from "./example";
import { type CSSProperties, type ReactNode } from "react";
import {
  AbsoluteFill,
  CanvasImage,
  Easing,
  Img,
  interpolate,
  Sequence,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { ArrowUp, Check, Plug, Sprout } from "lucide-react";
import "@fontsource-variable/hanken-grotesk";
import "@fontsource-variable/source-serif-4";
import "@fontsource-variable/source-serif-4/wght-italic.css";

type Language = { fr: boolean };
const paper = "#f7f8f2";
const board = "#e9ece2";
const fern = "#1e3a2b";
const serif = '"Source Serif 4 Variable", Georgia, serif';
const coral = "#ffb398";
const ease = Easing.bezier(0.64, 0, 0.24, 1);
const tween = (t: number, a: number, b: number) =>
  interpolate(t, [a, b], [0, 1], { easing: ease, extrapolateLeft: "clamp", extrapolateRight: "clamp" });
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const at = (left: number, top: number): CSSProperties => ({ position: "absolute", left, top });
function useSeconds() {
  const { fps } = useVideoConfig();
  return useCurrentFrame() / fps;
}

// Keep the original three pixels per CSS pixel right through the camera move.
function Shot({ fr, name, style }: Language & { name: string; style?: CSSProperties }) {
  return (
    <Img
      src={staticFile((fr ? "fr-" : "en-") + name + ".png")}
      style={{ ...at(0, 0), width: 1120, height: 1000, ...style }}
    />
  );
}
function Crop({
  fr,
  name,
  x,
  y,
  w,
  h,
  scale,
  left,
  top,
}: Language & {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  scale: number;
  left: number;
  top: number;
}) {
  return (
    <div
      style={{
        ...at(left, top),
        width: w,
        height: h,
        scale,
        transformOrigin: "top left",
        overflow: "hidden",
      }}
    >
      <Shot fr={fr} name={name} style={at(-x, -y)} />
    </div>
  );
}

function Forest() {
  return (
    <CanvasImage
      src={staticFile("forest.webp")}
      width={1600}
      height={1458}
      style={{
        ...at(0, -85),
        width: 1600,
        height: 1458,
        maskImage: "linear-gradient(transparent 35%,black 60%)",
      }}
    />
  );
}

// These are actual stroke passes from the application's WebGL recorder in Edge.
function Plant({ progress }: { progress: number }) {
  const frame = Math.min(23, Math.max(0, progress * 23));
  const index = Math.floor(frame);
  return (
    <div style={{ ...at(0, -4), width: 540, height: 600 }}>
      <Img src={staticFile("flower" + index + ".webp")} style={{ ...at(0, 0), width: 540, height: 600 }} />
      {index < 23 && (
        <Img
          src={staticFile("flower" + (index + 1) + ".webp")}
          style={{ ...at(0, 0), width: 540, height: 600, opacity: frame - index }}
        />
      )}
    </div>
  );
}

function Plate({ fr, progress, style }: Language & { progress: number; style: CSSProperties }) {
  return (
    <div
      style={{
        ...at(0, 0),
        width: 540,
        height: 820,
        background: paper,
        border: "1px solid #929989",
        boxShadow: "0 16px 42px -10px #091c1880",
        ...style,
      }}
    >
      <Plant progress={progress} />
      <Crop fr={fr} name="history" x={777} y={632} w={286} h={120} scale={1.68} left={29} top={585} />
    </div>
  );
}
function Cover({ fr, closing = false }: Language & { closing?: boolean }) {
  const t = useSeconds();
  const open = closing ? tween(t, 0, 0.95) : 1;
  const slide = closing ? 0 : tween(t, 2.55, 3);
  const fan = closing ? open : 1 + 0.26 * Math.sin((Math.PI * t) / 3);
  return (
    <AbsoluteFill style={{ backgroundColor: fern, color: paper }}>
      <Forest />
      <div
        style={{
          ...at(99, 202),
          translate: -560 * (1 - open) - 230 * slide + "px 0",
          opacity: open * (1 - slide),
        }}
      >
        <div
          style={{ fontFamily: serif, fontSize: 130, letterSpacing: -7, fontWeight: 550, lineHeight: 1.15 }}
        >
          Herbarium
        </div>
        <div style={{ height: 3, width: 114, background: coral, margin: "42px 0 35px" }} />
        <div style={{ fontFamily: serif, fontSize: 66, lineHeight: 1.12, letterSpacing: -2 }}>
          {fr ? "Une plante pour" : "One plant for"}
          <br />
          <i style={{ color: coral }}>{fr ? "chaque candidature." : "every application."}</i>
        </div>
        <div style={{ marginTop: 40, fontSize: 30, color: "#d1dfcc" }}>
          {fr ? "Candidatures fictives" : "Sample applications"}
        </div>
      </div>
      <div
        style={{
          ...at(904 + 480 * slide, 82),
          width: 540,
          height: 820,
          rotate: 4 * open + 12 * slide + "deg",
          scale: 1 - 0.06 * slide + (closing ? 0 : 0.045 * tween(t, 0, 2.7)),
        }}
      >
        {[-1, 1].map((side) => (
          <div
            key={side}
            style={{
              ...at(side * 44 * fan, 12),
              width: 540,
              height: 820,
              background: side === 1 ? "#c7cdbb" : "#efe8d3",
              boxShadow: "0 12px 28px #11201444",
              rotate: side * 8 * fan + "deg",
            }}
          />
        ))}
        <Plate fr={fr} progress={1} style={{}} />
        <div
          style={{
            ...at(174, -28),
            width: 182,
            height: 47,
            rotate: "-6deg",
            background: "#dac89fbd",
            boxShadow: "0 1px 3px #0001",
          }}
        />
      </div>
    </AbsoluteFill>
  );
}

type Stop = [number, number, number];

// The cursor tip and menu hit test use the same unscaled screenshot coordinates.
function pointerAt(t: number, points: Stop[]) {
  const a = points.map((p) => p[0]);
  const coord = (axis: 1 | 2) =>
    interpolate(
      t,
      a,
      points.map((p) => p[axis]),
      { easing: ease, extrapolateLeft: "clamp", extrapolateRight: "clamp" },
    );
  return {
    points,
    x: coord(1),
    y: coord(2),
    opacity: tween(t, a[0], a[0] + 0.22) * (1 - tween(t, a[a.length - 1], a[a.length - 1] + 0.3)),
  };
}

type Cursor = ReturnType<typeof pointerAt>;
function Pointer({ cursor, t, clicks, zoom }: { cursor: Cursor; t: number; clicks: number[]; zoom: number }) {
  const age = Math.min(...clicks.filter((c) => c <= t).map((c) => t - c));
  const origin = age < 0.32 ? pointerAt(t - age, cursor.points) : null;
  const size = age < 0.24 ? 1 - 0.22 * Math.sin((age * Math.PI) / 0.24) : 1;
  return (
    <div
      style={{
        ...at(cursor.x, cursor.y),
        scale: 1 / zoom,
        transformOrigin: "0 0",
        opacity: cursor.opacity,
      }}
    >
      {origin && (
        <div
          style={{
            ...at((origin.x - cursor.x) * zoom - 51, (origin.y - cursor.y) * zoom - 51),
            boxSizing: "border-box",
            width: 102,
            height: 102,
            border: "5px solid #d79132",
            borderRadius: "50%",
            scale: 0.2 + age * 2,
            opacity: 1 - age / 0.32,
          }}
        />
      )}
      <svg
        width="54"
        height="62"
        viewBox="0 0 54 62"
        style={{
          ...at(-6, -5),
          filter: "drop-shadow(0 3px 4px #0005)",
          scale: size,
          transformOrigin: "6px 5px",
        }}
      >
        <path
          d="M6 5 L47 34 L29 35 L39 54 L29 59 L19 39 L6 52 Z"
          stroke="white"
          fill="#192d23"
          strokeWidth="4"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

const rowHeight = 29;
const menuPadding = 4;
const menuBorder = 1;
function Menu({
  x,
  y,
  options,
  selected,
  cursor,
  width,
}: {
  x: number;
  y: number;
  options: string[];
  selected: number;
  cursor: Cursor;
  width: number;
}) {
  const inset = menuBorder + menuPadding;
  const row = Math.floor((cursor.y - y - inset) / rowHeight);
  const hover = cursor.x >= x + inset && cursor.x < x + inset + width ? row : -1;
  return (
    <div
      style={{
        ...at(x, y),
        boxSizing: "content-box",
        width,
        background: paper,
        padding: menuPadding,
        borderRadius: 6,
        boxShadow: "0 4px 18px #17211533",
        border: menuBorder + "px solid #aeb4a1",
        fontSize: 15,
      }}
    >
      {options.map((label, i) => (
        <div
          key={label}
          style={{
            height: rowHeight,
            display: "flex",
            alignItems: "center",
            gap: 6,
            paddingLeft: 6,
            borderRadius: 3,
            color: hover === i ? paper : fern,
            background: hover === i ? fern : "transparent",
          }}
        >
          <Check size={15} opacity={i === selected ? 1 : 0} />
          {label}
        </div>
      ))}
    </div>
  );
}

function Camera({ x, y, zoom, children }: { x: number; y: number; zoom: number; children: ReactNode }) {
  return (
    <div
      style={{ ...at(-x * zoom, -y * zoom), width: 1120, height: 1000, transformOrigin: "0 0", scale: zoom }}
    >
      {children}
    </div>
  );
}

function NewRecord({ fr }: Language) {
  const t = useSeconds() - 0.4;
  const cv = tween(t, 3.8, 4.75);
  const wide = tween(t, 6.65, 7.65);
  const zoom = mix(mix(2.07, 2.26, cv), 1600 / 1120, wide);
  const typed = Math.max(0, Math.min(1, t < 1.6 ? (t - 0.32) / 1.14 : (t - 1.72) / 1.14));
  const left = t < 1.6 ? 40 : 400;
  const lang = fr ? "fr" : "en";
  const count = Math.floor(typed * (t < 1.6 ? example.company.length : example.role[lang].length));
  const current = t < 1.6 ? "company" : t < 3.48 ? "role" : t < 6.02 ? "abroad" : "saved";
  const cursor = pointerAt(t, [
    [2.55, 510, 271],
    [3.4, 110, 334],
    [3.75, 110, 334],
    [4.88, 698, 473],
    [5.16, 698, 473],
    [5.77, 690, 568.5],
    [6.22, 690, 568.5],
    [6.64, 676, 609],
    [7.28, 680, 610],
    [8.29, 175, 750],
    [8.58, 175, 750],
  ]);
  return (
    <AbsoluteFill
      style={{ background: board, translate: "0px " + (1 - tween(t, -0.42, 0.18)) * 1000 + "px" }}
    >
      <Camera x={mix(409 * cv, 0, wide)} y={mix(10 + 299 * cv, 112, wide)} zoom={zoom}>
        <Shot name={current} fr={fr} />
        {t < 3.12 && (
          <Img
            src={staticFile((fr ? "fr-" : "en-") + current + count + ".png")}
            style={{ ...at(left, 215), width: 328, height: 40 }}
          />
        )}
        {t >= 4.98 && t < 6.02 && (
          <Menu
            width={200}
            x={520}
            y={491}
            options={[fr ? "Aucun" : "None", ...example.cvs[lang]]}
            selected={1}
            cursor={cursor}
          />
        )}
        <Pointer cursor={cursor} t={t} zoom={zoom} clicks={[3.48, 4.98, 6.02, 8.48]} />
      </Camera>
    </AbsoluteFill>
  );
}

function Overview({ fr }: Language) {
  const t = useSeconds() - 0.4;
  const focus = tween(t, 1.28, 2.48);
  const zoom = mix(1600 / 1120, 2.8, focus);
  const highlight = tween(t, 2.36, 3.25);
  const cursor = pointerAt(t, [
    [3.25, 492, 468],
    [4.32, 82, 380],
    [4.64, 82, 380],
  ]);
  return (
    <AbsoluteFill style={{ background: board, translate: "0 " + 1000 * (1 - tween(t, -0.35, 0.27)) + "px" }}>
      <Camera x={5 * focus} y={276 * focus} zoom={zoom}>
        <Shot fr={fr} name="overview" />
        <div
          style={{
            ...at(33, 355),
            height: 45,
            width: 510 * highlight,
            background: "#efbb504c",
            mixBlendMode: "multiply",
            rotate: "-.5deg",
            clipPath: "polygon(0 4%,100% 0,99% 95%,1% 100%)",
          }}
        />
        <Pointer cursor={cursor} t={t} zoom={zoom} clicks={[4.49]} />
      </Camera>
    </AbsoluteFill>
  );
}

function statusLabels(fr: boolean) {
  return fr
    ? ["À postuler", "Envoyée", "Relancée", "Entretien", "Offre", "Refus", "Sans réponse", "Abandonnée"]
    : ["To apply", "Sent", "Followed up", "Interview", "Offer", "Rejected", "No answer", "Withdrawn"];
}

function FollowUp({ fr }: Language) {
  const t = useSeconds() - 0.2;
  const zoom = 2.84;
  const cursor = pointerAt(t, [
    [0, 304, 285],
    [0.94, 104, 213],
    [1.56, 104, 213],
    [2.12, 178, 309.5],
    [2.53, 178, 309.5],
    [2.91, 212, 329],
  ]);
  return (
    <AbsoluteFill style={{ background: board, opacity: tween(t, -0.25, 0.04) }}>
      <Camera x={0} y={19 + 137 * (tween(t, 1.1, 1.56) - tween(t, 2.38, 2.9))} zoom={zoom}>
        <Shot fr={fr} name={t < 2.34 ? "sent" : "follow"} />
        {t >= 1.08 && t < 2.34 && (
          <Menu x={40} y={232} width={180} options={statusLabels(fr)} selected={1} cursor={cursor} />
        )}
        <Pointer cursor={cursor} t={t} zoom={zoom} clicks={[1.08, 2.34]} />
      </Camera>
    </AbsoluteFill>
  );
}
function Agent({ fr }: Language) {
  const t = useSeconds() - 0.4;
  const content = fr
    ? "Suncor me propose un entretien à Ottawa. Mets à jour ma candidature."
    : "I got an interview with Suncor in Ottawa. Update my application.";
  const progress = Math.min(1, Math.max(0, (t - 0.48) / 2.32));
  const submit = tween(t, 3.54, 4);
  const cursor = pointerAt(t, [
    [2.71, 1117, 690],
    [3.43, 1385, 530],
    [3.68, 1385, 530],
  ]);
  return (
    <AbsoluteFill
      style={{ background: fern, color: paper, translate: (1 - tween(t, -0.42, 0.25)) * 1600 + "px 0" }}
    >
      <Forest />
      <div style={{ ...at(148, 130), width: 1304, translate: "0 " + -64 * submit + "px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 20, fontSize: 36, color: "#d7e1d0" }}>
          <Plug size={40} />
          {fr ? "Exemple avec Claude" : "Example with Claude"} &nbsp; / &nbsp; Herbarium MCP
        </div>
        <div
          style={{
            margin: "26px 0 52px",
            fontFamily: serif,
            fontSize: 75,
            lineHeight: 1.13,
            letterSpacing: -2,
          }}
        >
          {fr ? "Un entretien décroché ?" : "Got an interview?"}
        </div>
        <div
          style={{
            position: "relative",
            background: paper,
            color: fern,
            borderRadius: 8,
            padding: "44px 124px 44px 52px",
            fontSize: 50,
            lineHeight: 1.26,
            height: 170,
            boxSizing: "content-box",
          }}
        >
          {content.slice(0, Math.floor(progress * content.length))}
          {submit === 0 && <span style={{ borderRight: "3px solid " + fern }} />}
          <div
            style={{
              ...at(1197, 152),
              width: 80,
              height: 80,
              borderRadius: 50,
              display: "grid",
              placeItems: "center",
              background: fern,
              color: paper,
              scale: 1 - 0.18 * Math.sin(Math.PI * submit),
            }}
          >
            {submit > 0.6 ? <Check size={42} /> : <ArrowUp size={42} />}
          </div>
        </div>
        <div
          style={{
            opacity: submit,
            display: "flex",
            alignItems: "center",
            gap: 18,
            fontSize: 43,
            marginTop: 42,
            translate: "0 " + 25 * (1 - submit) + "px",
          }}
        >
          <Sprout size={48} color={coral} />
          {fr ? "Fiche n° 018 mise à jour par Claude." : "Record no. 018 updated by Claude."}
        </div>
      </div>
      <Pointer cursor={cursor} t={t} zoom={1} clicks={[3.54]} />
    </AbsoluteFill>
  );
}

function Result({ fr }: Language) {
  const t = useSeconds() - 0.4;
  const enter = tween(t, -0.48, 0.38);
  const growth = Math.min(1, Math.max(0, (t - 0.15) / 2.8));
  const last = tween(t, 1.53, 2.2);
  return (
    <AbsoluteFill style={{ background: board, translate: "0 " + (1 - enter) * 1000 + "px" }}>
      <div style={{ ...at(0, 0), translate: (1 - enter) * -260 + "px 0" }}>
        <Crop fr={fr} name="history" x={26} y={71} w={336} h={174} scale={2.35} left={66} top={61} />
        <div style={{ ...at(100, 489), width: 714, height: 2, background: "#b6bcae" }} />
        <Crop fr={fr} name="history" x={22} y={467} w={317} h={163} scale={2.49} left={57} top={535} />
        <div style={{ ...at(66, 843), height: 85, width: 800, background: board, opacity: 1 - last }} />
        <div
          style={{
            ...at(fr ? 327 : 350, 900),
            height: 6,
            width: 174 * tween(t, 2.4, 3.15),
            background: "#c48328",
            rotate: "-1deg",
            borderRadius: "70%",
          }}
        />
      </div>
      <Plate
        fr={fr}
        progress={growth}
        style={{ ...at(904 + 230 * (1 - enter), 82), rotate: (1 - enter) * 6 + "deg" }}
      />
    </AbsoluteFill>
  );
}

function Applications({ fr }: Language) {
  const t = useSeconds() - 0.4;
  const scan = tween(t, 0.7, 2.1);
  const filter = tween(t, 3.05, 4.05);
  const result = tween(t, 6.05, 6.98);
  const zoom = mix(mix(mix(1600 / 1120, 1.8, scan), 2.44, filter), 1.8, result);
  const view = t < 5.24 ? "list" : t < 6.02 ? "selected" : "interviews";
  const cursor = pointerAt(t, [
    [3.1, 625, 331],
    [4.12, 978, 146],
    [4.34, 978, 146],
    [5.09, 948, 300.5],
    [5.35, 948, 300.5],
    [5.92, 1045, 145],
    [6.17, 1045, 145],
  ]);
  return (
    <AbsoluteFill style={{ background: board, translate: (1 - tween(t, -0.4, 0.33)) * 1600 + "px 0" }}>
      <Camera x={mix(462 * filter, 0, result)} y={mix(mix(167 * scan, 87, filter), 108, result)} zoom={zoom}>
        <Shot fr={fr} name={view} />
        {t >= 4.22 && t < 5.24 && (
          <Menu
            x={804}
            y={165}
            width={185}
            options={[fr ? "Tous les statuts" : "All statuses", ...statusLabels(fr)]}
            selected={0}
            cursor={cursor}
          />
        )}
        {t >= 6.8 && (
          <div
            style={{
              ...at(38, 204),
              height: 3,
              width: tween(t, 6.8, 7.37) * (fr ? 100 : 92),
              background: "#b27c29",
              borderRadius: "70%",
            }}
          />
        )}
        <Pointer cursor={cursor} t={t} zoom={zoom} clicks={[4.22, 5.24, 6.02]} />
      </Camera>
    </AbsoluteFill>
  );
}

export function Film({ fr }: Language) {
  const { fps } = useVideoConfig();
  return (
    <AbsoluteFill style={{ backgroundColor: fern, fontFamily: "Hanken Grotesk Variable", color: fern }}>
      <Sequence name="Couverture" durationInFrames={3.2 * fps}>
        <Cover fr={fr} />
      </Sequence>
      <Sequence name="Saisie" from={2.6 * fps} durationInFrames={9.7 * fps}>
        <NewRecord fr={fr} />
      </Sequence>
      <Sequence name="Relances" from={11.6 * fps} durationInFrames={5.5 * fps}>
        <Overview fr={fr} />
      </Sequence>
      <Sequence name="Statut" from={16.8 * fps} durationInFrames={4.5 * fps}>
        <FollowUp fr={fr} />
      </Sequence>
      <Sequence name="Claude" from={20.6 * fps} durationInFrames={5.8 * fps}>
        <Agent fr={fr} />
      </Sequence>
      <Sequence name="Floraison" from={25.6 * fps} durationInFrames={5.8 * fps}>
        <Result fr={fr} />
      </Sequence>
      <Sequence name="Candidatures" from={30.6 * fps} durationInFrames={9.4 * fps}>
        <Applications fr={fr} />
      </Sequence>
      <Sequence name="Boucle" from={40 * fps} durationInFrames={3 * fps}>
        <Cover closing fr={fr} />
      </Sequence>
    </AbsoluteFill>
  );
}
