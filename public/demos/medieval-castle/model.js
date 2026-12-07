import * as THREE from 'three';
import { surfaces } from './surfaces.js';

const tau = 2 * Math.PI;
const material = {};
for (const [name, data] of Object.entries(surfaces)) {
  const map = new THREE.TextureLoader().load('data:image/jpeg;base64,' + data);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  material[name] = new THREE.MeshStandardMaterial({ name, map, roughness: .97, side: THREE.DoubleSide });
}
for (const [name,color] of Object.entries({ timber: 0x66503b, recess: 0x302c26, coping: 0xc4b18f, leaf: 0x63774d, hedge: 0x728153 })) {
  material[name] = new THREE.MeshStandardMaterial({ name, color, roughness: 1 });
}

function group(parent, name, x=0, y=0, z=0, yaw=0) {
  const node = new THREE.Group();
  node.name = name;
  node.position.set(x,y,z);
  node.rotation.y = yaw;
  parent.add(node);
  return node;
}

function mesh(parent, geometry, surface, x=0, y=0, z=0) {
  // Use modelling units for the repeat so neighbouring wall sections share a stone scale.
  if (surfaces[surface]) {
    const points = geometry.attributes.position, normals = geometry.attributes.normal;
    const uv = [];
    for (let i=0; i<points.count; i++) {
      const nx=Math.abs(normals.getX(i)), ny=Math.abs(normals.getY(i)), nz=Math.abs(normals.getZ(i));
      const horizontal = ny > .85;
      const scale = surface === 'lauze' ? 10 : 19;
      const u = geometry.type === 'CylinderGeometry' && !horizontal
        ? geometry.attributes.uv.getX(i)*tau*geometry.parameters.radiusTop
        : nx>nz && !horizontal ? points.getZ(i) : points.getX(i);
      uv.push(u/scale,(horizontal ? points.getZ(i) : points.getY(i))/scale);
    }
    geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  }
  const object=new THREE.Mesh(geometry,material[surface]);
  object.position.set(x,y,z);
  object.castShadow=object.receiveShadow=true;
  parent.add(object);
  return object;
}
function box(p,w,h,d,x,y,z,s='limestone') {
  return mesh(p,new THREE.BoxGeometry(w,h,d),s,x,y,z);
}
function cylinder(p,rt,rb,h,x,y,z,s='limestone') {
  return mesh(p,new THREE.CylinderGeometry(rt,rb,h,64),s,x,y,z);
}
function triangles(p,faces,s) {
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(faces.flat(2),3));
  g.computeVertexNormals();
  return mesh(p,g,s);
}
function terrace(p,outline,top,base,surface) {
  const pts=outline.map(([x,z])=>[x,top,z]);
  const cap=THREE.ShapeUtils.triangulateShape(outline.map(([x,z])=>new THREE.Vector2(x,z)),[]);
  triangles(p,cap.map(([a,b,c])=>[pts[c],pts[b],pts[a]]),surface);
  const faces=[];
  const rings=[pts,...[.52,0].map((f,j)=>outline.map(([x,z],i)=>[
    x*(1+.044*(1-f))+2*Math.sin(i*3+j),base+(top-base)*f,z*(1+.06*(1-f))+2*Math.cos(i+j)
  ]))];
  for(let k=0;k<2;k++) for(let i=0;i<pts.length;i++) {
    const j=(i+1)%pts.length, a=rings[k], b=rings[k+1];
    faces.push([a[i],a[j],b[i]],[a[j],b[j],b[i]]);
  }
  const bottom=rings[rings.length-1];
  triangles(p,faces.concat(cap.map(([a,b,c])=>[bottom[a],bottom[b],bottom[c]])),'cliff');
}
function roof(p,w,d,y,rise,ridge) {
  const a=w/2,b=d/2;
  const e=[[-a,y,-b],[a,y,-b],[a,y,b],[-a,y,b]];
  const n=[0,y+rise,-ridge/2], f=[0,y+rise,ridge/2];
  triangles(p,[[e[1],e[0],n],[e[2],e[1],n],[e[2],n,f],
    [e[3],e[2],f],[e[0],e[3],f],[e[0],f,n]],'lauze');
}
function opening(p,x,y,z,w,h) {
  const arch=new THREE.Shape();
  arch.moveTo(-w/2,0); arch.lineTo(w/2,0); arch.lineTo(w/2,h-w/2);
  arch.absarc(0,h-w/2,w/2,0,Math.PI,false); arch.closePath();
  mesh(p,new THREE.ExtrudeGeometry(arch,{depth:.22,bevelEnabled:false}),'recess',x,y,z);
  box(p,w+1,.55,.95,x,y-.22,z,'coping');
}
function wall(p,a,b,bottom,top,d=3) {
  const dx=b[0]-a[0], dz=b[1]-a[1], length=Math.hypot(dx,dz);
  const face=group(p,'Curtain', (a[0]+b[0])/2,bottom,(a[1]+b[1])/2,-Math.atan2(dz,dx));
  box(face,length+.5,top-bottom,d,0,(top-bottom)/2,0);
  box(face,length+.65,.85,d+.75,0,top-bottom+.4,0,'coping');
  for(let x=-length/2+8;x<length/2-3;x+=13) {
    box(face,.5,2.8,.32,x,top-bottom-5,d/2,'recess');
  }
}
function enclosure(p,points,bottom,top) {
  for(let i=1;i<points.length;i++) wall(p,points[i-1],points[i],bottom,top);
}
function roofedHouse(p,name,x,y,z,w,d,height,rise,yaw=0) {
  const b=group(p,name,x,y,z,yaw);
  box(b,w,height,d,0,height/2,0);
  roof(b,w+1.8,d+1.8,height,rise,Math.max(2,d-w*.8));
  for(const angle of [0,Math.PI/2,Math.PI,-Math.PI/2]) {
    const side=angle===Math.PI/2||angle===-Math.PI/2;
    const face=group(b,'Windows',0,0,0,angle);
    const width=side?d:w, depth=side?w:d;
    for(let x=-width/2+5; x<width/2-2; x+=10)
      opening(face,x,height*.63,depth/2,1.45,4);
  }
  return b;
}
function archway(p,x,y,z,yaw) {
  const gate=group(p,'Gate passage',x,y,z,yaw);
  const shape=new THREE.Shape();
  shape.moveTo(-8,0);shape.lineTo(-3.4,0);shape.lineTo(-3.4,5);
  shape.absarc(0,5,3.4,Math.PI,0,true);
  shape.lineTo(3.4,0);shape.lineTo(8,0);shape.lineTo(8,14);shape.lineTo(-8,14);shape.closePath();
  mesh(gate,new THREE.ExtrudeGeometry(shape,{depth:4,bevelEnabled:false}),'limestone',0,0,-2);
  box(gate,16.6,.9,4.8,0,14.45,0,'coping');
}
function turret(p,x,z,r,base,height) {
  cylinder(p,r,r+.6,height,x,base+height/2,z);
  const profile=[[r-.95,0],[r+.12,0],[r+.12,2.6],[r-.95,2.6],[r-.95,0]];
  mesh(p,new THREE.LatheGeometry(profile.map(v=>new THREE.Vector2(...v)),64),'limestone',x,base+height,z);
}
function tree(p,x,y,z,size,seed) {
  cylinder(p,.38,.64,size*.65,x,y+size*.32,z,'timber');
  for(let i=0;i<6;i++) {
    const a=i*2.4+seed;
    const crown=mesh(p,new THREE.IcosahedronGeometry(size*(.27+.05*Math.cos(a)),1),'leaf',
      x+size*.19*Math.cos(a),y+size*(.56+.06*i),z+size*.17*Math.sin(a));
    crown.scale.y=1.35;
  }
}
export function buildRidgeCastle() {
  const root=new THREE.Group();
  root.name='Castelnaud';
  const base=group(root,'Limestone spur');
  terrace(base,[[-117,-52],[-80,-73],[-15,-71],[32,-62],[77,-49],[100,-25],[103,15],[92,49],[53,62],[-19,71],[-76,82],[-111,68],[-126,24]],12,-11,'lawn');
  const stronghold=group(root,'Upper bailey and keep');
  const upper=[[-27,-38],[15,-53],[52,-40],[65,-13],[60,10],[46,25],[17,30],[-10,24],[-31,6]];
  terrace(stronghold,upper,44,11,'gravel');
  enclosure(stronghold,upper.slice(0,6),12,48);
  wall(stronghold,upper[5],[43,25.5],12,48);
  wall(stronghold,[35,27],upper[6],12,48);
  enclosure(stronghold,[...upper.slice(6),upper[0]],12,48);
  const keep=group(stronghold,'Donjon',36,44,-14);
  // The ground floor is hollow. The front wall frames the entrance from the upper court.
  box(keep,32,40,32,0,32,0);
  box(keep,32,12,2,0,6,-15);
  box(keep,2,12,32,-15,6,0);
  box(keep,2,12,32,15,6,0);
  for (const side of [-1,1]) box(keep,13,12,2,side*9.5,6,15);
  box(keep,6,5,2,0,9.5,15);
  for (const z of [-10,-3,4,11]) box(keep,29,.9,.8,0,11.4,z,'timber');
  box(keep,5,.5,12,5,2.7,-2,'timber');
  for (const x of [3,7]) for (const z of [-7,3]) box(keep,.55,2.6,.55,x,1.3,z,'timber');
  for (const x of [1,9]) box(keep,1,1.4,10,x,.7,-2,'timber');
  box(keep,7,7,2.4,-6,3.5,-13);
  opening(keep,-6,.1,-11.7,4,4.4);
  box(keep,8,.8,3,-6,6.3,-12.6,'coping');
  for (const z of [-6,5]) {
    const niche=group(keep,'Window reveal',-13.9,0,z,Math.PI/2);
    opening(niche,0,4,0,2.6,4);
    for(const x of [-1.6,1.6]) box(niche,.5,4.7,1,x,6,0,'coping');
    box(niche,3.8,.5,1.5,0,3.9,.3,'coping');
  }
  for(const yaw of [0,Math.PI/2,Math.PI,-Math.PI/2]) {
    const face=group(keep,'Machicolations',0,0,0,yaw);
    for(let i=-14;i<=14;i+=3.5) box(face,1.6,3.5,2.9,i,49,16.5,'coping');
    for(const x of [-8,7]) opening(face,x,34,16,2.1,6.3);
    opening(face,-2,18,16,1.3,4.6);
  }
  box(keep,35.6,4,35.6,0,52,0);
  roof(keep,39,39,54,26,4);
  box(keep,3.5,14,4,-9,66,-4);
  box(keep,16,1.2,4,3,31,17.8,'timber');
  for(let x=-4;x<=10;x+=2) box(keep,.45,4,.5,x,33.4,19.6,'timber');
  box(keep,16,.65,.65,3,35.4,19.6,'timber');
  roofedHouse(stronghold,'Residential range',0,44,-24,18,48,22,12,Math.PI/2);
  roofedHouse(stronghold,'Courtyard wing',-18,44,-5,13,26,14,9);
  cylinder(stronghold,2.5,2.6,1.9,1,45,11);
  cylinder(stronghold,1.9,1.9,.16,1,46,11,'recess');
  const fort=group(root,'Artillery tower',76,12,21);
  cylinder(fort,15.2,16.8,12,0,6,0);
  cylinder(fort,15.2,15.2,43,0,33.5,0);
  turret(fort,0,0,15.25,55,1);
  for(let i=0;i<8;i++) {
    const yaw=i*tau/8, gun=group(fort,'Embrasure',0,0,0,yaw);
    box(gun,3.1,.98,.42,0,21+(i%2)*13,15.18,'recess');
  }
  roofedHouse(fort,'Stair head',-2,56,-6,7,9,4,3);
  wall(root,[59,5],[75,11],12,51);
  const outer=group(root,'Lower bailey');
  const gardenTower=roofedHouse(outer,'Châtelet',-83,12,59,24,25,49,22,-.14);
  opening(gardenTower,0,2,12.5,3.5,7);
  enclosure(outer,[[-83,59],[-54,61],[-18,52]] ,12,25);
  enclosure(outer,[[0,50],[11,49],[36,38],[56,36],[67,29]],12,25);
  for(const [x,z,r] of [[-25,54,5.4],[12,48,5.8],[48,36,4.4]]) turret(outer,x,z,r,12,14);
  enclosure(outer,[[-84,61],[-105,40],[-105,14],[-101,-15]],12,23);
  const bastion=[[-112,-28],[-94,-53],[-55,-61],[-40,-34],[-50,-11],[-97,0]];
  terrace(outer,bastion,28,11,'gravel');
  enclosure(outer,[...bastion,bastion[0]],12,31);
  for(const [x,z] of [[-87,24],[-77,22],[-65,20],[-83,34],[-73,32],[-61,30]]) {
    box(outer,7,1.45,5,x,12.73,z,'hedge');
  }
  const barbican=[[21,43],[38,42],[51,34],[52,23]];
  enclosure(outer,barbican,12,31);
  archway(outer,-9,12,51,.11);
  for(let i=0;i<24;i++) box(outer,1.65,(i+1)*1.32,6,7+i*1.34,12+(i+1)*.66,39-i*.53);
  for(const [x,z,s] of [[-107,13,11],[-77,-6,12],[-56,4,9],[-39,27,12],[-32,38,9],[89,-15,10],[-101,57,10]]) tree(outer,x,12,z,s,x);
  return root;
}
