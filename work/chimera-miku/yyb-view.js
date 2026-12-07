import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
const data=JSON.parse(document.getElementById('model').textContent);
function decode(s,C){return new C(Uint8Array.from(atob(s),c=>c.charCodeAt(0)).buffer);}
const geo=new T.BufferGeometry();
for(const [key,size] of [['position',3],['normal',3],['uv',2]]) geo.setAttribute(key,new T.BufferAttribute(decode(data[key],Float32Array),size));
geo.setIndex(new T.BufferAttribute(decode(data.indices,Uint32Array),1));
geo.morphAttributes.position=data.targets.map(x=>new T.BufferAttribute(decode(x,Float32Array),3));
geo.morphTargetsRelative=true;
const canvas=document.querySelector('canvas'),audio=document.querySelector('audio');
const renderer=new T.WebGLRenderer({canvas,antialias:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.setClearColor(0xedf2f4);
const scene=new T.Scene(),camera=new T.PerspectiveCamera(30,1,.1,100);
const control=new OrbitControls(camera,canvas);
control.target.set(0,18.83,.22);camera.position.set(.35,18.9,8.3);control.update();control.enablePan=false;control.minDistance=3;control.maxDistance=16;
const loader=new T.TextureLoader();
const textures=await Promise.all(data.images.map(x=>loader.loadAsync(x)));
textures.forEach(t=>{t.colorSpace=T.SRGBColorSpace;t.flipY=false;});
const materials=data.groups.map(([name,offset,count,texture],i)=>{
 geo.addGroup(offset,count,i);
 return new T.MeshBasicMaterial({name,map:textures[texture],side:T.DoubleSide,alphaTest:.45});
});
const mesh=new T.Mesh(geo,materials);scene.add(mesh);
function resize(){renderer.setSize(canvas.clientWidth,canvas.clientHeight,false);camera.aspect=canvas.clientWidth/canvas.clientHeight;camera.updateProjectionMatrix();}
new ResizeObserver(resize).observe(canvas);resize();
function draw(t){
 const frame=Math.min(t*30,data.weights.length-1),i=Math.floor(frame),mix=frame-i;
 data.weights[i].forEach((w,k)=>mesh.morphTargetInfluences[k]=T.MathUtils.lerp(w,data.weights[Math.min(i+1,data.weights.length-1)][k],mix));
 renderer.render(scene,camera);
}
renderer.setAnimationLoop(()=>draw(audio.currentTime));
window.renderPose=(t,angle)=>{renderer.setAnimationLoop(null);camera.position.set(8*Math.sin(angle),18.9,.22+8*Math.cos(angle));control.update();draw(t);return canvas.toDataURL('image/jpeg',.95);};
audio.controls=true;
