export function sweep(frets, endpoints, up) {
  const playable=[6,5,4,3,2,1].filter(s=>frets[6-s]!=='x');
  if(!playable.length)return [];
  const bounds=endpoints??[playable[0],playable.at(-1)];
  const notes=playable.filter(s=>s>=Math.min(...bounds)&&s<=Math.max(...bounds));
  return up?notes.reverse():notes;
}

export function strumControls(getFrets,play){
  const mode=document.querySelector('#rangeMode'),range=document.querySelector('#endpoints');
  const ends=[...range.querySelectorAll('select')];
  for(const [i,select] of ends.entries()){
    for(let s=6;s;s--)select.add(new Option(s+' 弦',s));
    select.value=i?'1':'6';select.onchange=refresh;
  }
  function refresh(){
    range.hidden=mode.value==='auto';
    const bounds=range.hidden?null:ends.map(e=>Number(e.value));
    for(const button of document.querySelectorAll('#sweep button')){
      const up=button.value==='up',frets=getFrets(),notes=sweep(frets,bounds,up);
      button.textContent=(up?'↑ 上扫':'↓ 下扫')+(notes.length?' · '+notes[0]+'→'+notes.at(-1):'');
      button.disabled=!notes.length;
      button.onclick=()=>play(notes,frets.slice(),up);
      document.querySelector('#rangeMessage').hidden=!!notes.length;
    }
  }
  mode.onchange=refresh;document.querySelector('#buttons').addEventListener('click',refresh);refresh();
}
