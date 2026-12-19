import {pickingStation} from './picking.js';
import {makePose} from './pose.js';
import {canonScore} from './canon.js';
import {makeStage} from './stage.js';
import {makePost} from './post.js';
import {makeDirector} from './director.js';
import {makeOverlay} from './overlay.js';
import {makeSkin,SKINS} from './skin.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
const chords={C:{frets:'x 3 2 0 1 0',fingers:'  3 2   1',notes:[[3,5,3],[2,4,2],[1,2,1]]},G:{frets:'3 2 0 0 0 3',fingers:'2 1       3',notes:[[3,6,2],[2,5,1],[3,1,3]]},D:{frets:'x x 0 2 3 2',fingers:'      1 3 2',notes:[[2,3,1],[3,2,3],[2,1,2]]},Am:{frets:'x 0 2 2 1 0',fingers:'    2 3 1',notes:[[2,4,2],[2,3,3],[1,2,1]]},Em:{frets:'0 2 2 0 0 0',fingers:'  2 3',notes:[[2,5,2],[2,4,3]]}};
Object.assign(chords,{
  A:{frets:'x 0 2 2 2 0',fingers:'    1 2 3',notes:[[2,4,1],[2,3,2],[2,2,3]]},
  Bm:{frets:'x 2 x 4 3 x',fingers:'  1   3 2',notes:[[2,5,1],[3,2,2],[4,3,3]]},
  'F#m':{frets:'2 x x 2 2 x',fingers:'1     2 3',notes:[[2,6,1],[2,3,2],[2,2,3]]}
});
const view=document.querySelector('#view'),status=document.querySelector('#status');const scene=new THREE.Scene();scene.background=new THREE.Color('#dedbd2');const camera=new THREE.PerspectiveCamera(35,1,.01,1000);camera.position.set(-11,6,58);const renderer=new THREE.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.outputColorSpace=THREE.SRGBColorSpace;view.append(renderer.domElement);const hemi=new THREE.HemisphereLight(0xffffff,0x827a70,2.2);scene.add(hemi);const light=new THREE.DirectionalLight(0xffffff,2);light.position.set(2,4,8);scene.add(light);const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.target.set(-11,0,0);
// Front view of a right-handed player: the nut lies to the viewer's right.
const instrument = new THREE.Group();
instrument.scale.x = -1;
scene.add(instrument);
const start=-4.5;
const scaleLength=8.5/(1-2**(-5/12));
const unitsPerMM=scaleLength/648;
const bridge=start+scaleLength;
const pickingX=start+scaleLength*.84;
const fretX=n=>start+scaleLength*(1-2**(-n/12));
const spread=x=>.36+(52.5*unitsPerMM/5-.36)*(x-start)/scaleLength;
const stringYAt=(n,x)=>(n-3.5)*spread(x);
const height=x=>.13+.30*(x-start)/scaleLength;
// 世界坐标锚点：instrument 在 X 方向做了镜像，页面上的 x 取反。
const worldPoint=(x,y,z)=>new THREE.Vector3(-x,y,z);
const anchors={
  nut:worldPoint(start,0,height(start)),
  bridge:worldPoint(bridge,0,height(bridge)),
  pick:worldPoint(pickingX,0,height(pickingX)),
  fret:worldPoint(fretX(2.5),0,height(fretX(2.5))),
  fretHand:worldPoint(fretX(2.5),-.45,.95),
  pickHand:worldPoint(pickingX,.25,1.35),
  body:worldPoint(start+scaleLength*.93,0,0),
  center:new THREE.Vector3(-17,0,0),
};
// Landmarks measured on the original Mint mesh, in its Y-up frame.
const along=scaleLength/(.6275+.63), across=42*unitsPerMM/.0925;
const loader=new GLTFLoader();
loader.load('./electric.glb',({scene:guitar})=>{
  guitar.matrixAutoUpdate=false;
  guitar.matrix.set(0,-along,0,start+.6275*along, -across,0,0,0, 0,0,along,.04-.0408*along, 0,0,0,1);
  instrument.add(guitar);
},undefined,()=>{document.querySelector('#description').textContent='电吉他模型加载失败，请刷新。'});
const metal=new THREE.MeshStandardMaterial({color:0xbfbab2,metalness:.55,roughness:.4});
function rod(a,b,r){
  const delta=b.clone().sub(a);
  const mesh=new THREE.Mesh(new THREE.CylinderGeometry(r,r,delta.length(),8),metal);
  mesh.position.copy(a).lerp(b,.5);mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),delta.normalize());
  instrument.add(mesh);return mesh;
}
for(let n=1;n<=22;n++){
  const x=fretX(n),w=spread(x)*2.5+.13;
  rod(new THREE.Vector3(x,-w,.065),new THREE.Vector3(x,w,.065),.021);
}
const fretTop=.065+.021;
const radiusOf=n=>.009+.004*n;
const fingerTop=n=>.048+2*radiusOf(n);
// Mesh-space centres of the inline tuners, from high E to low E.
const tunerCentres=[[.02525,.8809],[.0104,.83595],[-.0096,.79045],
  [-.02755,.7469],[-.04695,.69815],[-.0655,.6532]];
