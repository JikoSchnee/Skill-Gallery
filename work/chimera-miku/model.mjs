import * as T from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import fs from 'node:fs';
const track=JSON.parse(fs.readFileSync(process.argv[2]));
const group=new T.Group(), tau=Math.PI*2;
function mesh(name,geo,color){
  const obj=new T.Mesh(geo,new T.MeshStandardMaterial({color,roughness:.78,side:T.DoubleSide}));
  obj.name=name;group.add(obj);return obj;
}
function oval(name,col,x,y,z,w,h,d,tilt=0){
  const o=mesh(name,new T.SphereGeometry(1,36,26),col);
  o.position.set(x,y,z);o.scale.set(w,h,d);o.rotation.z=tilt;return o;
}
// Sweep elliptical cross sections along curved locks, retaining their tapered tips.
function lock(name,col,points,widths,depth=.52){
  const path=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)));
  const pts=[],idx=[],n=36,m=14;
  for(let i=0;i<=n;i++){
    const t=i/n,c=path.getPoint(t),v=path.getTangent(t);
    const side=new T.Vector3(-v.y,v.x,0).normalize(),back=new T.Vector3().crossVectors(v,side).normalize();
    const j=Math.min(widths.length-2,Math.floor(t*(widths.length-1))),r=T.MathUtils.lerp(widths[j],widths[j+1],t*(widths.length-1)-j);
    for(let k=0;k<m;k++){
      const a=tau*k/m,p=c.clone().addScaledVector(side,r*Math.cos(a)).addScaledVector(back,r*depth*Math.sin(a));
      pts.push(...p.toArray());if(i){const q=i*m+k,b=i*m+(k+1)%m;idx.push(q-m,b-m,q,b-m,b,q);}
    }
  }
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pts,3));g.setIndex(idx);g.computeVertexNormals();return mesh(name,g,col);
}
const skin=0xffddcd,hair=0x169da5,light=0x39c6c4,ink=0x253343;
const pos=[],idx=[],deltas=Array.from({length:6},()=>[]),N=80,R=30;
for(let j=0;j<=R;j++)for(let i=0;i<N;i++){
  const t=j/R,a=tau*i/N,c=Math.cos(a),s=Math.sin(a);
  const y=T.MathUtils.lerp(-.43,1.19*s,t);
  const x=T.MathUtils.lerp(.235*c,c*(1-.17*Math.max(0,-s)),t);
  const z=.86*Math.sqrt(Math.max(0,1-(x/(1-.17*Math.max(0,-s)))**2-(y/1.19)**2));
  pos.push(x,y,z);
  const w=(1-t)**3,up=Math.max(0,s),lo=Math.max(0,-s);
  [[0,w*up,0],[0,-w*lo,0],[0,0,w*(1+s)/2],[0,0,w*(1-s)/2],[w*c,0,0],[0,-.09*t*(1-t)*lo,0]].forEach((v,k)=>deltas[k].push(...v));
  if(j){const b=j*N+i,h=j*N+(i+1)%N;idx.push(b-N,b,h-N,h-N,b,h);}
}
const faceGeo=new T.BufferGeometry();faceGeo.setAttribute('position',new T.Float32BufferAttribute(pos,3));faceGeo.setIndex(idx);faceGeo.computeVertexNormals();faceGeo.morphTargetsRelative=true;
faceGeo.morphAttributes.position=deltas.map((d,i)=>{const a=new T.Float32BufferAttribute(d,3);a.name=['UpperLip','LowerLip','UpperProtrusion','LowerProtrusion','LipWidth','Jaw'][i];return a;});
const face=mesh('Face',faceGeo,skin);
oval('Mouth interior',0x542b3d,0,-.45,.61,.44,.34,.095);
oval('Tongue',0xc67984,0,-.55,.69,.24,.053,.029);
oval('Hair back',hair,0,.12,-.19,1.04,1.2,.79);
oval('Neck',skin,0,-1.27,-.08,.34,.52,.33);
oval('Collar',0x384456,0,-1.56,-.08,.47,.22,.41);
oval('Nose',skin,0,-.18,.84,.085,.12,.095);
for(const sign of [-1,1]){
 const S=(x)=>x*sign;
 const eye=oval('Eye white',0xfff9ed,S(.413),.135,.77,.275,.202,.095,S(.08));eye.rotation.y=S(.34);
 oval('Iris outline',ink,S(.403),.14,.852,.142,.183,.04);
 oval('Turquoise iris',0x188f99,S(.401),.125,.883,.111,.148,.022);
 oval('Pupil',0x18394e,S(.4),.155,.902,.061,.1,.01);
 oval('Catchlight',0xffffff,S(.369),.215,.917,.035,.036,.012);
 lock('Upper lashes',ink,[[S(.15),.18,.855],[S(.36),.325,.86],[S(.55),.30,.79],[S(.725),.24,.66]],[.012,.032,.037,.004]);
 lock('Brow',hair,[[S(.22),.45,.76],[S(.42),.5,.72],[S(.65),.43,.6]],[.015,.037,.008]);
 oval('Headphone',ink,S(.99),.025,-.015,.16,.31,.28);
 oval('Headphone accent',0xe45c83,S(1.12),.025,-.015,.045,.2,.17);
 oval('Hair tie',ink,S(.97),.82,-.26,.235,.23,.23);
 const ring=mesh('Crimson ribbon',new T.TorusGeometry(.207,.046,10,32),0xc84568);ring.position.set(S(1.01),.82,-.18);ring.rotation.y=S(.55);
 for(let i=0;i<4;i++){
  const f=i/3;
  lock('Twin tail', [hair,light,0x188e99,0x42bfbf][i],[[S(1.03),.87,-.31],[S(1.34+f*.13),.48,-.36-f*.15],[S(1.48+f*.21),-.67,-.47+f*.18],[S(1.56+f*.22),-1.67,-.39+f*.24],[S(1.35+f*.29),-2.48+f*.29,-.11],[S(1.23+f*.35),-2.55+f*.26,.06]],[.09,.24,.23,.17,.065,.005]);
 }
 lock('Temple lock',light,[[S(.58),.92,.36],[S(.83),.52,.48],[S(.89),-.1,.42],[S(.76),-.73,.48]],[.18,.23,.15,.009]);
}
oval('Crown',hair,0,.68,-.045,1.015,.63,.8);
for(let i=-3;i<=3;i++){
 const x=i*.225;
 lock('Fringe',i%2?hair:light,[[x*.44,1.18,.16],[x*.85,.96,.52],[x,.72,.71-Math.abs(x)*.24],[x+.11,.34+Math.abs(x)*.27+(i%2)*.06,.83-Math.abs(x)*.32]],[.075,.20,.18,.008]);
}
lock('Microphone boom',ink,[[-1.02,-.12,.12],[-.91,-.36,.47],[-.65,-.46,.69],[-.43,-.45,.77]],[.023,.024,.023,.025],1);
oval('Microphone',ink,-.42,-.45,.78,.09,.05,.05);
const times=track.frames.map((_,i)=>i/track.rate),weights=[];
for(const [u,l,ux,lx,w,jaw] of track.frames){
 const mid=(u+l)/2,gap=Math.max(0,u-l)*.14;
 weights.push(gap/2+(mid-6.8)*.14,gap/2-(mid-6.8)*.14,(ux-6.45)*.11,(lx-6.36)*.11,(w-.5)*.25,jaw);
}
const clip=new T.AnimationClip('CHIMERA singing',-1,[new T.NumberKeyframeTrack('Face.morphTargetInfluences',times,weights)]);
globalThis.FileReader=class{async readAsArrayBuffer(b){this.result=await b.arrayBuffer();this.onloadend?.();}};
const buffer=await new GLTFExporter().parseAsync(group,{binary:true,animations:[clip]});
fs.writeFileSync(process.argv[3],Buffer.from(buffer));
