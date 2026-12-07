import * as THREE from 'three';
import { OrbitControls } from '../anatomy-sr6/vendor/OrbitControls.js';
import { buildCastle } from './model.js';
import { sketchbookPaper } from './sketchbook.js';

const viewport = document.querySelector('#viewport');
const status = document.querySelector('#status');
const viewButtons = [...document.querySelectorAll('[data-view]')];
const resetButton = document.querySelector('#reset');
const bridgeButton = document.querySelector('#bridge');

function mount() {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setClearColor(0xffffff);
  renderer.autoClear = false;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  viewport.append(renderer.domElement);

  const scene = new THREE.Scene();
  const drawPaper = sketchbookPaper();
  const camera = new THREE.OrthographicCamera(-140, 140, 100, -100, 1, 1500);
  const { root, bridge, resolution } = buildCastle();
  scene.add(root);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.minZoom = .5;
  controls.maxZoom = 4;
  controls.maxPolarAngle = Math.PI * .49;
  controls.rotateSpeed = .65;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const center = new THREE.Vector3(0, 37, 3);
  const views = {
    isometric: [205, 163, 285],
    front: [0, 54, 340],
    top: [0, 365, 3.001],
  };

  let frame = 0;
  let lifted = false;
  let bridgeMotion;

  function render(time) {
    frame = 0;
    if (bridgeMotion) {
      bridgeMotion.start ??= time;
      const progress = Math.min((time - bridgeMotion.start) / 630, 1);
      const ease = progress * progress * (3 - 2 * progress);
      bridge.rotation.x = THREE.MathUtils.lerp(bridgeMotion.from, bridgeMotion.to, ease);
      if (progress === 1) bridgeMotion = undefined;
      else requestRender();
    }
    renderer.clear();
    renderer.render(scene, camera);
    drawPaper(renderer);
  }

  function requestRender() {
    if (!frame) frame = requestAnimationFrame(render);
  }

  function markView(name) {
    for (const button of viewButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.view === name));
    }
  }

  function setView(name, resetZoom = false) {
    controls.target.copy(center);
    camera.position.set(...views[name]);
    if (name === 'front') controls.target.y = camera.position.y;
    if (resetZoom) camera.zoom = 1;
    camera.updateProjectionMatrix();
    controls.update();
    markView(name);
    requestRender();
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = viewport;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    resolution.set(width, height);
    const aspect = width / height;
    const halfHeight = Math.max(110, 135 / aspect);
    camera.left = -halfHeight * aspect;
    camera.right = halfHeight * aspect;
    camera.top = halfHeight;
    camera.bottom = -halfHeight;
    camera.updateProjectionMatrix();
    requestRender();
  }

  controls.addEventListener('change', requestRender);
  controls.addEventListener('start', () => markView(''));
  for (const button of viewButtons) button.addEventListener('click', () => setView(button.dataset.view));
  resetButton.addEventListener('click', () => setView('isometric', true));
  bridgeButton.addEventListener('click', () => {
    lifted = !lifted;
    const to = lifted ? -Math.PI / 2 : 0;
    bridgeButton.textContent = lifted ? '放下吊桥' : '升起吊桥';
    if (motion.matches) {
      bridgeMotion = undefined;
      bridge.rotation.x = to;
    } else {
      bridgeMotion = { from: bridge.rotation.x, to };
    }
    requestRender();
  });

  viewport.addEventListener('keydown', event => {
    const { key } = event;
    if (key === '0') {
      event.preventDefault();
      setView('isometric', true);
    } else if (['+', '=', '-'].includes(key)) {
      event.preventDefault();
      camera.zoom = THREE.MathUtils.clamp(camera.zoom * (key === '-' ? .9 : 1.1), .5, 4);
      camera.updateProjectionMatrix();
      requestRender();
    } else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key)) {
      event.preventDefault();
      const orbit = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
      if (key === 'ArrowLeft') orbit.theta += .12;
      if (key === 'ArrowRight') orbit.theta -= .12;
      if (key === 'ArrowUp') orbit.phi -= .12;
      if (key === 'ArrowDown') orbit.phi += .12;
      orbit.phi = THREE.MathUtils.clamp(orbit.phi, .001, controls.maxPolarAngle);
      camera.position.setFromSpherical(orbit).add(controls.target);
      controls.update();
      markView('');
    }
  });

  const buttons = [...viewButtons, resetButton, bridgeButton];
  renderer.domElement.addEventListener('webglcontextlost', () => {
    status.textContent = '三维视图已中断，请刷新页面恢复。';
    status.hidden = false;
    for (const button of buttons) button.disabled = true;
  });

  new ResizeObserver(resize).observe(viewport);
  setView('isometric', true);
  resize();
  status.hidden = true;
  for (const button of buttons) button.disabled = false;
}

try {
  mount();
} catch (error) {
  status.textContent = '无法加载三维视图。请使用支持 WebGL 的浏览器。';
  console.error(error);
}