function windTuner(n){
  const [u,v]=tunerCentres[n-1];
  const cx=start+(.6275-v)*along, cy=-u*across;
  const shaft=.007*across, wire=radiusOf(n), r=shaft+wire;
  const nut=new THREE.Vector3(start,stringYAt(n,start),height(start));
  const dx=nut.x-cx, dy=nut.y-cy;
  const angle=Math.atan2(dy,dx)-Math.acos(r/Math.hypot(dx,dy));
  const z=.04+(.039-.0408)*along;
  if(n===6){
    // The source mesh has five raised shafts; complete the row at its bass end.
    rod(new THREE.Vector3(cx,cy,-.22),new THREE.Vector3(cx,cy,.38),shaft);
  }
  function onPost(t){
    const a=angle-2*Math.PI*t;
    return new THREE.Vector3(cx+r*Math.cos(a),cy+r*Math.sin(a),z+t*2.3*wire);
  }
  rod(nut,onPost(0),wire);
  class Wrap extends THREE.Curve {getPoint(t){return onPost(t)}}
  instrument.add(new THREE.Mesh(new THREE.TubeGeometry(new Wrap(),48,wire,8,false),metal));
}
for(let n=1;n<=6;n++)windTuner(n);
const strings=[];
for(let n=1;n<=6;n++){

  // Subdivide along the length so only the speaking portion can move.
  const rings=[...new Set([
    ...Array.from({length:97},(_,i)=>i/96),
    ...Array.from({length:22},(_,i)=>(fretX(i+1)-start)/scaleLength),
    ...Array.from({length:22},(_,i)=>(fretX(i+1)-.2-start)/scaleLength),
    (pickingX-start)/scaleLength
  ])].sort((a,b)=>a-b);
  const segments=rings.length-1, radius=.009+.004*n;
  const geometry=new THREE.CylinderGeometry(radius,radius,1,8,segments,true);
  geometry.rotateZ(-Math.PI/2);
  const points=geometry.attributes.position;
  const fractions=[];
  for(let i=0;i<points.count;i++){
    const fraction=rings[Math.round((points.getX(i)+.5)*segments)];
    fractions.push(fraction);
    const x=start+fraction*scaleLength;
    points.setXYZ(i,x,stringYAt(n,x)+points.getY(i),height(x)+points.getZ(i));
  }
  const baseline=points.array.slice();
  const stringMesh=new THREE.Mesh(geometry,metal.clone());
  stringMesh.material.emissive=new THREE.Color(0xffd6a0);
  stringMesh.material.emissiveIntensity=0;
  instrument.add(stringMesh);
  let vibration=null, press=null, previous=null, target=0, phase=1, dirty=false, energy=0;
  // The pressed string passes over the preceding fret, under the fingertip,
  // then over the sounding fret and on to the fixed bridge saddle.
  function depression(fret,x){
    if(!fret)return 0;
    const wire=fretX(fret), finger=wire-.2, before=fretX(fret-1);
    const depth=at=>fretTop+radius-height(at);
    const pad=.048+radius-height(finger);
    const prior=fret===1?0:depth(before);
    if(x<before)return prior*(x-start)/(before-start);
    if(x<finger)return THREE.MathUtils.lerp(prior,pad,(x-before)/(finger-before));
    if(x<wire)return THREE.MathUtils.lerp(pad,depth(wire),(x-finger)/(wire-finger));
    return depth(wire)*(bridge-x)/(bridge-wire);
  }
  strings[n]={
    mesh:stringMesh,
    material:stringMesh.material,
    get energy(){return energy},
    press(fret,retain=false,immediate=false){
      if(retain&&target===fret)return;
      previous=press;target=fret;phase=immediate?1:0;dirty=true;
      if(immediate)press=target?{fret:target,amount:1}:null;
    },
    release(fret,now,frequency){
      vibration={node:(fretX(fret)-start)/scaleLength,now,frequency};
    },
    update(now,dt){
      if(!vibration&&!dirty&&phase===1){energy=0;return;}
      if(phase<1){
        phase=Math.min(1,phase+dt/.42);
        if(phase<.22&&previous)press={fret:previous.fret,amount:previous.amount*(1-phase/.22)};
        else press=target?{fret:target,amount:Math.max(0,(phase-.78)/.22)}:null;
      }
      dirty=false;
      const t=vibration?(now-vibration.now)/1000:2;
      const {node,frequency}=vibration??{node:0,frequency:0};
      // Slow the visible oscillation to remain legible at screen refresh rates.
      const amplitude=t<1.3?.17*Math.exp(-3.8*t)*Math.cos(2*Math.PI*(7+Math.log2(frequency/82.4))*t):0;
      energy=vibration&&t<1.3?Math.exp(-3.0*t):0;
      const pickFraction=(pickingX-start)/scaleLength;
      for(let i=0;i<points.count;i++){
        const x=fractions[i];
        const shape=Math.max(0,Math.min((x-node)/(pickFraction-node),(1-x)/(1-pickFraction)));
        points.setZ(i,baseline[3*i+2]+(press?press.amount*depression(press.fret,start+x*scaleLength):0));
        points.setY(i,baseline[3*i+1]+amplitude*shape);
      }
      points.needsUpdate=true;
      if(t>=1.3)vibration=null;
    }
  };
}
let pose, picking, skin;
// ---------- 演出模式 ----------
const score=canonScore();
const stage=makeStage({scene,camera,anchors,lights:[hemi,light],strings});
const post=makePost({scene,camera,renderer,view});
const director=makeDirector({camera,anchors});
const overlay=makeOverlay(view);
let performing=false;
// 按时间推出当前和弦、段落与和弦序号，字幕和进度都以此为准。
function stateAt(t){
  let note=null;
  for(const item of score){if(item.at<=t+.45)note=item;else break}
  return note?{chord:note.chord,pass:note.pass,index:note.i}:{chord:'D',pass:0,index:0};
}
function enterStage(){
  if(performing)return;
  performing=true;
  document.body.classList.add('stage-mode');
  controls.enabled=false;
  stage.enter();post.enter();overlay.show(true);
  resize();
}
function exitStage(){
  if(!performing)return;
  performing=false;
  document.body.classList.remove('stage-mode');
  stage.exit();post.exit();overlay.show(false);
  controls.enabled=true;
  camera.fov=35;camera.up.set(0,1,0);camera.zoom=1;camera.updateProjectionMatrix();
  camera.position.set(-11,6,58);controls.target.set(-11,0,0);controls.update();
  resize();
}
function startPerformance(offset=0){
  if(!picking)return;
  picking.stop();
  director.reset();
  picking.loop=loopToggle.checked;
  enterStage();
  picking.start(offset);
}
function stopPerformance(){picking?.stop();exitStage()}
const contact=(f,s)=>new THREE.Vector3(fretX(f)-.2,stringYAt(s,fretX(f)-.2),fingerTop(s));
const markers=new THREE.Group();instrument.add(markers);let selected='C';const buttons=document.querySelector('#buttons');function select(name){const old=selected;selected=name;const c=chords[name];document.querySelector('#name').textContent=name;document.querySelector('#diagram').textContent=`弦   6 5 4 3 2 1\n品   ${c.frets}\n指   ${c.fingers}`;document.querySelector('#description').textContent='圆点标出按弦位置。x 不弹 · 0 空弦；1–3 表示手指。';while(markers.children.length)markers.remove(markers.children[0]);for(const [f,s,num] of c.notes){const m=new THREE.Mesh(new THREE.SphereGeometry(.14,20,12),new THREE.MeshStandardMaterial({color:['','#dd6e48','#d09f41','#73a28e'][num]}));m.position.copy(contact(f,s));markers.add(m)}if(old!==name||!pose){
    const anchored=(old==='Am'&&name==='C')||(old==='C'&&name==='Am');
    for(let n=1;n<=6;n++)strings[n].press(Number(c.frets.split(' ')[6-n])||0,anchored&&(n===2||n===4),!pose);
  }pose?.select(name);for(const b of buttons.children)b.classList.toggle('active',b.textContent===name)}for(const name of Object.keys(chords)){const b=document.createElement('button');b.textContent=name;b.onclick=()=>select(name);buttons.append(b)}select('C');
