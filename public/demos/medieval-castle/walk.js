import * as THREE from 'three';
import { applyGraphite } from './graphite.js';

function traveler() {
  const root=new THREE.Group(), legs=[], arms=[];
  function part(parent,geometry,name,x,y,z) {
    const obj=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({name}));
    obj.position.set(x,y,z); parent.add(obj); return obj;
  }
  function ball(p,r,x,y,z,name) {return part(p,new THREE.SphereGeometry(r,12,10),name,x,y,z);}
  function tube(p,top,base,h,x,y,z,name) {return part(p,new THREE.CylinderGeometry(top,base,h,12),name,x,y,z);}
  for(const side of [-1,1]){
    const hip=new THREE.Group(); root.add(hip); hip.position.set(side*.32,1.65,0);
    tube(hip,.24,.19,1.32,0,-.67,0,'timber');
    const boot=ball(hip,.31,0,-1.38,-.11,'recess'); boot.scale.set(.82,.84,1.45); legs.push(hip);
    const shoulder=new THREE.Group();root.add(shoulder);shoulder.position.set(side*.63,2.9,0);
    tube(shoulder,.21,.16,.94,0,-.45,0,'timber');ball(shoulder,.18,0,-.95,0,'coping');arms.push(shoulder);
  }
  tube(root,.46,.69,1.3,0,2.18,0,'limestone');
  tube(root,.35,.81,.96,0,2.7,.04,'lauze');
  ball(root,.43,0,3.57,0,'coping').scale.y=1.12;
  ball(root,.46,0,3.78,.045,'timber').scale.y=.72;
  return {root:applyGraphite(root), pose(a){legs.forEach((l,i)=>{l.rotation.x=a*(i?1:-1);arms[i].rotation.x=-l.rotation.x*.7;});}};
}

