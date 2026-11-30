import {TAU,dist,clamp} from './core.mjs';
const palette={blue:'#1675df',teal:'#25998c',orange:'#cf963c',red:'#c97070',obstacle:'#737e90',tree:'#91a7c8'};
export function renderWorld(canvas,state,flags={}){
 const ctx=canvas.getContext('2d'),m=state.config.map,p=state.config.params,sx=canvas.width/m.width,sy=canvas.height/m.height,scale=Math.min(sx,sy),ox=(canvas.width-m.width*scale)/2,oy=(canvas.height-m.height*scale)/2;
 const pt=q=>({x:ox+q.x*scale,y:oy+(m.height-q.y)*scale});
 const line=(a,b,color,width=2,dash=[])=>{a=pt(a);b=pt(b);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.setLineDash(dash);ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();ctx.setLineDash([]);};
 const circle=(q,r,color,fill=true)=>{q=pt(q);ctx.beginPath();ctx.arc(q.x,q.y,r*scale,0,TAU);ctx.fillStyle=color;ctx.strokeStyle=color;fill?ctx.fill():ctx.stroke();};
 const path=(qs,color,width=2)=>{if(!qs?.length)return;ctx.beginPath();for(let i=0;i<qs.length;i++){const q=pt(qs[i]);i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y);}ctx.strokeStyle=color;ctx.lineWidth=width;ctx.setLineDash([]);ctx.stroke();};
 ctx.clearRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#fcfdff';ctx.fillRect(0,0,canvas.width,canvas.height);
 for(let x=0;x<=m.width;x++)line({x,y:0},{x,y:m.height},'#eaf0f6',1);
 for(let y=0;y<=m.height;y++)line({x:0,y},{x:m.width,y},'#eaf0f6',1);
 const trace=state.trace,origin=trace?.input||state.robot;
 if(flags.grid&&trace?.kind==='search'){
  for(const [points,color] of [[trace.closed,'#e4eaf4'],[trace.open,'#bdd8fc']])for(const q of points){const v=pt(q),size=p.resolution*scale;ctx.fillStyle=color;ctx.fillRect(v.x-size/2,v.y-size/2,size-1,size-1);}
 }
 if(flags.internals&&trace?.cells){for(const q of trace.cells){const v=pt(q),size=p.resolution*scale;ctx.fillStyle='#eaada744';ctx.fillRect(v.x-size/2,v.y-size/2,size,size);}if(state.config.algorithm==='vff'){const a=pt({x:origin.x-p.range,y:origin.y+p.range});ctx.strokeStyle='#d5e0ed';ctx.lineWidth=1;ctx.strokeRect(a.x,a.y,2*p.range*scale,2*p.range*scale);}else circle(origin,p.range,'#d5e0ed',false);}
 for(const o of m.obstacles){const q=pt({x:o.x,y:o.y+o.h});if(flags.inflation){const r=p.radius*scale;ctx.fillStyle='#dce2ed99';ctx.beginPath();ctx.roundRect(q.x-r,q.y-r,o.w*scale+2*r,o.h*scale+2*r,r);ctx.fill();}ctx.fillStyle=palette.obstacle;ctx.beginPath();ctx.roundRect(q.x,q.y,o.w*scale,o.h*scale,3);ctx.fill();}
 if(flags.internals&&trace?.kind==='tree'){
  trace.nodes?.forEach((q,i)=>{if(q.parent>=0)line(q,trace.nodes[q.parent],trace.rewired?.includes(i)?palette.teal:'#91a7c888',trace.rewired?.includes(i)?2.5:1.1);});
  if(trace.sample){circle(trace.sample,.11,palette.orange);const n=trace.nodes[trace.nearest];if(n){circle(n,.14,palette.blue,false);line(n,trace.sample,'#d5aa6988',1,[4,5]);}if(trace.proposal){circle(trace.proposal,.09,trace.rejected?palette.red:palette.teal);if(n)line(n,trace.proposal,trace.rejected?palette.red:palette.teal,3);}}
  if(trace.added!==undefined&&trace.neighbors)for(const i of trace.neighbors)circle(trace.nodes[i],.06,palette.orange);
 }
 if(flags.internals&&trace?.kind==='window'){
  for(let i=0;i<trace.candidates.length;i++){const c=trace.candidates[i];if(i%3===0||c===trace.chosen)path(c.path,c.safe?'#94b6db44':'#d8888840',1.1);}
  if(trace.chosen)path(trace.chosen.path,'#509cdb',3);
 }
 path(state.path,palette.blue,4);path(state.trail,palette.teal,4);
 circle(m.start,.13,palette.teal);circle(m.goal,.17,palette.orange);circle(m.goal,.32,'#e0bd7e',false);
 if(trace?.kind==='search'&&flags.internals)circle(trace.current,.16,palette.orange);
 if(state.robot&&(state.physics||state.config.mode!=='path')){
  const q=state.robot;circle(q,p.radius,'#d8e9ff');ctx.lineWidth=2;circle(q,p.radius,palette.blue,false);line(q,{x:q.x+Math.cos(q.theta)*p.radius*1.5,y:q.y+Math.sin(q.theta)*p.radius*1.5},palette.blue,3);
  if(flags.internals&&trace?.kind==='force'){
   for(const [v,color] of [[trace.attraction,palette.blue],[trace.repulsion,palette.red],[trace.resultant,palette.teal]]){
    const q=origin,len=Math.hypot(v.x,v.y),gain=Math.min(1,2/Math.max(len,1e-9)),end={x:q.x+v.x*gain,y:q.y+v.y*gain};line(q,end,color,3);const a=Math.atan2(v.y,v.x);for(const d of [-.5,.5])line(end,{x:end.x-.18*Math.cos(a+d),y:end.y-.18*Math.sin(a+d)},color,2);
   }
  }
  if(flags.internals&&trace?.kind==='histogram'&&trace.selected!==undefined)line(origin,{x:origin.x+2*Math.cos(trace.selected),y:origin.y+2*Math.sin(trace.selected)},palette.teal,4);
 }
 ctx.font='17px -apple-system,sans-serif';ctx.fillStyle='#97a3b2';for(let x=2;x<m.width;x+=2){const q=pt({x,y:.25});ctx.fillText(String(x),q.x,q.y);}for(let y=2;y<m.height;y+=2){const q=pt({x:.15,y});ctx.fillText(String(y),q.x,q.y);}
 if(flags.drag){const a=pt(flags.drag.a),b=pt(flags.drag.b);ctx.fillStyle='#677c9944';ctx.fillRect(Math.min(a.x,b.x),Math.min(a.y,b.y),Math.abs(a.x-b.x),Math.abs(a.y-b.y));}
}
export function renderDiagnostic(canvas,state){
 const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height,t=state.trace;ctx.clearRect(0,0,w,h);ctx.font='17px -apple-system,sans-serif';ctx.fillStyle='#7c8a9d';
 if(!t){ctx.fillText('单步运行后显示真实计算状态',15,40);return;}
 if(t.kind==='histogram'){
  const max=Math.max(...t.values,state.config.params.threshold*1.5),bw=w/t.values.length;for(let i=0;i<t.values.length;i++){const v=t.values[i]/max*(h-35);ctx.fillStyle=t.blocked[i]?'#d4a0a0':'#a9c9ed';ctx.fillRect(i*bw,h-22-v,bw-2,v);}const y=h-22-state.config.params.threshold/max*(h-35);ctx.strokeStyle='#c28c40';ctx.setLineDash([5,4]);ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke();ctx.setLineDash([]);if(t.selected!==undefined){const x=(t.selected%TAU+TAU)%TAU/TAU*w;ctx.fillStyle=palette.teal;ctx.fillRect(x-2,0,4,h-20);}ctx.fillStyle='#7c8a9d';ctx.fillText('0°',0,h-2);ctx.fillText('180°',w/2-20,h-2);ctx.fillText('360°',w-45,h-2);
 }else if(t.kind==='window'){
  const dw=t.window,px=v=>30+(v-dw.vmin)/Math.max(1e-6,dw.vmax-dw.vmin)*(w-60),py=v=>h-25-(v-dw.wmin)/Math.max(1e-6,dw.wmax-dw.wmin)*(h-45);
  for(const c of t.candidates){ctx.fillStyle=(c===t.chosen||t.chosen&&c.v===t.chosen.v&&c.w===t.chosen.w)?palette.teal:c.safe?'#9cbce1':'#d3a5a5';ctx.beginPath();ctx.arc(px(c.v),py(c.w),(c===t.chosen||t.chosen&&c.v===t.chosen.v&&c.w===t.chosen.w)?7:3,0,TAU);ctx.fill();}
  ctx.fillStyle='#7c8a9d';ctx.fillText(`v ${dw.vmin.toFixed(2)}–${dw.vmax.toFixed(2)} m/s`,35,16);ctx.fillText(`ω ${dw.wmin.toFixed(2)}–${dw.wmax.toFixed(2)} rad/s`,w-350,16);
 }else if(t.kind==='tree'&&t.history?.length){
  const hs=t.history,max=Math.max(...hs.map(v=>v.cost)),min=Math.min(...hs.map(v=>v.cost))-.1,steps=state.config.params.budget;ctx.beginPath();hs.forEach((v,i)=>{const x=25+v.iteration/steps*(w-50),y=h-25-(v.cost-min)/(max-min)*(h-45);i?ctx.lineTo(x,y):ctx.moveTo(x,y);});ctx.strokeStyle=palette.blue;ctx.lineWidth=3;ctx.stroke();ctx.fillText(`当前最好路径：${hs.at(-1).cost.toFixed(2)} m · 改进 ${hs.length} 次`,25,20);ctx.fillText('横轴：实际采样次数；纵轴：路径代价 m',25,h-2);
 }else if(t.kind==='force'){
  const vectors=[['吸引力',t.attraction,palette.blue],['排斥力',t.repulsion,palette.red],['合力',t.resultant,palette.teal]],max=Math.max(...vectors.map(([,v])=>Math.hypot(v.x,v.y)),1);
  vectors.forEach(([name,v,color],i)=>{const len=Math.hypot(v.x,v.y);ctx.fillStyle='#7c8a9d';ctx.fillText(name,15,32+i*48);ctx.fillStyle=color;ctx.fillRect(100,15+i*48,len/max*(w-240),22);ctx.fillText(len.toFixed(3),w-100,32+i*48);});
 }else if(t.kind==='search'){ctx.fillText(`当前 f = ${t.f?.toFixed(2)}  =  g ${t.g?.toFixed(2)}  +  h ${t.h?.toFixed(2)}`,25,50);ctx.fillText(`开放集 ${t.open.length} · 已关闭 ${t.closed.length} · 扩展 ${t.expanded}`,25,105);}
 else if(t.kind==='tree'){ctx.fillText(`采样 ${t.iteration??state.metrics.samples} · 节点 ${t.nodes?.length||0} · 重连 ${t.rewires??state.metrics.rewires}`,25,45);ctx.fillText(t.rejected?'红色扩展被碰撞检测拒绝，未加入树。':'橙点是采样，蓝圈是最近节点，树边来自实际扩展。',25,100);}
 else ctx.fillText('沿规划器输出的路径执行；此处不是无人机动力学轨迹。',25,60);
}