new GLTFLoader().load('./hand.glb',g=>{
  // 皮肤要在克隆拨弦手之前装好：两只手共用同一份材质实例。
  skin=makeSkin(g.scene);
  const pickingRig=new THREE.Group();picking=pickingStation(pickingRig,g.scene,g.animations,()=>chords[selected].frets.split(' '),strings,spread(pickingX)/.36,{chords,select});pickingRig.position.set(pickingX-8,0,height(pickingX)-.13);
  instrument.add(pickingRig);
  const fretRig=new THREE.Group();instrument.add(fretRig);
  fretRig.scale.y=spread(fretX(2))/.36;fretRig.position.z=fingerTop(3)-.145;
  pose=makePose(g.scene,fretRig);pose.select(selected,true);status.textContent='拖动旋转 · 滚动缩放';
  picking.hooks.note=()=>{stage.note(1);post.pulse(.1)};
  picking.hooks.chord=()=>stage.sweep();
  picking.hooks.end=()=>exitStage();
  document.querySelector('#stagePlay').disabled=false;
  const params=new URLSearchParams(location.search);
  if(params.get('skin'))setSkin(params.get('skin'));
  if(params.get('stage'))startPerformance(Number(params.get('seek')||0));
  if(params.get('freeze')){
    const t=Number(params.get('freeze'));
    enterStage();picking.freeze(t);select(stateAt(t).chord);
  }
},undefined,()=>status.textContent='模型加载失败，请检查文件。');
const fixedSpecs=[
  {id:'fixedView1',position:[-9.6917,6.9333,6.9153],target:[-4.8416,2.6315,3.2487],zoom:.7944},
  {id:'fixedView2',position:[17.3492,.2384,3.4412],target:[-18.6666,-2.3586,-6.337],zoom:.7944}
];
const fixedViews=fixedSpecs.map(spec=>{
  const element=document.getElementById(spec.id);
  const fixedCamera=new THREE.PerspectiveCamera(35,1,.01,1000);
  fixedCamera.position.fromArray(spec.position);
  fixedCamera.lookAt(...spec.target);
  fixedCamera.zoom=spec.zoom;
  const fixedRenderer=new THREE.WebGLRenderer({antialias:true});
  fixedRenderer.setPixelRatio(Math.min(devicePixelRatio,2));
  fixedRenderer.outputColorSpace=THREE.SRGBColorSpace;
  element.append(fixedRenderer.domElement);
  const resizeFixed=()=>{
    const width=element.clientWidth,height=element.clientHeight;
    fixedRenderer.setSize(width,height,false);
    fixedCamera.aspect=width/height;
    fixedCamera.updateProjectionMatrix();
  };
  new ResizeObserver(resizeFixed).observe(element);
  resizeFixed();
  return {fixedCamera,fixedRenderer};
});
function resize(){const w=view.clientWidth,h=view.clientHeight;renderer.setSize(w,h,false);camera.aspect=w/h;if(!performing)camera.zoom=Math.min(1,w/h/1.35);camera.updateProjectionMatrix();post?.resize()}new ResizeObserver(resize).observe(view);resize();const clock=new THREE.Clock();function animate(){requestAnimationFrame(animate);const dt=clock.getDelta();pose?.update(dt);picking?.update(dt);skin?.update(dt);const now=performance.now();for(let n=1;n<=6;n++)strings[n].update(now,dt);stage.update(dt);if(performing){const t=picking?.clock()??null;const loop=picking?.loop??false;const frame=director.update(t??0,loop);post.setFocus(frame.focusDistance,frame.aperture);post.setLook({fade:t===null?0:frame.fade,leak:frame.leak,aberration:frame.aberration});overlay.update({...stateAt(t??0),shotLabel:frame.label,shotNumber:frame.index,progress:frame.progress,cycle:frame.cycle,loop,fade:t===null?0:frame.fade});post.render(dt);return}controls.update();renderer.render(scene,camera);for(const {fixedCamera,fixedRenderer} of fixedViews)fixedRenderer.render(scene,fixedCamera)}animate();

