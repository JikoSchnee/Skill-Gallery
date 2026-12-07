// 后期管线：景深 → 辉光 → 色调映射 → 收尾（色差、漏光、暗角、颗粒、淡入淡出）。
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { FX_LAYER } from './stage.js';

class DofPass extends Pass {
  constructor(scene, camera) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.depthMaterial = new THREE.MeshDepthMaterial();
    this.depthTarget = new THREE.WebGLRenderTarget(1, 1, { depthTexture: new THREE.DepthTexture(1, 1) });
    this.blur = .011;
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: null }, tDepth: { value: null },
        focus: { value: 10 }, aperture: { value: 1 }, maxBlur: { value: 8 },
        near: { value: camera.near }, far: { value: camera.far },
        resolution: { value: new THREE.Vector2(1, 1) },
      },
      vertexShader: /* glsl */`
        varying vec2 vUv;
        void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: /* glsl */`
        #include <packing>
        uniform sampler2D tColor; uniform sampler2D tDepth;
        uniform float focus; uniform float aperture; uniform float maxBlur;
        uniform float near; uniform float far;
        uniform vec2 resolution;
        varying vec2 vUv;
        float distanceAt(vec2 uv){
          float depth = texture2D(tDepth, uv).x;
          return -perspectiveDepthToViewZ(depth, near, far);
        }
        float blurAt(float dist){
          return clamp(abs(dist - focus) / max(focus, .001) * aperture, 0., 1.) * maxBlur;
        }
        void main(){
          float centerBlur = blurAt(distanceAt(vUv));
          vec3 acc = texture2D(tColor, vUv).rgb;
          float total = 1.;
          for (int i = 1; i <= 20; i++) {
            float index = float(i);
            float radius = sqrt(index / 20.) * maxBlur;
            float angle = index * 2.39996323;
            vec2 offset = vec2(cos(angle), sin(angle)) * radius / resolution;
            vec2 uv = vUv + offset;
            float reach = max(blurAt(distanceAt(uv)), centerBlur);
            if (reach < radius) continue;
            vec3 color = texture2D(tColor, uv).rgb;
            float weight = 1. + dot(color, vec3(.299, .587, .114)) * .9;
            acc += color * weight;
            total += weight;
          }
          gl_FragColor = vec4(acc / total, 1.);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
  }

  setSize(width, height) {
    this.depthTarget.setSize(width, height);
    this.material.uniforms.resolution.value.set(width, height);
    this.material.uniforms.maxBlur.value = this.blur * height;
  }

  render(renderer, writeBuffer, readBuffer) {
    const { scene, camera } = this;
    const previousOverride = scene.overrideMaterial;
    const previousBackground = scene.background;
    const previousMask = camera.layers.mask;
    const previousTarget = renderer.getRenderTarget();
    scene.overrideMaterial = this.depthMaterial;
    scene.background = null;
    camera.layers.disable(FX_LAYER);
    renderer.setRenderTarget(this.depthTarget);
    renderer.clear();
    renderer.render(scene, camera);
    scene.overrideMaterial = previousOverride;
    scene.background = previousBackground;
    camera.layers.mask = previousMask;

    const uniforms = this.material.uniforms;
    uniforms.tColor.value = readBuffer.texture;
    uniforms.tDepth.value = this.depthTarget.depthTexture;
    uniforms.near.value = camera.near;
    uniforms.far.value = camera.far;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
    renderer.setRenderTarget(previousTarget);
  }

  dispose() {
    this.depthTarget.dispose();
    this.material.dispose();
    this.quad.dispose();
  }
}

const FinishShader = {
  uniforms: {
    tDiffuse: { value: null },
    time: { value: 0 },
    fade: { value: 0 },
    pulse: { value: 0 },
    aberration: { value: 0.0025 },
    vignette: { value: 0.85 },
    grain: { value: 0.045 },
    leak: { value: 0 },
    leakColor: { value: new THREE.Color(0xffb070) },
    resolution: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float time; uniform float fade; uniform float pulse;
    uniform float aberration; uniform float vignette; uniform float grain;
    uniform float leak; uniform vec3 leakColor;
    uniform vec2 resolution;
    varying vec2 vUv;
    float hash(vec2 p){
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }
    void main(){
      vec2 centered = vUv - .5;
      float spread = dot(centered, centered);
      vec2 shift = centered * aberration * (.35 + spread * 2.4);
      vec3 color;
      color.r = texture2D(tDiffuse, vUv + shift).r;
      color.g = texture2D(tDiffuse, vUv).g;
      color.b = texture2D(tDiffuse, vUv - shift).b;
      float leakMask = smoothstep(.85, .05, length(centered - vec2(-.42, .34)));
      color += leakColor * leak * leakMask;
      color *= 1. + pulse;
      float falloff = smoothstep(.92, .22, length(centered * vec2(1.05, 1.12)));
      color *= mix(1., falloff, vignette);
      float noise = hash(vUv * resolution + fract(time) * 91.7) - .5;
      color += noise * grain;
      color *= 1. - fade;
      gl_FragColor = vec4(max(color, 0.), 1.);
    }`,
};

export function makePost({ scene, camera, renderer, view }) {
  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  const dofPass = new DofPass(scene, camera);
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), .55, .7, .92);
  const outputPass = new OutputPass();
  const finishPass = new ShaderPass(FinishShader);
  composer.addPass(renderPass);
  composer.addPass(dofPass);
  composer.addPass(bloomPass);
  composer.addPass(outputPass);
  composer.addPass(finishPass);

  let enabled = false;
  let time = 0;
  let pulse = 0;
  const saved = { toneMapping: renderer.toneMapping, exposure: renderer.toneMappingExposure };

  function resize() {
    const width = view.clientWidth, height = view.clientHeight;
    if (!width || !height) return;
    const ratio = Math.min(devicePixelRatio, 1.5);
    composer.setPixelRatio(ratio);
    composer.setSize(width, height);
    finishPass.uniforms.resolution.value.set(width * ratio, height * ratio);
  }

  return {
    get enabled() { return enabled; },
    enter() {
      enabled = true;
      saved.toneMapping = renderer.toneMapping;
      saved.exposure = renderer.toneMappingExposure;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
      resize();
    },
    exit() {
      enabled = false;
      renderer.toneMapping = saved.toneMapping;
      renderer.toneMappingExposure = saved.exposure;
    },
    resize,
    setFocus(distance, aperture = 1) {
      dofPass.material.uniforms.focus.value = distance;
      dofPass.material.uniforms.aperture.value = aperture;
    },
    setLook({ fade, leak, aberration, grain: grainAmount, vignette: vignetteAmount } = {}) {
      const uniforms = finishPass.uniforms;
      if (fade !== undefined) uniforms.fade.value = fade;
      if (leak !== undefined) uniforms.leak.value = leak;
      if (aberration !== undefined) uniforms.aberration.value = aberration;
      if (grainAmount !== undefined) uniforms.grain.value = grainAmount;
      if (vignetteAmount !== undefined) uniforms.vignette.value = vignetteAmount;
    },
    pulse(amount) { pulse = Math.min(.5, pulse + amount); },
    render(dt) {
      time += dt;
      pulse = Math.max(0, pulse - dt * 2.6);
      finishPass.uniforms.time.value = time;
      finishPass.uniforms.pulse.value = pulse * .35;
      composer.render(dt);
    },
  };
}
