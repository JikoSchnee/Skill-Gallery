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
const materialArray=[];
const interior=new Set(['eyeball','oral cavity','eyes','tooth','tongue']);
data.groups.forEach(([name,offset,count,image],i)=>{
    geometry.addGroup(offset,count,i*2);
    const map=materialArray.length,left=materialArray.length+1;
    materialArray.push(null,null);
    geometry.addGroup(offset,count,left);
    data.groups[i].push(map,left);
});
const renderer=new T.WebGLRenderer({canvas,antialias:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,2));
renderer.setClearColor(0xeaf1f2);renderer.localClippingEnabled=true;
const keepLeft=new T.Plane(new T.Vector3(-1,0,0),.12);
const keepRight=new T.Plane(new T.Vector3(1,0,0),.12);
const scene=new T.Scene(),camera=new T.PerspectiveCamera(30,1,.1,100);
const controls=new OrbitControls(camera,canvas);
controls.target.set(0,18.83,.18);
const FRONT=new T.Vector3(.35,18.91,8.15),LEFT=new T.Vector3(-4.75,18.91,6.65),RIGHT=new T.Vector3(4.75,18.91,6.65);
camera.position.copy(FRONT);controls.enablePan=false;controls.minDistance=3;controls.maxDistance=16;controls.update();
scene.add(new T.HemisphereLight(0xffffff,0x8aa5a6,2.8));
const light=new T.DirectionalLight(0xffffff,1.6);light.position.set(-4,7,8);scene.add(light);
const loader=new T.TextureLoader();
const textures=await Promise.all(data.images.map(x=>loader.loadAsync(x)));
textures.forEach(t=>{t.colorSpace=T.SRGBColorSpace;t.flipY=false;});
const hidden=new T.MeshBasicMaterial({visible:false});
const skinWire=new T.MeshBasicMaterial({color:0x268e96,wireframe:true,transparent:true,opacity:.19,
    depthWrite:false,side:T.DoubleSide,clippingPlanes:[keepLeft]});
const surfaceByName={
    'oral cavity':new T.MeshBasicMaterial({color:0x783d55,side:T.DoubleSide,clippingPlanes:[keepLeft]}),
    tooth:new T.MeshBasicMaterial({color:0xf1e5d2,side:T.DoubleSide,clippingPlanes:[keepLeft]}),
    tongue:new T.MeshBasicMaterial({color:0xd88591,side:T.DoubleSide,clippingPlanes:[keepLeft]})
};
const surface=data.groups.map(([name,offset,count,image,map,left],i)=>{
    const texture=textures[image];
    materialArray[map]=new T.MeshBasicMaterial({name,map:texture,side:name.startsWith('Hair')?T.DoubleSide:T.FrontSide,alphaTest:.35,clippingPlanes:[keepRight]});
    materialArray[left]=interior.has(name)?(surfaceByName[name]||new T.MeshBasicMaterial({map:texture,side:T.DoubleSide,alphaTest:.15})):
        (['body01','face01','face02'].includes(name)?skinWire:hidden);
    return materialArray[map];
});
const mesh=new T.Mesh(geometry,materialArray);scene.add(mesh);
const groupGeometry=([,offset,count])=>{
    const g=new T.BufferGeometry();
    for(const [name,size] of [['position',3],['normal',3]])
        g.setAttribute(name,geometry.getAttribute(name));
    g.setIndex(new T.BufferAttribute(geometry.index.array.slice(offset,offset+count),1));
    return g;
};
for(const [name,offset,count] of data.groups){
    if(interior.has(name)||['body01','face01','face02'].includes(name))continue;
    const hair=name.startsWith('Hair'),detail=/^(Facial|HL)/.test(name);
    const lines=new T.LineSegments(new T.EdgesGeometry(groupGeometry([name,offset,count]),hair?58:32),
        new T.LineBasicMaterial({color:hair?0x42aeb4:0x176f78,transparent:true,opacity:hair?.18:(detail?.32:.64),
            depthWrite:false,clippingPlanes:[keepLeft]}));
    scene.add(lines);
}
function resize(){renderer.setSize(canvas.clientWidth,canvas.clientHeight,false);camera.aspect=canvas.clientWidth/canvas.clientHeight;camera.updateProjectionMatrix();}
new ResizeObserver(resize).observe(canvas);resize();
function draw(time){
    const frame=time*data.morphRate,index=Math.min(Math.floor(frame),data.weights.length-1);
    const next=Math.min(index+1,data.weights.length-1),mix=frame-index;
    for(const [vowel,k] of Array.from('あいうえお').entries()){
        mesh.morphTargetInfluences[k]=T.MathUtils.lerp(data.weights[index][vowel]||0,data.weights[next][vowel]||0,mix);
    }
    renderer.render(scene,camera);
}
renderer.setAnimationLoop(()=>draw(audio.currentTime));
window.renderPose=(time,angle)=>{
    renderer.setAnimationLoop(null);
    const t=Math.max(-1,Math.min(1,angle)),to=t<0?LEFT:RIGHT;
    camera.position.lerpVectors(FRONT,to,Math.abs(t));controls.update();draw(time);
    return canvas.toDataURL('image/jpeg',.95);
};