const viewpoints=[
  ['全景',[-11,0,0],[-11,6,58]],
  ['正面',[-pickingX,0,.6],[-pickingX,0,12]],
  ['演奏者俯视',[-pickingX,0,.6],[-pickingX-.2,10,-3]],
  ['琴桥侧面',[-pickingX,0,.6],[-pickingX-11,.8,1.8]]
];
for (const [label,focus,eye] of viewpoints) {
  const button=document.createElement('button');
  button.textContent=label;
  button.onclick=()=>{
    controls.target.fromArray(focus);
    camera.position.fromArray(eye);
    controls.update();
  };
  document.querySelector('#views').append(button);
}

const cameraValues=document.querySelector('#cameraValues');
const copyCamera=document.querySelector('#copyCamera');
const copyCameraStatus=document.querySelector('#copyCameraStatus');
function cameraParameters(){
  const vector=value=>value.toArray().map(n=>Number(n.toFixed(4)));
  return {position:vector(camera.position),target:vector(controls.target),zoom:Number(camera.zoom.toFixed(4))};
}
function showCameraParameters(){
  cameraValues.textContent=JSON.stringify(cameraParameters(),null,2);
}
controls.addEventListener('change',showCameraParameters);
new ResizeObserver(showCameraParameters).observe(view);
showCameraParameters();
copyCamera.addEventListener('click',async()=>{
  try {
    await navigator.clipboard.writeText(JSON.stringify(cameraParameters(),null,2));
    copyCameraStatus.textContent='已复制';
  } catch {
    copyCameraStatus.textContent='复制失败，可手动选中上方参数复制';
  }
});

