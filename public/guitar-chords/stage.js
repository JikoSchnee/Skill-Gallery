// 暗场舞台：背景穹顶、地面光池、聚光与轮廓光、体积光束、浮尘与换和弦光扫。
import * as THREE from 'three';

export const FX_LAYER = 1;
const BACKDROP = 0x06070a;

function gradientTexture(stops, width = 8, height = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d');
  const gradient = context.createLinearGradient(0, 0, 0, height);
  for (const [at, color] of stops) gradient.addColorStop(at, color);
  context.fillStyle = gradient; context.fillRect(0, 0, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function radialTexture(inner, outer) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, inner); gradient.addColorStop(1, outer);
  context.fillStyle = gradient; context.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const beamMaterial = (color, height) => new THREE.ShaderMaterial({
  uniforms: { color: { value: new THREE.Color(color) }, opacity: { value: 0.2 }, height: { value: height } },
  vertexShader: /* glsl */`
    uniform float height;
    varying vec3 vNormal; varying vec3 vView; varying float vHeight;
    void main(){
      vHeight = (position.y + height * .5) / height;
      vec4 mv = modelViewMatrix * vec4(position, 1.);
      vNormal = normalize(normalMatrix * normal);
      vView = normalize(-mv.xyz);
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */`
    uniform vec3 color; uniform float opacity;
    varying vec3 vNormal; varying vec3 vView; varying float vHeight;
    void main(){
      float facing = pow(abs(dot(normalize(vNormal), normalize(vView))), 1.7);
      float along = smoothstep(0., .3, vHeight) * smoothstep(1., .55, vHeight);
      gl_FragColor = vec4(color, facing * along * opacity);
    }`,
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
});

const dustMaterial = () => new THREE.ShaderMaterial({
  uniforms: { time: { value: 0 }, size: { value: 170 }, color: { value: new THREE.Color(0xffe2bd) }, gain: { value: 1 } },
  vertexShader: /* glsl */`
    attribute float seed;
    uniform float time; uniform float size;
    varying float vAlpha;
    void main(){
      vec3 p = position;
      p.y += sin(time * .13 + seed * 6.283) * .9;
      p.x += cos(time * .09 + seed * 12.3) * 1.2;
      p.z += sin(time * .07 + seed * 3.1) * .7;
      vec4 mv = modelViewMatrix * vec4(p, 1.);
      gl_Position = projectionMatrix * mv;
      gl_PointSize = min(size * (.35 + seed) / max(-mv.z, 1.), 9.);
      vAlpha = .2 + .8 * abs(sin(time * .6 + seed * 40.));
    }`,
  fragmentShader: /* glsl */`
    uniform vec3 color; uniform float gain;
    varying float vAlpha;
    void main(){
      float d = length(gl_PointCoord - .5);
      float a = smoothstep(.5, 0., d);
      gl_FragColor = vec4(color, a * a * vAlpha * .32 * gain);
    }`,
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
});

export function makeStage({ scene, camera, anchors, lights, strings }) {
  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);

  // 穹顶：任何机位背后都有一层由暗到稍亮的舞台渐变。
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(420, 48, 24),
    new THREE.MeshBasicMaterial({
      side: THREE.BackSide, fog: false, depthWrite: false,
      map: gradientTexture([[0, '#020304'], [.45, '#05070a'], [.62, '#0b0f16'], [.8, '#06080b'], [1, '#020203']]),
    }),
  );
  dome.layers.set(FX_LAYER);
  group.add(dome);

  // 地面：只留一圈被聚光照亮的光池，不受灯光影响，避免变成一整块亮面。
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(150, 72),
    new THREE.MeshBasicMaterial({ map: radialTexture('#171a21', '#020203') }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(-12, -11, -4);
  group.add(floor);

  const key = new THREE.SpotLight(0xfff0dc, 2.9, 0, Math.PI / 5.5, .72, 0);
  key.position.set(-14, 30, 20);
  key.target.position.set(-13, 0, 0);
  group.add(key, key.target);

  const rim = new THREE.DirectionalLight(0x7fa8ff, 1.5);
  rim.position.set(-4, 12, -24);
  group.add(rim);

  const kicker = new THREE.DirectionalLight(0xffb27a, .55);
  kicker.position.set(-34, 6, 10);
  group.add(kicker);

  const fill = new THREE.HemisphereLight(0x2b3648, 0x0b0908, .85);
  group.add(fill);

  // 两只手各有一盏贴身补光，特写时手不会掉进暗部。
  const fretLight = new THREE.PointLight(0xffe8cf, 1.05, 0, 0);
  fretLight.position.copy(anchors.fretHand).add(new THREE.Vector3(2.5, 4.5, 7));
  const pickLight = new THREE.PointLight(0xffe8cf, 1.05, 0, 0);
  pickLight.position.copy(anchors.pickHand).add(new THREE.Vector3(2.5, 4.5, 7));
  group.add(fretLight, pickLight);

  // 拨弦点的脉冲光：每个音点亮一下。
  const pluckLight = new THREE.PointLight(0xffc98f, 0, 0, 2);
  pluckLight.position.copy(anchors.pick).add(new THREE.Vector3(0, .4, 1.6));
  group.add(pluckLight);

  // 换和弦光扫：一盏沿琴颈滑过的窄光。
  const sweepLight = new THREE.PointLight(0xbcd4ff, 0, 0, 2);
  group.add(sweepLight);

  const beams = [
    { color: 0xffe3c4, opacity: .12, at: [-24, 15, -4], height: 46, radius: 9 },
    { color: 0xa9c6ff, opacity: .08, at: [-3, 16, -6], height: 48, radius: 8 },
    { color: 0xffe3c4, opacity: .07, at: [-14, 18, -9], height: 52, radius: 12 },
  ].map(spec => {
    const mesh = new THREE.Mesh(
      new THREE.ConeGeometry(spec.radius, spec.height, 40, 1, true),
      beamMaterial(spec.color, spec.height),
    );
    mesh.position.fromArray(spec.at);
    mesh.layers.set(FX_LAYER);
    mesh.userData.base = spec.opacity;
    group.add(mesh);
    return mesh;
  });

  const dustCount = 520;
  const dustPositions = new Float32Array(dustCount * 3);
  const dustSeeds = new Float32Array(dustCount);
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < dustCount; i++) {
    dustPositions[i * 3] = -42 + random() * 56;
    dustPositions[i * 3 + 1] = -7 + random() * 20;
    dustPositions[i * 3 + 2] = -14 + random() * 26;
    dustSeeds[i] = random();
  }
  const dustGeometry = new THREE.BufferGeometry();
  dustGeometry.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  dustGeometry.setAttribute('seed', new THREE.BufferAttribute(dustSeeds, 1));
  const dust = new THREE.Points(dustGeometry, dustMaterial());
  dust.layers.set(FX_LAYER);
  dust.frustumCulled = false;
  group.add(dust);

  let active = false;
  let time = 0;
  let pluck = 0;
  let sweepStart = -10;
  let glow = 0;
  const saved = { background: null, fog: null, toneMapping: null, exposure: 1 };

  function applyGlow() {
    for (let n = 1; n <= 6; n++) {
      const string = strings[n];
      if (!string) continue;
      string.material.emissiveIntensity = glow * string.energy;
    }
  }

  return {
    get active() { return active; },
    enter() {
      if (active) return;
      active = true;
      saved.background = scene.background;
      saved.fog = scene.fog;
      scene.background = new THREE.Color(BACKDROP);
      scene.fog = new THREE.FogExp2(BACKDROP, .0022);
      for (const light of lights) light.visible = false;
      group.visible = true;
      camera.layers.enable(FX_LAYER);
      glow = 3.2;
    },
    exit() {
      if (!active) return;
      active = false;
      scene.background = saved.background;
      scene.fog = saved.fog;
      for (const light of lights) light.visible = true;
      group.visible = false;
      glow = 0;
      pluckLight.intensity = 0;
      sweepLight.intensity = 0;
      applyGlow();
    },
    // 每个音：拨弦点闪光 + 琴弦发光由 main.js 的 energy 驱动。
    note(strength = 1) { pluck = Math.min(1.6, pluck + .85 * strength); },
    // 每次换和弦：一道光从琴枕扫向琴桥。
    sweep() { sweepStart = time; },
    update(dt) {
      if (!active) return;
      time += dt;
      pluck = Math.max(0, pluck - dt * 3.4);
      pluckLight.intensity = 9 * pluck * pluck;
      const sweepT = (time - sweepStart) / .85;
      if (sweepT >= 0 && sweepT <= 1) {
        const eased = sweepT * sweepT * (3 - 2 * sweepT);
        sweepLight.position.lerpVectors(anchors.nut, anchors.bridge, eased);
        sweepLight.position.z += 2.4;
        sweepLight.position.y += 1.2;
        sweepLight.intensity = 34 * Math.sin(Math.PI * sweepT);
      } else sweepLight.intensity = 0;
      dust.material.uniforms.time.value = time;
      dust.material.uniforms.gain.value = 1 + pluck * .8;
      beams.forEach((beam, i) => {
        beam.material.uniforms.opacity.value = beam.userData.base * (1 + .12 * Math.sin(time * .5 + i * 2.1) + pluck * .5);
      });
      key.intensity = 2.9 + pluck * .5;
      applyGlow();
    },
  };
}
