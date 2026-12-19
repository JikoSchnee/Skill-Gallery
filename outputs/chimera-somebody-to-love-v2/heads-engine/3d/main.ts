// Standalone harness for CHIMERA's original `anatomy3d.ts`.
//
// It feeds the 3D renderer the frames/articulators exported by the CLI and renders four heads into
// one 1600x600 strip (4 x 400x600) per video frame. No engine/wasm is needed: the geometry is
// already in frames/P*.json, and `model.frame()` only supplies the rest pose for the head shell.

import * as THREE from "three";
import { Anatomy3D } from "./vendor/ui/render/anatomy3d.ts";

const PARTS = [
  { id: "P1", body: "male", delay: 0.0, facing: 1 },
  { id: "P2", body: "female", delay: 0.013, facing: 1 },
  { id: "P3", body: "female", delay: 0.018, facing: 1 },
  { id: "P4", body: "male", delay: 0.023, facing: 1 },
] as const;

const BODY: Record<string, { k: number; ph: number; lw: number }> = {
  male: { k: 1.0, ph: 1.0, lw: 4.6 },
  female: { k: 0.9, ph: 0.88, lw: 4.4 },
  child: { k: 0.74, ph: 0.8, lw: 4.0 },
};

const W = 380;
const H = 430;
const SS = 2;
const RW = W * SS;
const RH = H * SS;
const NCANVAS = (W * PARTS.length) as number;
const VIEW = { pressure: false, particles: false, grid: false, calipers: false };

const ARTIC_KEYS = ["jaw", "tbX", "tbY", "ttX", "ttY", "ttCurl", "root", "lipAp", "lipProt", "lipWidth", "labiodental", "velum", "larynx", "epilarynx", "ventricular", "lateral", "dorsum"];

type Pt = { x: number; y: number };
const pt = (p: [number, number]): Pt => ({ x: p[0], y: p[1] });

function P(x: number, y: number, k: number, ph: number): Pt {
  const xx = x > 0.5 ? 0.5 + (x - 0.5) * 0.86 : x;
  const yy = y < 7 ? 7 - (7 - y) * ph : y;
  return { x: xx * k, y: yy * k };
}

/** `--frame` JSON (snake_case + compact grid) -> the HumanFrame the renderer expects. */
function toFrame(r: any, tip: Pt): any {
  const grid = r.grid.map((g: any) => {
    const inner = pt(g.i);
    const outer = pt(g.o);
    const d = Math.hypot(outer.x - inner.x, outer.y - inner.y);
    return { inner, outer, mid: { x: (inner.x + outer.x) / 2, y: (inner.y + outer.y) / 2 }, d, area: g.a, s: g.s, region: g.r, ray: d };
  });
  return {
    outer: r.outer.map(pt),
    inner: r.inner.map(pt),
    tongue: r.tongue.map(pt),
    velum: r.velum.map(pt),
    upperLip: r.upper_lip.map(pt),
    lowerLip: r.lower_lip.map(pt),
    upperTeeth: r.upper_teeth.map(pt),
    lowerTeeth: r.lower_teeth.map(pt),
    jawBone: r.jaw_bone.map(pt),
    epiglottis: r.epiglottis.map(pt),
    nasalCavity: r.nasal_cavity.map(pt),
    glottis: pt(r.glottis),
    tongueCenter: pt(r.tongue_center),
    tongueRadius: r.tongue_radius,
    grid,
    velumPort: r.velum_port,
    lipArea: r.lip_area,
    length: r.length,
    tip,
    teethS: 0,
    lipS: r.length,
    pharynxLength: 0,
    splitIndex: -1,
  };
}

function art(a: number[]): any {
  const o: any = {};
  ARTIC_KEYS.forEach((k, i) => (o[k] = a[i]));
  return o;
}

async function loadJson(url: string): Promise<any> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.json();
}

