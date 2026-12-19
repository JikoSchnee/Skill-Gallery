// The only runtime import `anatomy3d.ts` takes from the 2D view is `faceHandles` (and two types).
// This is that function, kept in step with src/ui/render/anatomy.ts.
import { jawFn } from "./profile.ts";
import type { Vec } from "./geom.ts";

export interface Handle {
  id: "tongue" | "tip" | "jaw" | "lips" | "velum" | "larynx";
  pos: Vec;
  label: string;
}

export interface FaceView {
  handles: (model: any, f: any, a: any) => Handle[];
  X(p: Vec): number;
  Y(p: Vec): number;
  readonly pxPerCm: number;
}

export interface ViewFlags {
  pressure: boolean;
  particles: boolean;
  grid: boolean;
  calipers: boolean;
}

export function faceHandles(model: any, f: any, a: any): Handle[] {
  const t = model.tract;
  const J = jawFn(model, a);
  const lips = {
    x: (f.upperLip[6].x + f.lowerLip[6].x) / 2 + 0.15,
    y: (f.upperLip[6].y + f.lowerLip[6].y) / 2,
  };
  return [
    { id: "tongue", pos: f.tongueCenter, label: "Tongue body" },
    { id: "tip", pos: f.tip, label: "Tongue tip" },
    { id: "jaw", pos: J(7.5, 4.9), label: "Jaw" },
    { id: "lips", pos: lips, label: "Lips" },
    { id: "velum", pos: f.velum[Math.floor(f.velum.length / 2)], label: "Soft palate" },
    { id: "larynx", pos: { x: f.glottis.x + 1.2 * t.scale, y: f.glottis.y }, label: "Larynx" },
  ];
}
