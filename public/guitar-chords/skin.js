// 手部皮肤：默认肤色，以及参考图里那只「被缝起来的手」——
// 肉色皮肤、手腕一圈离散缝线、手背几道带横缝的长疤痕、手指上零星缝线、暗红褐色指甲。
// 手模型的两只手共用同一份材质（拨弦手是原场景的克隆），所以改一处即可同时生效。
import * as THREE from 'three';

export const SKINS = {
  default: {
    label: '默认',
    saturation: 1, tint: [1, 1, 1], scar: 0,
    nail: 0x101010, nailRoughness: .32,
  },
  thing: {
    label: 'Thing',
    // 保留肉色但略去饱和、略提亮，接近参考图里那种蜡质的苍白。
    saturation: .8, tint: [1.06, 1.04, 1.03], scar: 1,
    nail: 0x4c201c, nailRoughness: .34,
  },
};

// 以下坐标都是绑定姿态下的模型坐标：长轴沿 Y（腕部 y=0，指尖 y≈22.7），
// 手背朝 -Z，拇指在 -X 一侧。数值由几何统计和骨骼位置推出。
const WRIST = { y: 1.2, center: [0, .1], radius: [3.8, 2.55], stitches: 14 };

// 手背的长疤痕：每条 4 个点连成折线，x/y 为手背平面坐标。
const SCARS = [
  { pts: [[1.4, 6.0], [-0.6, 7.6], [-3.2, 8.3], [-5.6, 7.2]], stitches: 9 },
  { pts: [[-4.2, 10.0], [-2.7, 8.8], [-1.7, 7.2], [-1.2, 5.4]], stitches: 7 },
  { pts: [[-0.7, 10.0], [0.5, 9.1], [1.3, 7.9], [1.6, 6.5]], stitches: 5 },
];
const SCAR_WIDTH = .13;      // 伤口线半宽
const SCAR_STITCH = .44;     // 横跨伤口的缝线半长

// 手指上的零星短缝线（各 2 个端点）。
const MARKS = [
  [[-6.5, 13.2], [-6.35, 14.3]],
  [[-5.1, 13.3], [-4.95, 14.4]],
  [[0.3, 14.4], [0.45, 15.5]],
  [[2.6, 12.6], [2.75, 13.6]],
];
const MARK_WIDTH = .1;