// ---------- 皮肤切换 ----------
const skinButtons=document.querySelector('#skins');
const skinSelect=document.querySelector('#stageSkin');
function setSkin(name){
  if(!SKINS[name])return;
  skin?.set(name);
  for(const b of skinButtons.children)b.classList.toggle('active',b.dataset.skin===name);
  if(skinSelect)skinSelect.value=name;
}
for(const [name,meta] of Object.entries(SKINS)){
  const b=document.createElement('button');
  b.type='button';b.dataset.skin=name;b.textContent=meta.label;
  b.onclick=()=>setSkin(name);
  skinButtons.append(b);
}
setSkin('default');
skinSelect?.addEventListener('change',()=>setSkin(skinSelect.value));

// ---------- 演出模式界面 ----------
const stagePlay=document.querySelector('#stagePlay');
const stageAspect=document.querySelector('#stageAspect');
const loopToggle=document.querySelector('#stageLoop');
stagePlay.addEventListener('click',()=>startPerformance());
// 循环开关可以随时切换：关掉后当前这一圈播完就收束退出。
loopToggle.addEventListener('change',()=>{if(picking)picking.loop=loopToggle.checked});
document.querySelector('#stageStop').addEventListener('click',()=>stopPerformance());
document.querySelector('#stageExit').addEventListener('click',()=>stopPerformance());
stageAspect.addEventListener('change',()=>{
  view.classList.toggle('ratio-43',stageAspect.value==='4:3');
  resize();
});
document.addEventListener('keydown',event=>{
  if(!performing)return;
  if(event.key==='Escape')stopPerformance();
});
