import * as THREE from 'three';
import { OrbitControls } from '../anatomy-sr6/vendor/OrbitControls.js';
import { createWalk } from './walk.js';
import { buildRidgeCastle } from './model.js';

import { applyGraphite } from './graphite.js';
import { pencilResolution } from '../little-castle/pencil.js';
import { sketchbookPaper } from '../little-castle/sketchbook.js';

const viewport = document.querySelector('#viewport');
const status = document.querySelector('#status');
const viewButtons = [...document.querySelectorAll('[data-view]')];
const resetButton = document.querySelector('#reset');
const buttons = [...viewButtons, resetButton];

function mount() {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setClearColor(0xffffff);
  renderer.autoClear = false;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  viewport.append(renderer.domElement);

  const scene = new THREE.Scene();
  const castle=buildRidgeCastle(), solids=[];
  castle.traverse(o=>{if(o.isMesh)solids.push(o);});
  scene.add(applyGraphite(castle)); castle.updateMatrixWorld(true);
  const drawPaper = sketchbookPaper();
  const camera = new THREE.OrthographicCamera(-160, 160, 112, -112, 1, 1500);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.minZoom = .5;
  controls.maxZoom = 4;
  controls.maxPolarAngle = Math.PI * .495;
  controls.rotateSpeed = .7;
  const views = {
    isometric: { target: [-8, 47, 1], position: [159, 235, 394] },
    front: { target: [-6, 51, 0], position: [-48, 108, 438] },
    top: { target: [-7, 34, 0], position: [-155, 398, -238] },
  };
  let frame = 0;

  const walk=createWalk(scene,solids,viewport,requestRender);
  const entry=document.querySelector('#explore');
  entry.disabled=false;
  entry.onclick=()=>{
    const on=!walk.active;
    controls.enabled=!on;
    document.querySelector('.plate').classList.toggle('walking',on);
    entry.textContent=on?'返回总览':'进入漫游';
    walk.set(on);
  };
  function render(now) {
    frame = 0;
    renderer.clear();
    if(walk.active)walk.tick(now);
    renderer.render(scene, walk.active ? walk.camera : camera);
    if(walk.active)requestRender();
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
    const { target, position } = views[name];
    controls.target.set(...target);
    camera.position.set(...position);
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
    pencilResolution.set(width, height);
    const aspect = width / height;
    const halfHeight = Math.max(99, 153 / aspect);
    walk.camera.aspect=aspect;walk.camera.updateProjectionMatrix();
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

  viewport.addEventListener('keydown', event => {
    if(walk.active)return;
    const { key } = event;
    if (key === '0') {
      event.preventDefault();
      setView('isometric', true);
    } else if (['+', '=', '-'].includes(key)) {
      event.preventDefault();
      camera.zoom = THREE.MathUtils.clamp(camera.zoom * (key === '-' ? .9 : 1.1), controls.minZoom, controls.maxZoom);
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

  renderer.domElement.addEventListener('webglcontextlost', () => {
    status.textContent = '三维视图已中断，请刷新页面恢复。';
    status.hidden = false;
    for (const button of buttons) button.disabled = true;
  });

  const initialView = new URLSearchParams(location.search).get('view');
  setView(Object.hasOwn(views, initialView) ? initialView : 'isometric', true);
  resize();
  new ResizeObserver(resize).observe(viewport);
  for (const button of buttons) button.disabled = false;
}

try {
  mount();
} catch (error) {
  status.textContent = '无法加载三维视图。请使用支持 WebGL 的浏览器。';
  status.hidden = false;
  console.error(error);
}
