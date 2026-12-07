// 运镜导演：按卡农的拍点切镜，每镜给出机位、焦点、景深和转场强度。
import * as THREE from 'three';
import { beat, TOTAL_BEATS } from './canon.js';

const ease = {
  linear: t => t,
  inOut: t => t * t * (3 - 2 * t),
  out: t => 1 - (1 - t) ** 3,
  in: t => t ** 3,
};
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
export { TOTAL_BEATS };
export const LOOP_SECONDS = TOTAL_BEATS * beat;
// 手持微抖：频率取循环时长的整数分之一圈，保证首尾相位完全一致，循环时不会跳。
const wobble = (t, seed, cycles) => {
  const phase = 2 * Math.PI * t / LOOP_SECONDS;
  return Math.sin(phase * cycles[0] + seed) * .5
    + Math.sin(phase * cycles[1] + seed * 1.7) * .3
    + Math.sin(phase * cycles[2] + seed * 2.9) * .2;
};
const clamp01 = value => Math.max(0, Math.min(1, value));
const ramp = (from, to, value) => { const t = clamp01((value - from) / (to - from)); return t * t * (3 - 2 * t); };

export function makeDirector({ camera, anchors }) {
  const { pick, fret, nut, bridge, body, center, fretHand, pickHand } = anchors;
  const orbit = (middle, radius, height, fromDeg, toDeg) => u => {
    const angle = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(fromDeg, toDeg, u));
    return v3(middle.x + Math.sin(angle) * radius, middle.y + height, middle.z + Math.cos(angle) * radius);
  };

  // 机位距离按画幅高度反推：H = 2 · d · tan(fov/2)，吉他全长约 42 个单位。
  const shots = [
    {
      // 首镜从静止起步（inOut），与末镜的减速收束在循环点上速度同为 0，接缝处没有顿挫。
      from: 0, to: 6, label: '开场 · 全景推近', focus: center, aperture: .35, shake: .16, ease: 'inOut',
      a: { pos: v3(-15, 10, 130), look: v3(-15, 0, 0), fov: 30 },
      b: { pos: v3(-15, 6, 102), look: v3(-15, 0, 0), fov: 30 },
    },
    {
      from: 6, to: 10, label: '琴桥低机位 · 沿弦望去', focus: pickHand, aperture: 1.2, shake: .28, ease: 'inOut',
      a: { pos: v3(-50, 7.5, 21), look: v3(-18, 0, .5), fov: 30 },
      b: { pos: v3(-45, 5.5, 17), look: v3(-17, 0, .5), fov: 30 },
    },
    {
      from: 10, to: 14, label: '按弦手特写', focus: fretHand, aperture: 1.4, shake: .26, ease: 'inOut',
      a: { pos: v3(9, 4.5, 22), look: v3(-.8, -.2, .5), fov: 28 },
      b: { pos: v3(4.5, 3.2, 18.5), look: v3(-1.6, -.2, .5), fov: 28 },
    },
    {
      from: 14, to: 16, label: '正面平视拨弦手', focus: pickHand, aperture: 1.2, shake: .2, ease: 'linear',
      a: { pos: v3(-19, 4.2, 33), look: v3(-23.6, 0, .7), fov: 30 },
      b: { pos: v3(-27, 3.2, 31), look: v3(-23.6, 0, .7), fov: 30 },
    },
    {
      from: 16, to: 22, label: '指板横移', focus: fretHand, aperture: 1.4, shake: .28, ease: 'inOut',
      a: { pos: v3(10.5, 3.2, 20), look: v3(1.2, -.2, .5), fov: 28 },
      b: { pos: v3(-6.5, 3.8, 19), look: v3(.2, -.2, .5), fov: 28 },
    },
    {
      from: 22, to: 26, label: '环绕拨弦手', focus: pickHand, aperture: 1.2, shake: .24, ease: 'inOut',
      path: u => ({ pos: orbit(pickHand, 34, 6, -48, 28)(u), look: v3(-24, 0, .8), fov: 29 }),
    },
    {
      from: 26, to: 30, label: '斜俯视 · 双手同框', focus: center, aperture: .55, shake: .2, ease: 'inOut',
      a: { pos: v3(-2, 46, 52), look: v3(-13, 0, .5), fov: 30 },
      b: { pos: v3(-10, 40, 46), look: v3(-13, 0, .5), fov: 30 },
    },
    {
      from: 30, to: 32, label: '急推指板', focus: fretHand, aperture: 1.5, shake: .38, ease: 'in',
      a: { pos: v3(8, 4.2, 26), look: v3(-1, -.2, .5), fov: 30 },
      b: { pos: v3(4.2, 1.5, 13), look: v3(-1.2, -.2, .5), fov: 28 },
    },
    {
      from: 32, to: 36, label: '沿弦掠行', focus: u => v3().lerpVectors(fretHand, pickHand, ramp(.55, .85, u)), aperture: 1.2, shake: .32, ease: 'inOut',
      path: u => ({
        pos: v3(THREE.MathUtils.lerp(16, -4, u), 5.5, 13),
        look: v3(THREE.MathUtils.lerp(-2, -22, u), 0, .5), fov: 31,
      }),
    },
    {
      from: 36, to: 40, label: '环绕按弦手', focus: fretHand, aperture: 1.3, shake: .22, ease: 'inOut',
      path: u => ({
        pos: orbit(fretHand, 21, 6.5, -40, 30)(u),
        look: v3(fretHand.x, -.1, .5), fov: 30, roll: THREE.MathUtils.degToRad(-8 + u * 18),
      }),
    },
    {
      from: 40, to: 44, label: '琴枕回望', focus: pickHand, aperture: 1.3, shake: .28, ease: 'inOut',
      a: { pos: v3(22, 4.6, 11), look: v3(-21, 0, .6), fov: 29 },
      b: { pos: v3(17, 3.2, 8.5), look: v3(-23, 0, .6), fov: 29 },
    },
    {
      // 末镜终点与首镜起点完全相同（机位、视线、视角、景深），循环时画面严丝合缝。
      // 用 inOut：接缝两侧速度都为 0。
      from: 44, to: TOTAL_BEATS, label: '升镜拉远 · 回到开场', focus: center, aperture: .35, shake: .16, ease: 'inOut',
      a: { pos: v3(-14, 6, 40), look: v3(-13, 0, .4), fov: 31 },
      b: { pos: v3(-15, 10, 130), look: v3(-15, 0, 0), fov: 30 },
    },
  ];

  const position = new THREE.Vector3();
  const look = new THREE.Vector3();
  const cutBeats = [16, 32];
  let current = shots[0];
  let lastT = 0, cycle = 0;

  return {
    shots,
    get label() { return current.label; },
    get cycle() { return cycle; },
    // 重新开演时复位：只有第一圈带淡入。
    reset() { lastT = 0; cycle = 0; },
    // t 为演出开始后的秒数；loop 为 true 时时间会回绕，末镜直接接回首镜。
    update(t, loop = false) {
      if (t < lastT - 1) cycle++;
      lastT = t;
      const beats = t / beat;
      const shot = shots.find(item => beats < item.to) ?? shots.at(-1);
      current = shot;
      const u = clamp01((beats - shot.from) / (shot.to - shot.from));
      const eased = ease[shot.ease ?? 'inOut'](u);
      let fov, roll = 0;
      if (shot.path) {
        const frame = shot.path(eased);
        position.copy(frame.pos); look.copy(frame.look); fov = frame.fov; roll = frame.roll ?? 0;
      } else {
        position.lerpVectors(shot.a.pos, shot.b.pos, eased);
        look.lerpVectors(shot.a.look, shot.b.look, eased);
        fov = THREE.MathUtils.lerp(shot.a.fov, shot.b.fov, eased);
        roll = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(shot.a.roll ?? 0, shot.b.roll ?? 0, eased));
      }
      // 手持微抖：机位和视线各自加一点低频噪声。
      const amount = shot.shake ?? .25;
      position.x += wobble(t, 1.3, [7, 15, 24]) * amount * .11;
      position.y += wobble(t, 4.1, [6, 13, 21]) * amount * .09;
      position.z += wobble(t, 7.7, [5, 11, 18]) * amount * .07;
      look.x += wobble(t, 2.2, [8, 17, 27]) * amount * .09;
      look.y += wobble(t, 5.5, [7, 15, 24]) * amount * .07;

      camera.position.copy(position);
      camera.up.set(0, 1, 0);
      camera.lookAt(look);
      if (roll) camera.rotateZ(roll);
      if (camera.fov !== fov || camera.zoom !== 1) {
        camera.fov = fov;
        camera.zoom = 1;
        camera.updateProjectionMatrix();
      }

      const focusDistance = position.distanceTo(typeof shot.focus === 'function' ? shot.focus(eased) : shot.focus);
      // 淡入只出现在第一圈；循环播放时不再淡出，接缝处保持全亮。
      const fadeIn = cycle === 0 ? 1 - clamp01(t / 1.6) : 0;
      const fadeOut = loop ? 0 : clamp01((t - (TOTAL_BEATS * beat - .4)) / 1.4);
      let leak = 0;
      for (const cut of cutBeats) {
        const delta = t - cut * beat;
        leak = Math.max(leak, Math.exp(-(delta * delta) / .09));
      }
      const shotStart = t - shot.from * beat;
      const cutFlash = shot.from > 0 ? Math.exp(-(shotStart * shotStart) / .03) * .35 : 0;
      return {
        label: shot.label, index: shots.indexOf(shot) + 1, beats, cycle, progress: clamp01(beats / TOTAL_BEATS),
        focusDistance, aperture: shot.aperture,
        fade: Math.max(fadeIn, fadeOut) ** 1.4,
        leak: Math.max(leak, cutFlash),
        aberration: .0016 + leak * .006 + (shot.shake ?? .25) * .0016,
      };
    },
  };
}