const canvas = document.getElementById("c") as HTMLCanvasElement;
canvas.width = NCANVAS * SS;
canvas.height = H * SS;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(NCANVAS * SS, H * SS, false);
// the palette's sRGB values go straight through, as in AnatomyView3D.tsx
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.setClearColor(0x000000, 1);
renderer.autoClear = false;

const out = document.createElement("canvas");
out.width = NCANVAS;
out.height = H;
const outCtx = out.getContext("2d")!;
outCtx.imageSmoothingEnabled = true;
outCtx.imageSmoothingQuality = "high";

interface Head {
  head: Anatomy3D;
  model: any;
  frames: any[];
  arts: any[];
  motion: number[][];
  target: THREE.Vector3;
  last: number;
}

const heads: Head[] = [];
let ready = false;

async function init(): Promise<void> {
  for (let i = 0; i < PARTS.length; i++) {
    const p = PARTS[i];
    const b = BODY[p.body];
    const raw = await loadJson(`../frames/${p.id}.json`);
    const restRaw = await loadJson(`../rest-${p.body}.json`);
    const artRaw = await loadJson(`../artic/${p.id}.json`);
    const motionRaw = await loadJson(`./motion/${p.id}.json`);
    const rest = toFrame(restRaw.frame, { x: 0, y: 0 });
    const model: any = {
      tract: {
        scale: b.k,
        P: (x: number, y: number) => P(x, y, b.k, b.ph),
      },
      bodyParams: { pharynx: b.ph, lipWidth: b.lw, scale: b.k },
      frame: () => rest,
      nodeS: () => new Float64Array(),
      branchS: () => 0,
    };
    const head = new Anatomy3D();
    head.facing = p.facing;
    head.centred = true;
    head.resize(RW, RH);
    const pose = head.poses(model);
    head.camera.position.copy(pose.target).add(pose.home.clone().sub(pose.target).multiplyScalar(0.88));
    head.camera.lookAt(pose.target);
    head.camera.updateMatrixWorld(true);

    const frames: any[] = new Array(raw.frames.length);
    for (let j = 0; j < raw.frames.length; j++) {
      const a = art(artRaw.frames[j]);
      frames[j] = toFrame(raw.frames[j], { x: a.ttX, y: a.ttY });
    }
    heads.push({ head, model, frames, arts: artRaw.frames.map(art), motion: motionRaw.frames, target: pose.target, last: 0 });
    console.log(p.id, p.body, frames.length, "frames");
  }
  ready = true;
  (window as any).__ready = true;
}

function draw(t: number): void {
  for (let i = 0; i < heads.length; i++) {
    const h = heads[i];
    const p = PARTS[i];
    const tp = Math.max(0, t - p.delay);
    const idx = Math.min(h.frames.length - 1, Math.max(0, Math.round(tp * 100)));
    const dt = Math.max(0.001, Math.min(0.1, t - h.last));
    h.last = t;
    // this part's own lyric/note events (see make_motion.py), not a shared metronome
    const mi = Math.min(h.motion.length - 1, Math.max(0, Math.round(tp * 100)));
    h.head.face.nod = h.motion[mi][0];
    h.head.face.tilt = h.motion[mi][1];
    h.head.update(h.model, h.frames[idx], h.arts[idx], null, VIEW as any, dt);
    renderer.setViewport(i * RW, 0, RW, RH);
    renderer.setScissor(i * RW, 0, RW, RH);
    renderer.setScissorTest(true);
    renderer.clear();
    renderer.render(h.head.scene, h.head.camera);
    outCtx.drawImage(canvas, i * RW, 0, RW, RH, i * W, 0, W, H);
  }
}

(window as any).renderAt = (t: number): string => {
  draw(t);
  return out.toDataURL("image/png");
};

(window as any).renderStill = (t: number): string => {
  draw(t);
  return out.toDataURL("image/png");
};

init().catch((e) => {
  console.error(e);
  const el = document.getElementById("err");
  if (el) el.textContent = String(e);
});
