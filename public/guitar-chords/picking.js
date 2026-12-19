import {beat,canonScore,TOTAL_BEATS} from './canon.js';
import {strumControls} from './strum.js';
import fingerstyle from './fingerstyle.json';
import * as T from 'three';
import {clone} from 'three/addons/utils/SkeletonUtils.js';

const stringY = string => (string - 3.5) * .36;
const openMidi = [0,64,59,55,50,45,40];
const pitchNames=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];

export function pickingStation(scene, source, animations, getFrets, strings, spacingRatio=1, song) {
  const hand=clone(source);
  const wrist=new T.Group();
  scene.add(wrist);
  wrist.add(hand);
  const neutral=new Map();
  hand.traverse(b=>{if(b.isBone)neutral.set(b,b.quaternion.clone())});
  const grip=animations.find(clip=>clip.name==='Pose_OK');
  if(grip) {
    const mixer=new T.AnimationMixer(hand);
    mixer.clipAction(grip).play();
    mixer.setTime(Math.max(0,grip.duration-.0001));
  }
  hand.updateMatrixWorld(true);
  const at=name=>hand.getObjectByName(name).getWorldPosition(new T.Vector3());
  function tip(name){
    const bone=hand.getObjectByName(name+'_dist');
    const mesh=hand.getObjectByName('Hand'), id=mesh.skeleton.bones.indexOf(bone);
    const a=mesh.geometry.attributes; let end=new T.Vector3();
    for(let i=0;i<a.position.count;i++){
      if(![0,1,2,3].some(j=>a.skinIndex.getComponent(i,j)===id && a.skinWeight.getComponent(i,j)>.65))continue;
      const local=bone.worldToLocal(mesh.localToWorld(mesh.getVertexPosition(i,new T.Vector3())));
      if(local.y>end.y)end=local;
    }
    return bone.localToWorld(end);
  }
  const gripCenter=tip('thumb').lerp(tip('index'),.5);
  const towardWrist=at('radius_ulna').sub(gripCenter).normalize();
  // Align the back of the picking hand using the nail surface. The instrument
  // reflects local X when shown from the audience, so work in its local frame.
  const nails=hand.getObjectByName('Nails');
  const indexBone=hand.getObjectByName('index_dist');
  const nailId=nails.skeleton.bones.indexOf(indexBone);
  const attrs=nails.geometry.attributes;
  const dorsal=new T.Vector3();
  for(let i=0;i<attrs.position.count;i++){
    if(![0,1,2,3].some(j=>attrs.skinIndex.getComponent(i,j)===nailId && attrs.skinWeight.getComponent(i,j)>.6))continue;
    const point=nails.localToWorld(nails.getVertexPosition(i,new T.Vector3()));
    const local=indexBone.worldToLocal(point);
    local.y=0;
    dorsal.add(local);
  }
  dorsal.applyQuaternion(hand.getObjectByName('index_meta').getWorldQuaternion(new T.Quaternion())).normalize();
  function frame(axis, back){
    const lateral=new T.Vector3().crossVectors(back,axis).normalize();
    return new T.Matrix4().makeBasis(axis,lateral,new T.Vector3().crossVectors(axis,lateral));
  }
  const sourceFrame=frame(towardWrist,dorsal);
  const targetFrame=frame(new T.Vector3(.65,.73,.20).normalize(),new T.Vector3(0,0,1));
  hand.quaternion.setFromRotationMatrix(targetFrame.multiply(sourceFrame.transpose()));
  const scale=3.25/at('pinky_prox').distanceTo(at('index_prox'));
  hand.scale.setScalar(scale);
  hand.position.copy(gripCenter).multiplyScalar(-scale).applyQuaternion(hand.quaternion);
  const shape=new T.Shape();
  shape.moveTo(0,-.42);shape.quadraticCurveTo(-.44,.06,-.25,.24);
  shape.quadraticCurveTo(0,.43,.25,.24);shape.quadraticCurveTo(.44,.06,0,-.42);
  const pick=new T.Mesh(new T.ExtrudeGeometry(shape,{depth:.035,bevelEnabled:false}),new T.MeshStandardMaterial({color:0xac512c,side:T.DoubleSide}));
  pick.rotation.x=Math.PI/2;wrist.add(pick);
  const host=document.querySelector('#pluck'),readout=document.querySelector('#played');
  let audio, stroke, time=0, lastString=3;
  wrist.position.set(8,stringY(3),.95);
  const gripPose=new Map([...neutral.keys()].map(b=>[b,b.quaternion.clone()]));
  const pickTransform={position:hand.position.clone(), rotation:hand.quaternion.clone(), scale:hand.scale.clone()};
  const fingerFor=[null,'ring','midd','index','thumb','thumb','thumb'];
  const fingerLabel={thumb:'拇指',index:'食指',midd:'中指',ring:'无名指'};
  function fingerFrame(string,elapsed,echo){
    let [touch,release]=fingerstyle.notes[string];
    if(echo){
      const [echoTouch,echoRelease]=fingerstyle.notes[echo];
      touch={bones:{...touch.bones,...echoTouch.bones}};
      release={bones:{...release.bones,...echoRelease.bones}};
    }
    const home={bones:fingerstyle.home,shift:[0,0,0]};
    const [from,to,start,end]=elapsed<.16?[home,touch,0,.16]:
      elapsed<.24?[touch,release,.16,.24]:[release,home,.24,.48];
    const t=Math.min(1,(elapsed-start)/(end-start)),blend=t*t*(3-2*t);
    wrist.position.set(0,0,0);
    for(const key of Object.keys(fingerstyle.home)){
      const bone=hand.getObjectByName(key);
      const delta=new T.Quaternion(...(from.bones[key]||home.bones[key]));
      delta.slerp(new T.Quaternion(...(to.bones[key]||home.bones[key])),blend);
      bone.quaternion.copy(neutral.get(bone)).multiply(delta);
    }
  }
  let mode, sweepState;
  function interrupt(){
    if(sweepState)for(const note of sweepState.events){
      if(note.when>audio.currentTime)note.voice?.stop();
      else if(!note.shown)strings[note.s].release(note.fret,performance.now()-(audio.currentTime-note.when)*1000,note.hz);
    }
    sweepState=null;stroke=null;
    pick.rotation.z=0;
  }
  function setMode(next){
    interrupt();mode=next;stroke=null;time=0;pick.visible=mode==='pick';

    for(const [bone,q] of (pick.visible?gripPose:neutral))bone.quaternion.copy(q);
    wrist.position.set(8,stringY(3),.95);
    if(pick.visible){
      hand.quaternion.copy(pickTransform.rotation);hand.scale.copy(pickTransform.scale);hand.position.copy(pickTransform.position);
    }else{
      hand.scale.setScalar(fingerstyle.scale);
      hand.quaternion.fromArray(fingerstyle.rotation);
      hand.position.fromArray(fingerstyle.center).multiplyScalar(-fingerstyle.scale).applyQuaternion(hand.quaternion).add(new T.Vector3(...fingerstyle.origin));
      fingerFrame(3,0);
    }
    for(const b of document.querySelector('#technique').children){
      b.classList.toggle('active',b.value===mode);b.setAttribute('aria-pressed',String(b.value===mode));b.onclick=()=>setMode(b.value);
    }
    document.querySelector('#fingering').textContent=pick.visible?'拨片每次拨一根弦。':'拇指拨 4、5、6 弦；食指拨 3 弦，中指拨 2 弦，无名指拨 1 弦。';
    for(const b of host.children){b.classList.remove('active');b.textContent=b.value+' 弦'+(pick.visible?'':' · '+fingerLabel[fingerFor[b.value]])}
    readout.textContent='';
  }
  const voices=new Map();
  function sound(string,frequency,now=audio.currentTime,level=.12){
    if(!audio||audio.state!=='running')return;
    const previous=voices.get(string);
    if(previous)previous.stop(now+.005);
    const osc=audio.createOscillator(),gain=audio.createGain();

    osc.setPeriodicWave(audio.createPeriodicWave(new Float32Array(7),new Float32Array([0,1,.45,.24,.12,.065,.035])));
    osc.frequency.value=frequency;gain.gain.setValueAtTime(.0001,now);
    gain.gain.exponentialRampToValueAtTime(level,now+.006);gain.gain.exponentialRampToValueAtTime(.0001,now+1.3);
    osc.connect(gain).connect(audio.destination);osc.start(now);osc.stop(now+1.32);
    voices.set(string,osc);
    osc.onended=()=>{if(voices.get(string)===osc)voices.delete(string);osc.disconnect();gain.disconnect()};return osc;
  }
  function request(string){
    interrupt();
    audio??=new AudioContext();
    const ready=audio.resume();

    lastString=string;

    stroke={string,from:wrist.position.clone(),hit:false,ready:false};time=0;
    const pending=stroke;ready.then(()=>pending.ready=true).catch(()=>{pending.ready=true;});
    for(const b of host.children)b.classList.toggle('active',+b.value===string);
  }
  for(let string=6;string>=1;string--){
    const b=document.createElement('button');b.textContent=string+' 弦';b.value=string;b.onclick=()=>request(string);host.append(b);
  }
  strumControls(getFrets,async (notes,frets,up)=>{
    interrupt();
    audio??=new AudioContext();
    const state=sweepState={events:[],from:wrist.position.clone()};
    try{await audio.resume()}catch{readout.textContent='无法启用声音，请重新点击扫弦。';return}
    if(sweepState!==state)return;
    const first=notes[0],last=notes.at(-1),dir=up?1:-1;
    const y=s=>stringY(s)*spacingRatio;
    let origin=new T.Vector3(8,0,.55);
    if(mode==='finger'){
      const anchor=up?5:3;
      fingerFrame(anchor,.16);
      origin=wrist.position.clone();origin.y-=stringY(anchor)*spacingRatio;
    }else pick.rotation.z=dir*.16;
    wrist.position.copy(state.from);
    state.origin=origin;state.dir=dir;state.start=audio.currentTime;
    state.firstY=y(first);state.lastY=y(last);state.duration=Math.abs(last-first)*.025;
    for(const s of notes){
      const fret=Number(frets[6-s]),hz=440*2**((openMidi[s]+fret-69)/12);
      const when=state.start+.12+Math.abs(first-s)*.025;
      state.events.push({s,fret,hz,when,voice:sound(s,hz,when)});
    }
    readout.textContent=(up?'上扫 ':'下扫 ')+notes.join(' → ');
  });
  const play=document.querySelector('#canon'),caption=document.querySelector('#canonStatus');
  const score=canonScore();
  let performanceState;
  let frozen=null;
  // 循环：一圈 50 拍（终止音后留 2 拍气口），时间轴整体后移，尾音自然衰减不被打断。
  const LOOP=TOTAL_BEATS*beat;
  let loop=false;
  const hooks={start:null,note:null,chord:null,end:null,loop:null};
  function stopDemo(finished=false){
    if(!performanceState)return;
    for(const voice of performanceState.voices)voice?.stop();
    performanceState=null;interrupt();fingerFrame(3,0);
    play.textContent='播放演示';caption.textContent=finished?'演示结束 · D 大调':'已停止';
    hooks.end?.(finished);
  }
  for(const id of ['buttons','technique','pluck','sweep','rangeMode','endpoints'])
    document.getElementById(id).addEventListener('click',()=>stopDemo(),true);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stopDemo()});
  play.disabled=false;
  // offset 让演出从指定秒数开始，便于直接跳到某个分镜检查画面。
  async function startDemo(offset=0){
    if(performanceState){stopDemo();return}
    setMode('finger');audio??=new AudioContext();
    const state=performanceState={next:0,visual:0,hit:0,voices:[]};
    play.textContent='停止演示';
    try{await audio.resume()}catch{stopDemo();caption.textContent='请重新点击以启用声音';return}
    if(performanceState!==state)return;
    state.start=audio.currentTime+.55-offset;
    while(score[state.next]?.at<offset)state.next++;
    while(score[state.visual]?.at<offset)state.visual++;
    while(score[state.hit]?.at<offset)state.hit++;
    if(score[state.visual]){song.select(score[state.visual].chord);state.prepared=score[state.visual];}
    hooks.start?.(offset);
  }
  play.onclick=()=>startDemo();
  function pitch(n,string){
    const fret=Number(song.chords[n.chord].frets.split(' ')[6-string]);
    return {fret,hz:440*2**((openMidi[string]+fret-69)/12)};
  }
  function advanceDemo(){
    const state=performanceState;
    if(state.start===undefined)return;
    let t=audio.currentTime-state.start;
    // 循环：时间轴整体后移一圈，索引归零重新走谱，正在响的尾音不打断。
    while(loop&&t>=LOOP){
      state.start+=LOOP;t-=LOOP;
      state.next=state.visual=state.hit=0;state.prepared=null;
      if(state.voices.length>64)state.voices.splice(0,state.voices.length-32);
      hooks.loop?.();
    }
    while(score[state.next]?.at<=t+.25){
      const n=score[state.next++],when=Math.max(audio.currentTime,state.start+n.at);
      state.voices.push(sound(n.string,pitch(n,n.string).hz,when));
      // The imitating voice enters one ground cycle after the theme.
      if(n.echo)state.voices.push(sound(n.echo+6,pitch(n,n.echo).hz,when,.07));
    }
    const next=score[state.visual];
    if(next?.change && state.prepared!==next && t>=next.at-.45){song.select(next.chord);state.prepared=next;hooks.chord?.(next.chord,next);}
    while(score[state.visual]?.at<=t+.16){
      const n=score[state.visual++];lastString=n.string;
      stroke={string:n.string,echo:n.echo,from:wrist.position.clone(),ready:true,hit:true};
      for(const b of host.children)b.classList.toggle('active',+b.value===n.string || +b.value===n.echo);
    }
    if(state.visual)time=Math.max(0,t-score[state.visual-1].at+.16);
    while(score[state.hit]?.at<=t){
      const n=score[state.hit++],hitTime=performance.now()-1000*(t-n.at);
      const played=n.echo?[n.string,n.echo]:[n.string];
      const labels=played.map(string=>{
        const {fret,hz}=pitch(n,string);
        strings[string].release(fret,hitTime,hz);
        return string+' 弦 · '+(fret?fret+' 品':'空弦');
      });
      caption.textContent=['低音引子','主题进入','第二声部模仿'][n.pass]+' · '+n.chord;
      readout.textContent=labels.join(' / ');
      hooks.note?.(n);
    }
    // 不循环时：让最后一个音自然响完，画面在 director 里同步淡出，然后收束退出。
    if(!loop&&t>TOTAL_BEATS*beat+1.3)stopDemo(true);
  }
  setMode("finger");
  const update=dt=>{
    if(performanceState)advanceDemo();
    if(sweepState){
      const s=sweepState;if(!s.origin)return;
      const t=audio.currentTime-s.start;
      const velocity=s.dir*.36*spacingRatio/.025;
      const elapsed=t-.12;
      const entry=s.origin.clone();entry.y+=s.firstY-velocity*.014;entry.z+=.12;
      if(elapsed<-.014)wrist.position.lerpVectors(s.from,entry,Math.min(1,t/.106));
      else{
        wrist.position.copy(s.origin);
        wrist.position.y+=s.firstY+velocity*Math.min(elapsed,s.duration+.019);
        wrist.position.z+=elapsed<0?-.12*elapsed/.014:Math.max(0,Math.min(.5,(elapsed-s.duration)*5));
      }
      for(const note of s.events)if(!note.shown&&audio.currentTime>=note.when){
        note.shown=true;
        strings[note.s].release(note.fret,performance.now()-(audio.currentTime-note.when)*1000,note.hz);
      }
      if(elapsed>s.duration+.15){
        sweepState=null;pick.rotation.z=0;
        if(mode==='finger')fingerFrame(3,0);
      }
      return;
    }
    if(!stroke?.ready)return;
    if(!performanceState)time+=dt;
    const y=stringY(lastString), rest=new T.Vector3(8,y+.12,.94);
    const contact=new T.Vector3(8,y,.55);
    if(mode==='finger')fingerFrame(lastString,time,stroke.echo);
    if(mode==='pick'){
      rest.y+=y*(spacingRatio-1); contact.y+=y*(spacingRatio-1);
    }
    if(time<.16 && mode==='pick')wrist.position.lerpVectors(stroke.from,contact,Math.min(1,time/.16));
    if(time>=.16){
      if(!stroke.hit){
        stroke.hit=true;const f=getFrets()[6-lastString],m=openMidi[lastString]+Number(f);
        readout.textContent=f==='x'?lastString+' 弦 · 此和弦不弹':lastString+' 弦 · '+pitchNames[m%12]+(Math.floor(m/12)-1);
        if(f!=='x'){
          const frequency=440*2**((m-69)/12);
          strings[lastString].release(Number(f),performance.now(),frequency);
          sound(lastString,frequency);
        }
      }
      const phase=Math.min(1,(time-.16)/.22);
      if(mode==="pick"){wrist.position.lerpVectors(contact,rest,phase);wrist.position.y-=.24*Math.sin(phase*Math.PI)}

      if(time>.48)stroke=null
    }
  };
  return {
    update,
    start:startDemo,
    stop:()=>stopDemo(),
    // 调试用：把演出时间钉在某一秒，便于逐镜检查构图。
    freeze(value){frozen=value},
    get playing(){return !!performanceState},
    get loop(){return loop},
    set loop(value){loop=!!value},
    // 演出已进行的秒数；未开始时为 null。
    clock(){if(frozen!==null)return frozen;return performanceState&&performanceState.start!==undefined?audio.currentTime-performanceState.start:null},
    hooks,
  };
}