function patch(material, uniforms) {
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBind;\nvarying vec3 vBindN;')
      // 用绑定姿态的顶点坐标和法线，动画与镜像都不会影响疤痕位置。
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBind = position;\nvBindN = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vBind;
varying vec3 vBindN;
uniform float uSaturation; uniform vec3 uTint; uniform float uScar;
uniform vec2 uWristCenter; uniform vec2 uWristRadius; uniform float uWristY; uniform float uWristCount;
uniform vec2 uScarPts[12]; uniform vec3 uScarMeta[3];
uniform vec2 uMark[8]; uniform float uMarkWidth;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
{
  float luma = dot(diffuseColor.rgb, vec3(.299, .587, .114));
  diffuseColor.rgb = mix(vec3(luma), diffuseColor.rgb, uSaturation) * uTint;
  if (uScar > .001) {
    float ink = 0.;
    float halo = 0.;
    // 手腕一圈：只有离散的短缝线，没有连起来的伤口线。
    {
      vec2 q = (vBind.xz - uWristCenter) / uWristRadius;
      float seg = fract(atan(q.y, q.x) / 6.2831853 * uWristCount);
      float dy = abs(vBind.y - uWristY);
      ink = max(ink, (1. - smoothstep(.035, .07, abs(seg - .5))) * (1. - smoothstep(.4, .55, dy)));
    }
    // 手背与手指的疤痕只画在手背一侧。
    float dorsal = smoothstep(.2, .6, -normalize(vBindN).z);
    vec2 p = vBind.xy;
    float back = 0., backHalo = 0.;
    for (int s = 0; s < 3; s++) {
      float best = 1e5, along = 0., acc = 0.;
      for (int k = 0; k < 3; k++) {
        vec2 a = uScarPts[s * 4 + k], b = uScarPts[s * 4 + k + 1];
        vec2 ab = b - a;
        float t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-5), 0., 1.);
        float d = length(p - a - ab * t);
        if (d < best) { best = d; along = acc + t * length(ab); }
        acc += length(ab);
      }
      float seg = fract(along / max(acc, 1e-5) * uScarMeta[s].x);
      float wound = 1. - smoothstep(uScarMeta[s].y * .6, uScarMeta[s].y, best);
      float thread = (1. - smoothstep(.05, .10, abs(seg - .5))) * (1. - smoothstep(uScarMeta[s].z, uScarMeta[s].z + .22, best));
      back = max(back, max(wound * .9, thread));
      backHalo = max(backHalo, 1. - smoothstep(uScarMeta[s].y, uScarMeta[s].y + .9, best));
    }
    for (int m = 0; m < 4; m++) {
      vec2 a = uMark[m * 2], b = uMark[m * 2 + 1];
      vec2 ab = b - a;
      float t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-5), 0., 1.);
      back = max(back, 1. - smoothstep(uMarkWidth * .6, uMarkWidth, length(p - a - ab * t)));
    }
    ink = max(ink, back * dorsal);
    halo = backHalo * dorsal;
    vec3 base = diffuseColor.rgb;
    base = mix(base, base * vec3(.74, .56, .55), halo * .55);
    base = mix(base, vec3(.105, .07, .07), ink);
    diffuseColor.rgb = mix(diffuseColor.rgb, base, uScar);
  }
}`);
  };
  material.customProgramCacheKey = () => 'hand-skin-v2';
  material.needsUpdate = true;
}

export function makeSkin(source) {
  const handMesh = source.getObjectByName('Hand');
  const nailsMesh = source.getObjectByName('Nails');
  const scarPts = [];
  for (const scar of SCARS) for (const [x, y] of scar.pts) scarPts.push(new THREE.Vector2(x, y));
  const scarMeta = SCARS.map(scar => new THREE.Vector3(scar.stitches, SCAR_WIDTH, SCAR_STITCH));
  const marks = [];
  for (const [[ax, ay], [bx, by]] of MARKS) marks.push(new THREE.Vector2(ax, ay), new THREE.Vector2(bx, by));
  const uniforms = {
    uSaturation: { value: 1 },
    uTint: { value: new THREE.Vector3(1, 1, 1) },
    uScar: { value: 0 },
    uWristCenter: { value: new THREE.Vector2(...WRIST.center) },
    uWristRadius: { value: new THREE.Vector2(...WRIST.radius) },
    uWristY: { value: WRIST.y },
    uWristCount: { value: WRIST.stitches },
    uScarPts: { value: scarPts },
    uScarMeta: { value: scarMeta },
    uMark: { value: marks },
    uMarkWidth: { value: MARK_WIDTH },
  };
  patch(handMesh.material, uniforms);

  // 指甲：默认是深色甲油，Thing 皮肤换成暗红褐色。
  const polish = nailsMesh.material.clone();
  polish.map = null;
  polish.vertexColors = false;
  nailsMesh.material = polish;

  const value = { saturation: 1, tint: new THREE.Vector3(1, 1, 1), scar: 0, nail: new THREE.Color(SKINS.default.nail), nailRoughness: SKINS.default.nailRoughness };
  const target = { saturation: 1, tint: new THREE.Vector3(1, 1, 1), scar: 0, nail: new THREE.Color(SKINS.default.nail), nailRoughness: SKINS.default.nailRoughness };
  let current = 'default';

  return {
    get current() { return current; },
    set(name) {
      const skin = SKINS[name];
      if (!skin) return;
      current = name;
      target.saturation = skin.saturation;
      target.tint.fromArray(skin.tint);
      target.scar = skin.scar;
      target.nail.setHex(skin.nail);
      target.nailRoughness = skin.nailRoughness;
    },
    // 切换时做约 0.45 秒的渐变，避免肤色突然跳变。
    update(dt) {
      const k = Math.min(1, dt / .45);
      value.saturation += (target.saturation - value.saturation) * k;
      value.tint.lerp(target.tint, k);
      value.scar += (target.scar - value.scar) * k;
      value.nail.lerp(target.nail, k);
      value.nailRoughness += (target.nailRoughness - value.nailRoughness) * k;
      uniforms.uSaturation.value = value.saturation;
      uniforms.uTint.value.copy(value.tint);
      uniforms.uScar.value = value.scar;
      polish.color.copy(value.nail);
      polish.roughness = value.nailRoughness;
    },
    // 调试用：跳过渐变立刻套上。
    snap(name) {
      this.set(name);
      for (let i = 0; i < 40; i++) this.update(1);
    },
  };
}
