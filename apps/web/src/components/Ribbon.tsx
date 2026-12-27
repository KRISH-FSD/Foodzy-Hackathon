import { memo } from 'react';

// Generate the contour mesh once. Playback transforms three cached SVG layers.
const weave = Array.from({length:3},(_,layer)=>Array.from({length:36},(_,index)=>{
  const u = index/35;
  const phase = layer*2.09 + u*1.1;
  const points = Array.from({length:121},(_,i)=>{
    const t = i*Math.PI/60;
    const radius = 124 + 34*Math.sin(3*t+phase) + 22*u;
    const x = 260 + radius*Math.cos(t)*1.26 + 26*Math.sin(2*t+phase);
    const y = 180 + radius*Math.sin(t)*.57 + 45*Math.sin(2*t+phase);
    return x.toFixed(1)+','+y.toFixed(1);
  });
  return 'M'+points.join('L')+'Z';
}));

export const Ribbon=memo(function Ribbon(){
 return <div className="ribbon" aria-hidden="true">
 {weave.map((paths,i)=><svg key={i} viewBox="0 0 520 360" fill="none">
  <defs><linearGradient id={'silk'+i} x1="0" x2="1" y1="0.2" y2=".8">
   <stop stopColor={['#849aff','#f3ceff','#2594ff'][i]}/>
   <stop offset=".37" stopColor={['#4584ff','#916aff','#42fff5'][i]}/>
   <stop offset=".72" stopColor={['#51fff9','#0c8dff','#caedff'][i]}/>
   <stop offset="1" stopColor={['#2929ff','#9affff','#474dff'][i]}/>
  </linearGradient></defs>
  <g stroke={'url(#silk'+i+')'}>{paths.map((d,j)=>
   <path key={j} d={d} opacity={.17+.52*Math.pow(j/35,3)} strokeWidth={j===35?2:.85}/>)}</g>
 </svg>)}
 </div>
});
