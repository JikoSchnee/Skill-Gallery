import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {animateFace, jawOffset} from './face-rig.js';
import {animateHead} from './head-motion.js';
const data=JSON.parse(document.getElementById('model').textContent);
const decode=(s,C)=>new C(Uint8Array.from(atob(s),c=>c.charCodeAt(0)).buffer);
const geometry=new T.BufferGeometry();
for(const [name,size] of [['position',3],['normal',3],['uv',2]])
    geometry.setAttribute(name,new T.BufferAttribute(decode(data[name],Float32Array),size));
geometry.setIndex(new T.BufferAttribute(decode(data.indices,Uint32Array),1));
const modelPositions = geometry.getAttribute('position');
const renderPositions = modelPositions.clone().setUsage(T.DynamicDrawUsage);
geometry.setAttribute('position', renderPositions);
const updateFace = animateFace(modelPositions, data.face, decode);
const updateHead = animateHead(modelPositions, renderPositions, data.headMotion, data.face.sound, decode, data.face.beat);
const headMatrix = new T.Matrix4();
const canvas=document.querySelector('canvas'),audio=document.querySelector('audio');
const renderer=new T.WebGLRenderer({canvas,antialias:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.setClearColor(0xedf2f4);
const scene=new T.Scene(),camera=new T.PerspectiveCamera(30,1,.1,100);
const control=new OrbitControls(camera,canvas);
control.target.set(0,18.83,.22);camera.position.set(.35,18.9,8.3);
control.enablePan=false;control.minDistance=3;control.maxDistance=16;control.update();
const loader=new T.TextureLoader();
const textures=await Promise.all(data.images.map(x=>loader.loadAsync(x)));
textures.forEach(t=>{t.colorSpace=T.SRGBColorSpace;t.flipY=false;});
const materials=data.groups.map(([name,offset,count,image],i)=>{
    geometry.addGroup(offset,count,i);
    return new T.MeshBasicMaterial({name,map:textures[image],side:T.DoubleSide,alphaTest:.45});
});
const mesh=new T.Mesh(geometry,materials);scene.add(mesh);
const toggle = document.getElementById('chimera-toggle');
let wire;
toggle.addEventListener('click', () => {
    wire ??= createChimeraWire();
    wire.group.visible = !wire.group.visible;
    toggle.setAttribute('aria-pressed', String(wire.group.visible));
});
toggle.disabled = false;

function alignLipWire(toChimera, positions, columns, anchors) {
    // Register the source lip curves with the animated YYB contact edges.
    // Both halves share the same translation at the corners.
    const half = positions.length / 2;
    const middle = Math.floor(columns / 2);
    for (let row = 0; row < 2; row++) {
        const rim = anchors[row].fromBufferAttribute(modelPositions, data.face.lipRims[row]);
        rim.applyMatrix4(toChimera);
        const i = row * half + middle * 3;
        rim.x -= positions[i];
        rim.y -= positions[i + 1];
    }
    const [upper, lower] = anchors;
    const centerX = (upper.x + lower.x) / 2;
    const centerY = (upper.y + lower.y) / 2;
    for (let i = 0; i < positions.length; i += 3) {
        const rim = i < half ? upper : lower;
        const u = 2 * ((i / 3) % columns) / (columns - 1) - 1;
        const taper = Math.sqrt(1 - u * u);
        positions[i] += T.MathUtils.lerp(centerX, rim.x, taper);
        positions[i + 1] += T.MathUtils.lerp(centerY, rim.y, taper);
    }
}

function createChimeraWire() {
    const track = JSON.parse(document.getElementById('chimera-wire').textContent);
    const group = new T.Group();
    const overlay = new T.Group();
    overlay.visible = false;
    overlay.matrixAutoUpdate = false;
    overlay.matrix = headMatrix;
    overlay.add(group);
    scene.add(overlay);
    // CHIMERA's forward axis is X. YYB faces +Z. Fit once at the neutral mouth
    // and use the same uniform scale for all samples.
    const scale = .16;
    const [mouthX, mouthY] = track.mouth;
    group.rotation.y = -Math.PI / 2;
    group.scale.setScalar(scale);
    group.position.set(0, 17.70 - mouthY * scale, 1.06 - mouthX * scale);
    group.updateMatrix();
    const toChimera = group.matrix.clone().invert();
    // Keep only exposed edges and cusps from the rest mesh, then draw them
    // using the same animated vertex buffer as the visible teeth.
    const [, toothStart, toothCount] = data.groups.find(([name]) => name === 'tooth');
    const toothIndices = geometry.index.array.slice(toothStart, toothStart + toothCount);
    const toothSurface = new T.BufferGeometry();
    const facePositions = modelPositions;
    const restPositions = new T.BufferAttribute(decode(data.position, Float32Array), 3);
    toothSurface.setAttribute('position', restPositions);
    toothSurface.setIndex(new T.BufferAttribute(toothIndices, 1));
    const featureEdges = new T.EdgesGeometry(toothSurface, 38);
    const coordinates = attribute => {
        const point = new T.Vector3();
        return index => point.fromBufferAttribute(attribute, index).toArray().join(',');
    };
    const key = coordinates(restPositions);
    const byPosition = new Map();
    for (const index of toothIndices) byPosition.set(key(index), index);
    const featureVertices = featureEdges.getAttribute('position');
    const edgeKey = coordinates(featureVertices);
    const toothWireGeometry = new T.BufferGeometry();
    toothWireGeometry.setAttribute('position', facePositions);
    toothWireGeometry.setIndex(Array.from({length: featureVertices.count}, (_, i) => byPosition.get(edgeKey(i))));
    const toothWire = new T.LineSegments(toothWireGeometry, new T.LineBasicMaterial({
        color: 0xfffcf1, transparent: true, depthTest: false, depthWrite: false,
    }));
    toothWire.frustumCulled = false;
    toothWire.renderOrder = 2;
    overlay.add(toothWire);
    featureEdges.dispose();
    toothSurface.dispose();

    const animatedParts = [];
    let mandible;
    const anchors = [new T.Vector3(), new T.Vector3()];
    for (const {name, modelSpace, color, edges, opacity, lipColumns, chinBindings, points, samples} of track.parts) {
        const frames = decode(samples, Int16Array);
        const xyz = new T.BufferAttribute(new Float32Array(points * 3), 3);
        if (frames.length === xyz.array.length) {
            xyz.array.set(Float32Array.from(frames, value => value / track.precision));
        } else {
            xyz.setUsage(T.DynamicDrawUsage);
            animatedParts.push({xyz, frames, lipColumns, name});
        }
        const wireGeometry = new T.BufferGeometry();
        wireGeometry.setAttribute('position', xyz);
        wireGeometry.setIndex(edges);
        const material = new T.LineBasicMaterial({
            color, transparent: true, opacity, depthTest: false, depthWrite: false,
        });
        const lines = new T.LineSegments(wireGeometry, material);
        lines.frustumCulled = false;
        lines.renderOrder = 1;
        if (name === 'mandible') {
            xyz.setUsage(T.DynamicDrawUsage);
            mandible = {xyz, rest: xyz.array.slice(), chinBindings};
        }
        (modelSpace ? overlay : group).add(lines);
    }

    let lastTime;
    function update(time, jawAngle) {
        if (time === lastTime) return;
        lastTime = time;
        const [upperRim, lowerRim] = data.face.lipRims;
        const aperture = facePositions.getY(upperRim) - facePositions.getY(lowerRim);
        toothWire.material.opacity = .64 * T.MathUtils.smoothstep(aperture, .014, .13);
        toothWire.visible = toothWire.material.opacity > .005;
        const frame = Math.min(time * track.rate, track.frames - 1);
        const {xyz, rest, chinBindings} = mandible;
        for (let i = 0; i < rest.length; i += 3) {
            const [dy, dz] = jawOffset(rest[i + 1], rest[i + 2], jawAngle);
            xyz.setXYZ(i / 3, rest[i], rest[i + 1] + dy, rest[i + 2] + dz);
        }
        const face = modelPositions.array;
        for (const [index, triangle, weights] of chinBindings) {
            for (let k = 0; k < 3; k++) {
                xyz.array[index * 3 + k] = (k === 1 ? .012 : 0) +
                    triangle.reduce((sum, id, j) => sum + face[id * 3 + k] * weights[j], 0);
            }
        }
        xyz.needsUpdate = true;
        const index = Math.floor(frame);
        const next = Math.min(index + 1, track.frames - 1);
        const mix = frame - index;
        for (const {xyz, frames, lipColumns, name} of animatedParts) {
            const positions = xyz.array;
            const start = index * positions.length;
            const end = next * positions.length;
            for (let i = 0; i < positions.length; i++) {
                positions[i] = T.MathUtils.lerp(frames[start + i], frames[end + i], mix) / track.precision;
            }
            if (name === 'tongue') {
                for (let i = 0; i < positions.length; i += 3) {
                    const z = positions[i + 2];
                    const follow = T.MathUtils.smoothstep(z, .60, .99);
                    const [dy, dz] = jawOffset(positions[i + 1], z, jawAngle * follow);
                    positions[i + 1] += dy;
                    positions[i + 2] += dz;
                }
            }
            if (lipColumns) alignLipWire(toChimera, positions, lipColumns, anchors);
            xyz.needsUpdate = true;
        }
    }
    return {group: overlay, update};
}

function resize(){renderer.setSize(canvas.clientWidth,canvas.clientHeight,false);camera.aspect=canvas.clientWidth/canvas.clientHeight;camera.updateProjectionMatrix();}
new ResizeObserver(resize).observe(canvas);resize();
function draw(time, snapGaze = false){
    const jawAngle = updateFace(time);
    updateHead(time, camera, headMatrix, snapGaze);
    if (wire?.group.visible) {
        wire.group.matrixWorldNeedsUpdate = true;
        wire.update(time, jawAngle);
    }
    renderer.render(scene,camera);
}
renderer.setAnimationLoop(()=>draw(audio.currentTime));
window.renderPose=(time,angle)=>{
    renderer.setAnimationLoop(null);
    camera.position.set(8*Math.sin(angle),18.9,.22+8*Math.cos(angle));control.update();draw(time, true);
    return canvas.toDataURL('image/jpeg',.95);
};