export function createWalk(scene, solids, viewport, invalidate) {
  const camera=new THREE.PerspectiveCamera(65,1,.12,650);
  const avatar=traveler();scene.add(avatar.root);avatar.root.visible=false;
  const position=new THREE.Vector3(-9,12,46), ray=new THREE.Raycaster();
  const up=new THREE.Vector3(0,1,0), down=new THREE.Vector3(0,-1,0);
  const keys=new Set(), stick=new THREE.Vector2();
  let active=false,first=false,yaw=-.85,pitch=-.09,phase=0,last=0;
  const eye=new THREE.Vector3(), forward=new THREE.Vector3();
  const toggle=document.querySelector('#person'), pad=document.querySelector('#pad'), knob=pad.firstElementChild;
  const entries=solids.map(mesh=>({mesh,bounds:new THREE.Box3().setFromObject(mesh,true)}));
  function hit(origin,direction,far,ground=false){
    ray.set(origin,direction);ray.far=far;
    const end=origin.clone().addScaledVector(direction,far);
    const bounds=new THREE.Box3().setFromPoints([origin,end]).expandByScalar(.01);
    const candidates=entries.filter(e=>e.bounds.intersectsBox(bounds)).map(e=>e.mesh);
    const hits=ray.intersectObjects(candidates,false);
    return ground ? hits.find(h=>h.face.normal.y>.65) : hits[0];
  }
  function step(dx,dz){
    const distance=Math.hypot(dx,dz);if(!distance)return;
    const dir=new THREE.Vector3(dx/distance,0,dz/distance);
    const next=position.clone().add(new THREE.Vector3(dx,0,dz));
    let floor=-Infinity;
    for(const [x,z] of [[0,0],[.36,0],[-.36,0],[0,.36],[0,-.36]]){
      const g=hit(next.clone().add(new THREE.Vector3(x,1.52,z)),down,4.65,true);
      if(!g || Math.abs(g.face.normal.y)<.6)return;
      floor=Math.max(floor,g.point.y);
    }
    for(const offset of [-.42,0,.42]){
      const origin=position.clone().add(new THREE.Vector3(dir.z*offset,1.62,-dir.x*offset));
      if(hit(origin,dir,distance+.5)||hit(origin.addScaledVector(up,1.65),dir,distance+.5))return;
    }
    position.set(next.x,floor,next.z);
  }
  function view(){
    eye.copy(position).y+=3.57;
    forward.set(-Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),-Math.cos(yaw)*Math.cos(pitch));
    camera.position.copy(eye);
    avatar.root.position.copy(position); avatar.root.visible=active&&!first;
    if(!first){
      const back=forward.clone().multiplyScalar(-10).addScaledVector(up,2);
      const length=back.length();back.normalize();
      const obstruction=hit(eye,back,length+.4);
      camera.position.addScaledVector(back,obstruction?Math.max(0,obstruction.distance-.45):length);
      if(camera.position.distanceTo(eye)<1)avatar.root.visible=false;
    }
    camera.lookAt(eye.clone().addScaledVector(forward,5).addScaledVector(up,first?0:-1.25));
  }
  function tick(now){
    const dt=Math.min(.045,(now-last)/1000||0);last=now;
    let x=stick.x+Number(keys.has('d')||keys.has('arrowright'))-Number(keys.has('a')||keys.has('arrowleft'));
    let z=-stick.y+Number(keys.has('w')||keys.has('arrowup'))-Number(keys.has('s')||keys.has('arrowdown'));
    const mag=Math.max(1,Math.hypot(x,z)), speed=10*dt/mag;
    const dx=(x*Math.cos(yaw)-z*Math.sin(yaw))*speed,dz=(-x*Math.sin(yaw)-z*Math.cos(yaw))*speed;
    const before=position.clone();step(dx,0);step(0,dz);
    const travel=position.distanceTo(before);
    if(travel>.001){phase+=travel*1.45;avatar.root.rotation.y=Math.atan2(-dx,-dz);}
    avatar.pose(travel>.001?Math.sin(phase)*.46:0);view();
  }
  function switchPerson(){first=!first;toggle.textContent=first?'切到第三人称':'切到第一人称';view();invalidate();}
  function clear(){keys.clear();stick.set(0,0);knob.style.transform='';}
  window.addEventListener('blur',clear);
  document.addEventListener('visibilitychange',clear);
  function set(on){
    active=on;clear();last=performance.now();
    if(on){viewport.focus({preventScroll:true});view();}else avatar.root.visible=false;
    invalidate();
  }
  window.addEventListener('keydown',e=>{
    if(!active)return;
    const k=e.key.toLowerCase();
    if(['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright'].includes(k)){e.preventDefault();keys.add(k);}
    if(k==='v'&&!e.repeat)switchPerson();
  });
  window.addEventListener('keyup',e=>keys.delete(e.key.toLowerCase()));
  toggle.onclick=switchPerson;
  function drag(element,onMove,onEnd){
    let id=null,startX,startY;
    element.addEventListener('pointerdown',e=>{
      if(!active||id!==null)return;
      id=e.pointerId;startX=e.clientX;startY=e.clientY;element.setPointerCapture(id);
      if(element===pad)onMove(0,0,e);
    });
    element.addEventListener('pointermove',e=>{
      if(e.pointerId!==id)return;onMove(e.clientX-startX,e.clientY-startY,e);
      startX=e.clientX;startY=e.clientY;
    });
    element.addEventListener('lostpointercapture',e=>{if(e.pointerId===id){id=null;onEnd();}});
  }
  drag(viewport,(x,y)=>{yaw-=x*.006;pitch=THREE.MathUtils.clamp(pitch-y*.005,-1.15,1.15);},()=>{});
  drag(pad,(_x,_y,e)=>{
    const b=pad.getBoundingClientRect();stick.set((e.clientX-b.left-b.width/2)/30,(e.clientY-b.top-b.height/2)/30).clampLength(0,1);
    knob.style.transform='translate('+stick.x*24+'px,'+stick.y*24+'px)';
  },()=>{stick.set(0,0);knob.style.transform='';});
  return {camera,set,tick,get active(){return active;}};
}
