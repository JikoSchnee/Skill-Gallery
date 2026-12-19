// D-major ground, two beats per harmony. Strings are numbered high E to low E.
const ground=[
  ['D',4,1,2], ['A',5,1,2], ['Bm',5,2,3], ['F#m',6,2,3],
  ['G',6,2,3], ['D',4,3,2], ['G',6,2,3], ['A',5,2,3]
];
export const beat=60/76;
// 一整圈就是三个声部各 16 拍。循环时下一圈的第一个音（低音 D）正好是这一圈的终止音，
// 所以不再单独补一个结尾音——同一个音只出现一次，头尾自然接上。
export const TOTAL_BEATS=48;
export function canonScore(){
  const notes=[];
  for(let pass=0;pass<3;pass++){
    ground.forEach(([chord,bass,melody,inner],i)=>{
      const pattern=pass===0?[bass,null,null,null]:pass===1?[melody,null,bass,null]:[bass,inner,melody,inner];
      pattern.forEach((string,j)=>{
        if(string)notes.push({at:(pass*16+i*2+j/2)*beat,chord,string,pass,i,change:j===0,
          echo:pass===2 && j===0?melody:null});
      });
    });
  }
  return notes;
}
