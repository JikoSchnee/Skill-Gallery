import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
const data=JSON.parse(document.getElementById('model').textContent);
const canvas=document.querySelector('canvas'),audio=document.querySelector('audio');
const decode=(s,C)=>new C(Uint8Array.from(atob(s),c=>c.charCodeAt(0)).buffer);
const geometry=new T.BufferGeometry();
for(const [name,size] of [['position',3],['normal',3],['uv',2]])
    geometry.setAttribute(name,new T.BufferAttribute(decode(data[name],Float32Array),size));
geometry.setIndex(new T.BufferAttribute(decode(data.indices,Uint32Array),1));
geometry.morphAttributes.position=data.targets.map(x=>new T.BufferAttribute(decode(x,Float32Array),3));
geometry.morphTargetsRelative=true;
const mouthParts=new Set(['oral cavity','tooth','tongue']),eyeParts=new Set(['eyeball','eyes']);
const interiors=new Set([...mouthParts,...eyeParts]);
const renderer=new T.WebGLRenderer({canvas,antialias:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.setClearColor(0xeaf1f2);
const scene=new T.Scene(),camera=new T.PerspectiveCamera(30,1,.1,100);
const controls=new OrbitControls(camera,canvas);
const FRONT=new T.Vector3(.35,18.91,8.15),LEFT=new T.Vector3(-4.75,18.91,6.65),RIGHT=new T.Vector3(4.75,18.91,6.65);
camera.position.copy(FRONT);controls.target.set(0,18.83,.18);controls.enablePan=false;
controls.minDistance=3;controls.maxDistance=16;controls.update();
const loader=new T.TextureLoader();
const textures=await Promise.all(data.images.map(x=>loader.loadAsync(x)));
textures.forEach(t=>{t.colorSpace=T.SRGBColorSpace;t.flipY=false;});
const materials=data.groups.map(([name,offset,count,image],i)=>{
    geometry.addGroup(offset,count,i);
    if(mouthParts.has(name))return new T.MeshBasicMaterial({name,color:{'oral cavity':0x763a4d,tooth:0xf2e4cf,tongue:0xd6818d}[name],side:T.DoubleSide});
    if(eyeParts.has(name))return new T.MeshBasicMaterial({name,map:textures[image],side:T.DoubleSide,alphaTest:.2});
    return new T.MeshBasicMaterial({name,map:textures[image],side:name.startsWith('Hair')?T.DoubleSide:T.FrontSide,alphaTest:.35,transparent:true});
});
const mesh=new T.Mesh(geometry,materials);scene.add(mesh);
// A thin lip-sync patch over YYB's very subtle MMD lip morphs. It follows the same
// CHIMERA opening, so consonants close and vowels open clearly.
const mouth=new T.Group();mouth.position.set(0,17.62,2.4);scene.add(mouth);
const lipShape=new T.Shape();
lipShape.moveTo(-1,0);lipShape.quadraticCurveTo(-.72,.18,0,.18);
lipShape.quadraticCurveTo(.72,.18,1,0);lipShape.quadraticCurveTo(.65,-1,0,-1);
lipShape.quadraticCurveTo(-.65,-1,-1,0);
const cavity=new T.Mesh(new T.ShapeGeometry(lipShape,18),new T.MeshBasicMaterial({color:0x5d2c3c,side:T.DoubleSide}));
const tongue=new T.Mesh(new T.CircleGeometry(1,28),new T.MeshBasicMaterial({color:0xde8793,side:T.DoubleSide}));
tongue.position.set(0,-.38,.01);tongue.scale.set(.52,.22,1);
mouth.add(cavity,tongue);
const innerMouth=new Set(materials.filter(x=>mouthParts.has(x.name))),innerEyes=new Set(materials.filter(x=>eyeParts.has(x.name)));
let activeMode='solid';
function setMode(mode='solid'){
    activeMode=mode;
    const xray=mode!=='solid';
    for(const material of materials){
        const inner=interiors.has(material.name);
        const wanted=inner?(xray&&(mode==='all'||(mode==='mouth'&&mouthParts.has(material.name))||(mode==='eyes'&&eyeParts.has(material.name)))):true;
        material.visible=wanted;
        material.transparent=inner?false:xray;
        material.opacity=inner?1:(xray?.22:1);
        material.alphaTest=inner?.2:(xray?.04:.35);
        material.depthWrite=!xray;
        material.needsUpdate=true;
    }
    for(const button of document.querySelectorAll('[data-view]'))
        button.setAttribute('aria-pressed',String(button.dataset.view===mode));
    mesh.renderOrder=1;
}
for(const button of document.querySelectorAll('[data-view]'))
    button.addEventListener('click',()=>setMode(button.dataset.view));
function resize(){renderer.setSize(canvas.clientWidth,canvas.clientHeight,false);camera.aspect=canvas.clientWidth/canvas.clientHeight;camera.updateProjectionMatrix();}
new ResizeObserver(resize).observe(canvas);resize();
function draw(time){
    const frame=time*30,index=Math.min(Math.floor(frame),data.weights.length-1);
    const next=Math.min(index+1,data.weights.length-1),mix=frame-index;
    const current=[];
    for(const [k,vowel] of Array.from('あいうえお').entries()){
        const weight=T.MathUtils.lerp(data.weights[index][vowel]||0,data.weights[next][vowel]||0,mix);
        mesh.morphTargetInfluences[k]=weight;current.push(weight);
    }
    const open=Math.min(1,current.reduce((sum,value)=>sum+value,0));
    mouth.visible=activeMode!=='eyes'&&open>.012;
    mouth.scale.set(.16+.016*current[1]-.01*current[2],.012+.16*open,1);
    tongue.visible=open>.18;
    renderer.render(scene,camera);
}
renderer.setAnimationLoop(()=>draw(audio.currentTime));
window.setMode=setMode;
window.renderPose=(time,angle,mode)=>{
    renderer.setAnimationLoop(null);
    if(mode)setMode(mode);
    const t=Math.max(-1,Math.min(1,angle)),to=t<0?LEFT:RIGHT;
    camera.position.lerpVectors(FRONT,to,Math.abs(t));controls.update();draw(time);
    return canvas.toDataURL('image/jpeg',.95);
};
setMode('solid');
