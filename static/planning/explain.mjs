export function explain(f){const t=f.trace;if(!t)return {title:f.phase==='planning'?'准备搜索':'准备运行',text:'点击单步，观察这一控制步的计算。'};
 if(t.kind==='force')return {title:'吸引、排斥与合力',text:`局部单元 ${t.cells?.length||0} 个，合力 ${Math.hypot(t.resultant.x,t.resultant.y).toFixed(3)}。蓝色吸引、红色排斥、绿色合力；箭头起点是本步决策位置。${t.safetyStop?'本步请求制动，实际响应由 MuJoCo 求解。':''}`};
 if(t.kind==='histogram')return {title:'障碍直方图',text:`禁止 ${t.blocked.filter(Boolean).length}/72 个方向，${t.candidates.length} 个自由候选；${t.selected===undefined?'没有可选方向':`选择 ${(t.selected*180/Math.PI).toFixed(1)}°`}。红柱超过阈值，绿线是选择方向。`};
 if(t.kind==='window'){const safe=t.candidates.filter(c=>c.safe).length,brake=t.candidates.filter(c=>c.reason==='braking').length;return {title:'可达速度与制动',text:`${t.candidates.length} 个候选，${safe} 个通过，${brake} 个因制动尾段被拒绝。${t.chosen?`选中 v=${t.chosen.v.toFixed(2)} m/s、ω=${t.chosen.w.toFixed(2)} rad/s。`:'没有安全候选，请求制动。'}蓝点可行，红点拒绝，绿点选中。`};}
 if(t.kind==='search')return {title:'搜索扩展',text:`扩展 ${f.metrics.expanded} 次，开放集 ${t.open.length}、关闭集 ${t.closed.length}。当前 f=${t.f.toFixed(2)} = g ${t.g.toFixed(2)} + h ${t.h.toFixed(2)}。浅蓝待扩展，橙色当前节点。`};
 if(t.kind==='tree')return {title:'采样、扩展与重连',text:`采样 ${f.metrics.samples} 次，节点 ${t.nodes.length}、重连 ${f.metrics.rewires} 次。${t.rejected?'本次扩展因碰撞被拒绝。':''}${t.history?.length?`当前最好代价 ${t.history.at(-1).cost.toFixed(2)} m；有限预算不保证全局最优。`:'橙点是采样，蓝圈是最近节点。'}`};
 return {title:'路径跟踪',text:'蓝线是规划器输出，绿色轨迹是实际运动。跟踪器根据当前位置选择下一目标点，再生成速度指令。'};
}
export const STATUS={ready:'准备就绪',running:'运行中',found:'路径已找到',arrived:'已到达目标',no_path:'未找到通路',budget:'规划预算耗尽',stuck:'运动停滞',timeout:'执行超时',invalid:'配置冲突',collision:'发生接触'};
