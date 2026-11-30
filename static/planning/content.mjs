export const ALGORITHMS={
 apf:{name:'APF',role:'local',summary:'目标产生吸引力，障碍边界产生排斥力，沿合力转向。',io:'机器人姿态、几何障碍、目标 → 期望方向 → 速度指令',why:'合力为零时，目标仍可能在远处。',limits:'直接使用已知矩形边界，不模拟传感器。局部极小、振荡；不保证找到通路。',source:'https://doi.org/10.1177/027836498600500106',formula:'F = F_att + F_rep；排斥力 ∝ (1/d − 1/R) / d²',good:'open',hard:'trap'},
 vff:{name:'VFF',role:'local',summary:'局部占据栅格中的每个障碍单元贡献一个排斥向量，与恒定目标吸引力求和。',io:'局部确定性占据栅格、姿态、目标 → 合力 → 速度指令',why:'改变栅格分辨率，会改变参与求和的单元和合力。',limits:'按原文 c/d² 求和；本版 c 为 0/1，不含超声波建图、原机器人的阻尼补偿。局部窗口外不计力，但地图完整已知。',source:'https://doi.org/10.1109/21.44033',formula:'F_rep = Σ k · cᵢ / dᵢ² · (p − pᵢ)/dᵢ；|F_att| = k_att',good:'open',hard:'trap'},
 vfh:{name:'VFH',role:'local',summary:'先把局部栅格压缩成极坐标障碍直方图，再从低密度方向选择接近目标的方向。',io:'局部占据栅格、目标、上次方向 → 候选扇区 → 速度指令',why:'直方图里目标方向被禁止后，机器人会选哪一侧？',limits:'72 扇区，5 点三角平滑；m=c²(1−d²/R²)·单元面积。增加机器人角宽膨胀，逐个自由扇区评分替代原文宽/窄谷规则；不是完整 VFH+。无全局搜索和传感器概率融合。',source:'https://public.websites.umich.edu/~ykoren/uploads/The_Vector_Field_HistogramuFast_Obstacle_Avoidance.pdf',formula:'H(k) = smooth(Σ mᵢ)；H(k)>阈值为禁止方向',good:'open',hard:'trap'},
 dwa:{name:'DWA',role:'local',summary:'只采样下一控制周期可达的速度，预测圆弧运动，剔除碰撞或无法安全制动的候选。',io:'姿态、当前 v/ω、加速度上限、地图、目标 → v/ω',why:'最快的候选为什么被拒绝？查看预测与制动尾段。',limits:'7×15 速度采样加零角速度；有限时域圆弧预测，附带线/角减速尾段碰撞检查；非原论文完整目标函数。教学单轮车，不是四旋翼动力学。',source:'https://publications.ri.cmu.edu/the-dynamic-window-approach-to-collision-avoidance',formula:'V_d = [v±aΔt] × [ω±αΔt]；评分 = 目标进展 + 净空 + 速度',good:'open',hard:'trap'},
 dijkstra:{name:'Dijkstra',role:'path',summary:'每次扩展累计路径代价最小的节点，不使用目标方向的启发信息。',io:'已知栅格、起终点 → 几何路径',why:'同样的路径代价，为何比 A* 扩展更多节点？',limits:'8 邻接栅格，精确边碰撞检查；只对当前离散图求解。分辨率太粗可漏掉通路。',source:'https://doi.org/10.1007/BF01386390',formula:'f(n) = g(n)',good:'open',hard:'narrow'},
 astar:{name:'A*',role:'path',summary:'累计代价 g 加上目标距离启发 h，优先搜索更有希望的节点。',io:'已知栅格、起终点 → 几何路径',why:'把启发权重从 0 调到 1，搜索区域怎样变化？',limits:'欧氏启发、8 邻接、允许重新打开节点。权重 ≤1 时可采纳；>1 为 Weighted A*，不承诺最优。端点经可见连接接入邻近自由格。',source:'https://doi.org/10.1109/TSSC.1968.300136',formula:'f(n) = g(n) + w · ‖n − goal‖',good:'open',hard:'narrow'},
 rrt:{name:'RRT',role:'path',summary:'随机采样，找到树中最近节点，向采样方向扩展一小段，通过碰撞检查后加入树。',io:'已知几何地图、起终点、种子 → 首条可行路径',why:'树为何偏向尚未探索的空白区域？',limits:'二维欧氏距离与直线扩展；固定扩展预算、目标偏置。首条路径通常曲折；预算耗尽不证明不可达。',source:'https://lavalle.pl/rrtpubs.html',formula:'q_near = nearest(T, q_rand)；q_new = steer(q_near, q_rand)',good:'open',hard:'narrow'},
 rrtstar:{name:'RRT*',role:'path',summary:'在 RRT 的扩展后寻找低代价父节点，并把附近节点重连到更便宜的分支。',io:'已知几何地图、起终点、种子、预算 → 当前最好几何路径',why:'已有路径后继续采样，代价曲线是否继续下降？',limits:'邻域 r=min(r_max, 7√(log n/n))；传播后代代价，重新评估目标连接。有限预算只返回当前最好解，未证明全局最优。',source:'https://arxiv.org/abs/1105.1186',formula:'parent = argmin g(q)+‖q−q_new‖；rewire if cost decreases',good:'open',hard:'narrow'},
};
export const PARAMETERS={
 radius:['机器人半径','m',.05,1,.01,'所有算法共用。半径越大，通道所需净宽越大。'],resolution:['栅格分辨率','m',.2,.8,.05,'影响栅格搜索与 VFF/VFH 的占据表示。'],maxSpeed:['最大速度','m/s',.1,2,.1,'执行速度上限，不是播放速度。'],accel:['线加速度上限','m/s²',.3,3,.1,'限制每步速度变化，并用于 DWA 制动。'],budget:['规划预算','次',100,6000,100,'搜索扩展或采样次数；RRT* 用完预算再给出最好解。'],maxSteps:['执行预算','步',100,1800,100,'每步 0.1 s；达到预算如实报告超时。'],attraction:['吸引系数','',.1,3,.1,'提高向目标的拉力。'],repulsion:['排斥系数','',.01,1,.01,'提高障碍对合力的影响，可能增加局部陷阱。'],range:['局部计算范围','m',1,5,.25,'VFF 为窗口半边长，VFH 为窗口半径；全图已知。'],threshold:['直方图阈值','',.02,.6,.02,'低阈值禁止更多扇区，高阈值更激进。'],goalWeight:['目标权重','',.1,3,.1,'目标方向和进展在候选评分中的权重。'],clearanceWeight:['净空权重','',0,3,.1,'DWA 对较宽裕运动空间的偏好。'],speedWeight:['速度权重','',0,3,.1,'DWA 对前进速度的偏好。'],horizon:['预测时域','s',.5,3,.1,'DWA 在此时域后再追加制动检查。'],heuristic:['启发权重','',0,2,.25,'0=Dijkstra；1=可采纳欧氏启发；>1 不承诺最优。'],stepSize:['扩展步长','m',.2,2,.1,'每次树扩展的最大长度。'],goalBias:['目标采样概率','',0,.4,.02,'以此概率直接向目标扩展。'],neighborRadius:['最大邻域','m',1,6,.5,'RRT* 用于选父节点与重连的半径上限。'],
};
export const ROUTE=[
 {title:'势场直觉',algorithm:'apf',scene:'open',question:'目标与障碍，怎样共同改变方向？',action:'单步观察合力，再改变排斥系数。',conclusion:'反应式方法用眼前信息决定下一步。'},
 {title:'栅格与方向',algorithm:'vff',scene:'open',question:'一个障碍，为何会变成许多排斥向量？',action:'打开局部栅格，调整分辨率；切到 VFH 看直方图。',conclusion:'VFF 求向量和，VFH 先保留方向分布。'},
 {title:'局部陷阱',algorithm:'vfh',scene:'trap',question:'有路可走，为什么仍停在 U 形里？',action:'运行 VFF、VFH、DWA，观察停止或超时原因。',conclusion:'局部可行方向不等于通向目标的全局通路。'},
 {title:'看见搜索',algorithm:'astar',scene:'trap',question:'怎样先找到需要暂时远离目标的绕路？',action:'比较启发权重 0 与 1，观察开放集和关闭集。',conclusion:'全局搜索能跨越局部决策的视野。'},
 {title:'随机探索',algorithm:'rrt',scene:'detour',question:'随机树怎样发现绕过遮挡的通路？',action:'单步查看采样、最近节点、碰撞拒绝；换固定种子。',conclusion:'随机探索速度和路径质量并不是同一件事。'},
 {title:'重连与代价',algorithm:'rrtstar',scene:'detour',question:'找到一条路之后，还能改进什么？',action:'运行至预算结束，查看重连和最好代价曲线。',conclusion:'有限预算下的最好路径仍不是全局最优证明。'},
 {title:'从路径到运动',algorithm:'astar',scene:'detour',mode:'navigation',question:'几何折线怎样变成速度指令？',action:'使用统一跟踪器执行路径，再换 DWA 局部控制。',conclusion:'规划成功和最终执行到达要分别度量。'},
 {title:'为什么还不能飞',algorithm:'astar',scene:'narrow',mode:'navigation',question:'无碰撞折线，为什么不能直接给无人机飞？',action:'降低加速度，观察转弯和停止；展开轨迹路线。',conclusion:'还需要时间参数化、连续性、动力学和安全验证。Minimum Snap 尚未实现。'},
];
export const ROADMAP=[
 {name:'基础建模',status:'可运行',text:'圆形机器人、静态矩形、障碍膨胀、连续边碰撞、确定性占据栅格。全图已知。',ids:['planning','cspace','occupancy']},
 {name:'反应式避障',status:'可运行',text:'APF / VFF / VFH / DWA 教学实现。VFH+、传感器概率更新待实现。',ids:['apf','vff','vfh','vfhplus','dwa']},
 {name:'路径规划',status:'部分可运行',text:'Dijkstra / A* / RRT / RRT* 已运行；D* Lite、PRM、RRT-Connect 待实现。',ids:['dijkstra','astar','dstarlite','prm','rrt','rrtconnect','rrtstar']},
 {name:'轨迹生成',status:'后续',text:'目前只有单轮车速度跟踪。平滑、Minimum Snap、B-spline 和轨迹优化未实现。',ids:['minsnap','polynomial','chomp','trajopt']},
 {name:'在线与安全',status:'后续',text:'有限感知、未知地图、动态障碍、预测碰撞、滚动重规划和备用轨迹待实现。',ids:['vo','cbf','sipp','mppi']},
 {name:'完整无人机系统',status:'阅读入口',text:'Fast-Planner / EGO-Planner / FASTER / GCOPTER / RAPTOR / SUPER。尚未部署这些系统，不显示为可运行算法。',ids:['fastplanner','ego','faster','gcopter','raptor','super']},
 {name:'前沿方法',status:'阅读入口',text:'感知与规划、学习避障、生成式规划、安全约束。仅题录与中文导读；须取得代码、模型和运行结果后再接入。',ids:['wild','pamppi','transnav','shieldrl','aerodiff','dronediff']},
];
export const PARAMS_BY_ALGORITHM={apf:['attraction','repulsion','range'],vff:['attraction','repulsion','range','resolution'],vfh:['threshold','range','resolution','goalWeight'],dwa:['horizon','goalWeight','clearanceWeight','speedWeight'],astar:['resolution','heuristic'],dijkstra:['resolution'],rrt:['stepSize','goalBias'],rrtstar:['stepSize','goalBias','neighborRadius']};
