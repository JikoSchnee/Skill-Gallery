import {Group, Matrix4, Quaternion, Vector3} from 'three';
import calibration from './poses.json';

export function makePose(hand, scene) {
  // Keep the single handedness conversion below the wrist rotation.
  const wrist = new Group();
  const mirror = new Group();
  mirror.scale.z = -1;
  scene.add(wrist);
  wrist.add(mirror);
  mirror.add(hand);
  const [x,y,z] = calibration.basis.map(axis => new Vector3(...axis));
  hand.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(x,y,z)).invert();
  hand.scale.setScalar(calibration.scale);
  hand.position.fromArray(calibration.center).multiplyScalar(-calibration.scale).applyQuaternion(hand.quaternion);

  const joints = Object.keys(calibration.poses.C.bones).map(name => {
    const bone = hand.getObjectByName(name);
    return {name, bone, rest:bone.quaternion.clone()};
  });
  let transition;
  let selected;
  function select(name, immediate=false) {
    const target = calibration.poses[name];
    const previous = calibration.poses[selected];
    if (selected === name && !immediate) return;
    const anchored = (selected==='C' && name==='Am') || (selected==='Am' && name==='C');
    selected=name;
    transition = {
      time:0,
      start:wrist.position.clone(), end:new Vector3(...target.position),
      startWrist:wrist.quaternion.clone(), endWrist:new Quaternion(...target.wrist),
      fingers:joints.map(({name,bone,rest}) => ({
        bone, start:bone.quaternion.clone(),
        end:rest.clone().multiply(new Quaternion(...target.bones[name])),
        release: previous?.lifted[name] && !(anchored && /^(index|midd)_/.test(name))
          ? rest.clone().multiply(new Quaternion(...previous.lifted[name])) : bone.quaternion.clone(),
        approach: rest.clone().multiply(new Quaternion(...(
          (!(anchored && /^(index|midd)_/.test(name)) && target.lifted[name]) || target.bones[name]
        )))
      }))
    };
    if (immediate) update(1);
  }
  function update(seconds) {
    if (!transition) return;
    const t=transition;
    t.time=Math.min(1,t.time+seconds/.42);
    const travel=Math.max(0,Math.min(1,(t.time-.22)/.56));
    const blend=travel*travel*(3-2*travel);
    wrist.position.lerpVectors(t.start,t.end,blend);
    wrist.quaternion.slerpQuaternions(t.startWrist,t.endWrist,blend);
    for (const {bone,start,end,release,approach} of t.fingers) {
      if(t.time<.22) bone.quaternion.slerpQuaternions(start,release,t.time/.22);
      else if(t.time<.78) bone.quaternion.slerpQuaternions(release,approach,blend);
      else bone.quaternion.slerpQuaternions(approach,end,(t.time-.78)/.22);
    }
    if(t.time===1) transition=null;
  }
  return {select,update};
}
