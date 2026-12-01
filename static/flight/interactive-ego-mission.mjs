/**
 * Chapters 8–10 Advanced Planning, Sim-to-Real SOP, and Stage 5 17x8m Arena Visualizers:
 * 1. mountEgoBspline ('airhust-ego-bspline'): EGO-Planner ESDF-free guiding path + B-Spline control-point collision push
 * 2. mountFlightSopSim2Real ('airhust-flight-sop-sim2real'): 4-Person Crew Pre-Flight SOP / Emergency Kill vs Sim-to-Real 6-Layer Diagnostics
 * 3. mountStage5Arena ('airhust-stage5-arena'): 1:1 17m x 8m Stage 5 Complete Multi-Modal Arena (H-pad, Random Pillars, Doors/Ring + Shortcut, QR + 3 Pads)
 */
import * as THREE from '../three.module.min.js';
import { buildQuadrotor, createContactShadow } from './quadrotor-model.mjs';
import { el, makeSlider, roundRect, prepCanvas2D, createMiniStudio, startLoop, SYS_FONT, MONO_FONT } from './interactive-studio.mjs';

/* ============================================================================
 * 1. Chapter 8 — EGO-Planner ESDF-Free Guiding Path + B-Spline Optimization
 * ============================================================================ */
export function mountEgoBspline(host) {
  const wrap = el('div', 'ib-card');
  const split = el('div', 'ib-split');

  const stageBox = el('div', 'ib-split-pane ib-stage ib-stage-compact');
  const legend = el('div', 'ib-legend');
  legend.innerHTML =
    '<span><i style="background:#94a3b8"></i>无碰撞引导折线</span>' +
    '<span><i style="background:#ef4444"></i>排斥推离锚点 {p,v}</span>' +
    '<span><i style="background:#0071e3"></i>优化后 B-Spline</span>';
  stageBox.append(legend);

  const velPane = el('div', 'ib-split-pane');
  const velCanvas = document.createElement('canvas');
  velCanvas.className = 'ib-bus-canvas';
  velPane.append(velCanvas);
  split.append(stageBox, velPane);

  const controls = el('div', 'ib-controls');
  const chipRow = el('div', 'ib-chip-row');
  const btnMode = el('button', 'active', '当前：EGO-Planner 三次 B 样条平滑轨迹');
  const btnShowVec = el('button', 'active', '显示控制点推离向量 {p, v}');
  chipRow.append(btnMode, btnShowVec);

  const sliderGrid = el('div', 'ib-sliders');
  const sObsY = makeSlider('主障碍柱横向位置 y', -0.9, 0.9, 0.05, 0.10, (v) => `${Number(v).toFixed(2)} m`);
  const sPush = makeSlider('碰撞推离裕度 d_safe', 0.45, 1.15, 0.05, 0.78, (v) => `${Number(v).toFixed(2)} m`);
  const sMaxV = makeSlider('动力学上限 max_vel', 0.7, 2.4, 0.1, 1.4, (v) => `${Number(v).toFixed(1)} m/s`);
  sliderGrid.append(sObsY.row, sPush.row, sMaxV.row);
  const caption = el('p', 'ib-caption');
  controls.append(chipRow, sliderGrid, caption);

  wrap.append(split, controls);
  host.append(wrap);

  const studio = createMiniStudio(stageBox, { yaw: -1.12, pitch: 0.68, distance: 7.4, tx: 0.0, ty: 2.8, tz: 1.0 });
  const grid = new THREE.GridHelper(10, 10, 0xcbd2dc, 0xe4e8ef);
  grid.rotation.x = Math.PI / 2;
  grid.position.set(0, 2.8, 0);
  studio.scene.add(grid);

  const quad = buildQuadrotor({ scale: 0.62 });
  studio.scene.add(quad.root);
  const dynGroup = new THREE.Group();
  studio.scene.add(dynGroup);

  let useSpline = true;
  let showVectors = true;
  let uAnim = 0;
  let activeCurvePts = [];

  // Uniform cubic B-Spline evaluator
  function evalBSpline(ctrl, samples = 90) {
    const out = [];
    const n = ctrl.length;
    for (let s = 0; s <= samples; s++) {
      const tGlob = (s / samples) * (n - 3);
      const seg = Math.min(n - 4, Math.floor(tGlob));
      const t = tGlob - seg;
      const t2 = t * t, t3 = t2 * t;
      const b0 = ((1 - t) ** 3) / 6;
      const b1 = (3 * t3 - 6 * t2 + 4) / 6;
      const b2 = (-3 * t3 + 3 * t2 + 3 * t + 1) / 6;
      const b3 = t3 / 6;
      const p0 = ctrl[seg], p1 = ctrl[seg + 1], p2 = ctrl[seg + 2], p3 = ctrl[seg + 3];
      out.push([
        b0 * p0[0] + b1 * p1[0] + b2 * p2[0] + b3 * p3[0],
        b0 * p0[1] + b1 * p1[1] + b2 * p2[1] + b3 * p3[1],
      ]);
    }
    return out;
  }

  function rebuild() {
    const obsY = Number(sObsY.input.value);
    const dSafe = Number(sPush.input.value);
    const maxV = Number(sMaxV.input.value);
    sObsY.val.textContent = sObsY.fmt(obsY);
    sPush.val.textContent = sPush.fmt(dSafe);
    sMaxV.val.textContent = sMaxV.fmt(maxV);

    dynGroup.clear();
    const ALT = 1.25;
    const pillars = [
      { x: 2.3, y: obsY, r: 0.36, h: 2.4 },
      { x: 3.9, y: -obsY * 0.65 - 0.55, r: 0.32, h: 2.4 },
    ];
    const matP = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.55, transparent: true, opacity: 0.48 });
    for (const p of pillars) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(p.r, p.r, p.h, 24), matP);
      m.rotation.x = Math.PI / 2;
      m.position.set(p.y, p.x, p.h / 2);
      dynGroup.add(m);
    }

    // Initial control points Q_0 .. Q_8 from (0,0) to (5.6, 0)
    const initCtrl = [];
    for (let i = 0; i <= 8; i++) initCtrl.push([(5.6 * i) / 8, 0]);
    // Clamp endpoints (clamped cubic B-spline feel)
    const optCtrl = initCtrl.map(([x, y]) => [x, y]);

    // Iterative ESDF-free repulsive push + smoothness (exact EGO-Planner intuition!)
    for (let iter = 0; iter < 28; iter++) {
      for (let i = 1; i < optCtrl.length - 1; i++) {
        let [qx, qy] = optCtrl[i];
        // Smoothness elastic term toward neighbors
        const smX = 0.5 * (optCtrl[i - 1][0] + optCtrl[i + 1][0]) - qx;
        const smY = 0.5 * (optCtrl[i - 1][1] + optCtrl[i + 1][1]) - qy;
        qx += smX * 0.28;
        qy += smY * 0.28;

        for (const p of pillars) {
          const dx = qx - p.x, dy = qy - p.y;
          const dist = Math.hypot(dx, dy);
          const req = p.r + dSafe;
          if (dist < req) {
            // Guide direction: pick side with smaller detour (if dy === 0, pick -1 or +1 based on p.y)
            const dirY = Math.abs(dy) < 0.02 ? (p.y >= 0 ? -1 : 1) : Math.sign(dy);
            const nx = dist > 0.04 ? dx / dist : 0;
            const ny = dist > 0.04 ? dy / dist : dirY;
            const pen = req - dist;
            qx += nx * pen * 0.65;
            qy += ny * pen * 0.85;
          }
        }
        optCtrl[i] = [qx, qy];
      }
    }

    // Guiding piecewise polyline (through key pushed vertices)
    const guidePts = [optCtrl[0], optCtrl[3], optCtrl[5], optCtrl[8]];
    const guideLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(guidePts.map(([x, y]) => new THREE.Vector3(y, x, ALT))),
      new THREE.LineDashedMaterial({ color: 0x94a3b8, dashSize: 0.16, gapSize: 0.1 })
    );
    guideLine.computeLineDistances();
    dynGroup.add(guideLine);

    // Draw control points & {p, v} push arrows from initial straight line
    if (showVectors) {
      for (let i = 1; i < optCtrl.length - 1; i++) {
        const [ix, iy] = initCtrl[i];
        const [ox, oy] = optCtrl[i];
        const disp = Math.hypot(ox - ix, oy - iy);
        const cp = new THREE.Mesh(
          new THREE.SphereGeometry(0.065, 12, 10),
          new THREE.MeshBasicMaterial({ color: disp > 0.12 ? 0xef4444 : 0x64748b })
        );
        cp.position.set(oy, ox, ALT);
        dynGroup.add(cp);
        if (disp > 0.12) {
          const arr = new THREE.ArrowHelper(
            new THREE.Vector3(oy - iy, ox - ix, 0).normalize(),
            new THREE.Vector3(iy, ix, ALT),
            disp,
            0xef4444,
            0.13,
            0.065
          );
          dynGroup.add(arr);
        }
      }
    }

    const padded = [optCtrl[0], optCtrl[0], ...optCtrl, optCtrl.at(-1), optCtrl.at(-1)];
    const spline2D = evalBSpline(padded, 100);
    activeCurvePts = (useSpline ? spline2D : guidePts).map(([x, y]) => new THREE.Vector3(y, x, ALT));

    dynGroup.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(activeCurvePts),
        new THREE.LineBasicMaterial({ color: useSpline ? 0x0071e3 : 0xd97706 })
      )
    );

    // Draw right-side velocity & acceleration continuity comparison
    const { ctx: c, w, h } = prepCanvas2D(velCanvas, velPane, velPane.clientHeight || 380);
    c.fillStyle = '#1d1d1f'; c.font = `600 12px ${SYS_FONT}`;
    c.fillText('traj_server 输出运动参考连续性对比（planning/pos_cmd）', 18, 24);

    const drawSub = (y0, subH, label, isAcc) => {
      c.fillStyle = '#fff'; c.strokeStyle = '#e2e5ec'; c.lineWidth = 1;
      roundRect(c, 18, y0, w - 36, subH, 10); c.fill(); c.stroke();
      c.fillStyle = '#515154'; c.font = `500 11px ${SYS_FONT}`;
      c.fillText(label, 28, y0 + 18);
      const mid = y0 + subH * 0.58;
      c.strokeStyle = '#e2e5ec'; c.beginPath(); c.moveTo(28, mid); c.lineTo(w - 28, mid); c.stroke();

      // Polyline discontinuous curve (amber dashed)
      c.strokeStyle = 'rgba(217,119,6,0.55)'; c.lineWidth = 1.6; c.setLineDash([4, 3]);
      c.beginPath();
      for (let i = 0; i <= 100; i++) {
        const u = i / 100;
        const spike = !isAcc
          ? (u < 0.35 ? 0.55 : u < 0.68 ? -0.48 : 0.35)
          : Math.abs(u - 0.35) < 0.025 || Math.abs(u - 0.68) < 0.025 ? 0.92 : 0.0;
        const x = 28 + u * (w - 56);
        const y = mid - spike * (subH * 0.38);
        i ? c.lineTo(x, y) : c.moveTo(x, y);
      }
      c.stroke(); c.setLineDash([]);

      // Smooth B-Spline C2 curve (Apple blue)
      c.strokeStyle = '#0071e3'; c.lineWidth = 2.3;
      c.beginPath();
      for (let i = 0; i <= 100; i++) {
        const u = i / 100;
        const val = !isAcc
          ? Math.sin(u * Math.PI * 2.1) * 0.52 * (maxV / 1.8)
          : Math.cos(u * Math.PI * 2.1) * 0.46 * (maxV / 1.8);
        const x = 28 + u * (w - 56);
        const y = mid - val * (subH * 0.38);
        i ? c.lineTo(x, y) : c.moveTo(x, y);
      }
      c.stroke();
    };

    drawSub(38, 132, `横向速度 vy(t)  ·  橙虚线=折线拐角阶跃突变  |  蓝实线=B-Spline 平滑连续 (≤${maxV.toFixed(1)}m/s)`, false);
    drawSub(182, 132, '横向加速度 ay(t) ∝ 期望横滚角 Roll  ·  折线拐角处需求无穷大角加速度导致过冲！', true);

    c.fillStyle = '#424245'; c.font = `10.5px ${MONO_FONT}`;
    c.fillText('planning_horizon = 1.5 × sensing_horizon · 免全局 ESDF，重规划 ~1 ms', 20, h - 18);

    caption.textContent =
      '拖动“主障碍柱横向位置 y”实时观察 EGO-Planner 如何无需计算全局 ESDF 距离场，直接沿引导路径在碰撞控制点上生成 {p, v} 排斥梯度，将三次 B 样条轨迹实时推入无碰平滑走廊！';
  }

  btnMode.onclick = () => {
    useSpline = !useSpline;
    btnMode.classList.toggle('active', useSpline);
    btnMode.textContent = useSpline ? '当前：EGO-Planner 三次 B 样条平滑轨迹' : '对比：未优化几何折线（拐角急停折返）';
    rebuild();
  };
  btnShowVec.onclick = () => {
    showVectors = !showVectors;
    btnShowVec.classList.toggle('active', showVectors);
    rebuild();
  };
  for (const s of [sObsY, sPush, sMaxV]) s.input.oninput = rebuild;
  rebuild();

  return startLoop(
    wrap,
    (dt) => {
      if (activeCurvePts.length >= 2) {
        const speed = 0.14 * (Number(sMaxV.input.value) / 1.4);
        uAnim = (((uAnim + dt * speed) % 1) + 1) % 1;
        const f = uAnim * (activeCurvePts.length - 1);
        const i = Math.max(0, Math.min(activeCurvePts.length - 2, Math.floor(f)));
        const r = f - i;
        quad.root.position.lerpVectors(activeCurvePts[i], activeCurvePts[i + 1], r);
        const tang = activeCurvePts[i + 1].clone().sub(activeCurvePts[i]);
        quad.root.rotation.set(-0.12, tang.x * 0.4, 0, 'ZYX');
      }
      quad.setRotorSpeeds([0.95, 0.95, 0.95, 0.95], dt, false);
      studio.renderer.render(studio.scene, studio.camera);
    },
    () => studio.dispose()
  );
}

/* ============================================================================
 * 2. Chapter 9 — 4-Person Crew Flight SOP & Sim-to-Real 6-Layer Diagnostics
 * ============================================================================ */
export function mountFlightSopSim2Real(host) {
  const wrap = el('div', 'ib-card');
  const tabs = el('div', 'ib-header-tabs');
  const tabSop = el('button', 'active', '四人机组实飞前核查与遥控器救机推演');
  const tabDiag = el('button', '', 'Sim-to-Real 真机非理想效应与六层排障树');
  tabs.append(tabSop, tabDiag);
  wrap.append(tabs);

  // ---- Panel A: Crew SOP & RC Emergency Switches ----
  const panelSop = el('div', 'ib-panel');
  const sopRow = el('div', 'ib-chip-row');
  sopRow.style.padding = '12px 18px 6px';
  const rcRow = el('div', 'ib-chip-row');
  rcRow.style.padding = '4px 18px 10px';
  const sopWrap = el('div', 'ib-canvas-wrap');
  const sopCanvas = document.createElement('canvas');
  sopCanvas.className = 'ib-plot-canvas';
  sopWrap.append(sopCanvas);
  const capSop = el('p', 'ib-caption');
  panelSop.append(sopRow, rcRow, sopWrap, capSop);

  // ---- Panel B: Dual-Drone Sim-to-Real & 6-Layer Fault Locator ----
  const panelDiag = el('div', 'ib-panel');
  panelDiag.hidden = true;
  const faultRow = el('div', 'ib-chip-row');
  faultRow.style.padding = '12px 18px 8px';

  const splitDiag = el('div', 'ib-split');
  const diagStage = el('div', 'ib-split-pane ib-stage ib-stage-compact');
  const legDiag = el('div', 'ib-legend');
  legDiag.innerHTML = '<span><i style="background:#94a3b8"></i>仿真理想真值机</span><span><i style="background:#0071e3"></i>实飞真机轨迹</span>';
  diagStage.append(legDiag);

  const layerPane = el('div', 'ib-split-pane');
  const layerCanvas = document.createElement('canvas');
  layerCanvas.className = 'ib-bus-canvas';
  layerPane.append(layerCanvas);
  splitDiag.append(diagStage, layerPane);
  const capDiag = el('p', 'ib-caption');
  panelDiag.append(faultRow, splitDiag, capDiag);

  wrap.append(panelSop, panelDiag);
  host.append(wrap);

  const CHECKS = [
    { key: 'ekf', label: '✓ QGC: EKF2_AID_MASK=Vision & HGT=Vision', failMsg: '✕ 未将 EKF2_HGT_MODE 设为 Vision：室内气压计受桨洗气流干扰，起飞瞬间定高发散冲顶！' },
    { key: 'topic', label: '✓ 雷达话题已由 /laser/scan 改为实机 /scan', failMsg: '✕ 直接拷入仿真代码未改雷达话题名：实机节点订阅 /laser/scan 永远为空，遇障碍直撞！' },
    { key: 'reboot', label: '✓ 电池重新上电清零 IMU/T265 静置漂移', failMsg: '✕ 长时间通电静置未重启：开源飞控与 VIO 累积初值偏置，解锁后斜向漂移偏航！' },
    { key: 'cable', label: '✓ 已移除机载 HDMI 与键鼠连线', failMsg: '✕ 未拔 HDMI/键鼠线直接起飞：线缆拉扯机架力矩失衡甚至卷入旋转桨叶！' },
  ];
  const sopState = { ekf: true, topic: true, reboot: true, cable: true, rc: 'offboard' };

  CHECKS.forEach((ck) => {
    const b = el('button', 'active', ck.label);
    b.onclick = () => {
      sopState[ck.key] = !sopState[ck.key];
      b.classList.toggle('active', sopState[ck.key]);
      b.textContent = (sopState[ck.key] ? '✓ ' : '✕ 漏检: ') + ck.label.slice(2);
      drawSop();
    };
    sopRow.append(b);
  });

  const RC_MODES = [
    { id: 'offboard', label: '遥控器：SwD 下拨（正常程控 Offboard）' },
    { id: 'land', label: '应急 1：SwC 下拨 + SwD 上拨（飞手一键迫降）' },
    { id: 'kill', label: '应急 2：SwA 下拨 + 左杆打左（危急一键锁桨拍停！）' },
  ];
  const rcBtns = RC_MODES.map((m, i) => {
    const b = el('button', i === 0 ? 'active' : '', m.label);
    b.onclick = () => {
      sopState.rc = m.id;
      rcBtns.forEach((btn, j) => btn.classList.toggle('active', i === j));
      drawSop();
    };
    rcRow.append(b);
    return b;
  });

  function drawSop() {
    const { ctx: c, w, h } = prepCanvas2D(sopCanvas, sopWrap, 225);
    const missing = CHECKS.find((ck) => !sopState[ck.key]);
    const crews = [
      { role: '1. 飞手 (Pilot)', duty: '上电前确认四拨杆全上位；手不离杆，异常立即切迫降或锁桨' },
      { role: '2. 机载操作手', duty: 'NoMachine 连机载电脑，核对 gcs_url、实机 /scan 话题与 YAML' },
      { role: '3. QGC 地面站手', duty: '监控 EKF2 视觉融合、电池电压 >14.8V 与高度速度反馈' },
      { role: '4. 现场安全员', duty: '拔除 HDMI/键鼠，核对正反桨锁紧，清场后再允许解锁' },
    ];
    const gap = 12, cw = (w - 36 - gap * 3) / 4;
    crews.forEach((cr, idx) => {
      const x = 18 + idx * (cw + gap);
      c.fillStyle = '#ffffff'; c.strokeStyle = '#e2e5ec'; c.lineWidth = 1.2;
      roundRect(c, x, 14, cw, 92, 10); c.fill(); c.stroke();
      c.fillStyle = '#0071e3'; c.font = `600 12px ${SYS_FONT}`;
      c.fillText(cr.role, x + 10, 36);
      c.fillStyle = '#515154'; c.font = `11px ${SYS_FONT}`;
      c.fillText(cr.duty.slice(0, 14), x + 10, 60);
      c.fillText(cr.duty.slice(14, 28), x + 10, 78);
      if (cr.duty.length > 28) c.fillText(cr.duty.slice(28), x + 10, 95);
    });

    // Outcome banner
    const ok = !missing && sopState.rc === 'offboard';
    const isKill = sopState.rc === 'kill';
    const isLand = sopState.rc === 'land';
    c.fillStyle = missing || isKill ? '#fef2f2' : isLand ? '#fffbeb' : '#f0fdf4';
    c.strokeStyle = missing || isKill ? '#ef4444' : isLand ? '#f59e0b' : '#16a34a';
    c.lineWidth = 1.5;
    roundRect(c, 18, 122, w - 36, 86, 12);
    c.fill(); c.stroke();

    c.fillStyle = missing || isKill ? '#dc2626' : isLand ? '#b45309' : '#15803d';
    c.font = `600 13px ${SYS_FONT}`;
    const headline = isKill
      ? '⚡ 触发一键锁桨（Kill Switch）：PWM 立即归零停桨，飞机自由落体跌落（仅在即将伤人/撞网危急时刻使用！）'
      : isLand
        ? '🛬 触发一键迫降（AUTO.LAND）：退出外部 Offboard 程序接管，飞控自主垂直缓冲着陆'
        : missing
          ? missing.failMsg
          : '✓ 四人机组 SOP 全部核验通过：QGC 视觉融合正常，程控模式平稳闭环飞行！';
    c.fillText(headline, 32, 154);
    c.fillStyle = '#515154'; c.font = `11.5px ${SYS_FONT}`;
    c.fillText(
      '铁律：关闭终端 ≠ 飞机停止运动！仿真切真机只拷任务算法源码，严禁把仿真修改版 px4_com / shell 覆盖进真机。',
      32,
      184
    );
    capSop.textContent = '点击上方任意核查项取消勾选，模拟漏检时在真机现场引发的典型事故与遥控器接管处置。';
  }

  // ---- Panel B: Sim-to-Real Dual Drone + 6-Layer Fault Tree ----
  const studio = createMiniStudio(diagStage, { yaw: -1.0, pitch: 0.58, distance: 6.2, tx: 0.0, ty: 1.8, tz: 0.9 });
  const grid = new THREE.GridHelper(8, 8, 0xcbd2dc, 0xe4e8ef);
  grid.rotation.x = Math.PI / 2;
  grid.position.set(0, 1.8, 0);
  studio.scene.add(grid);

  const idealQuad = buildQuadrotor({ scale: 0.62 });
  idealQuad.root.traverse((o) => {
    if (o.isMesh) {
      o.material = o.material.clone();
      o.material.transparent = true;
      o.material.opacity = 0.28;
    }
  });
  const realQuad = buildQuadrotor({ scale: 0.62 });
  studio.scene.add(idealQuad.root, realQuad.root);

  const FAULT_MODES = [
    { id: 'none', label: '真机正常标定', layer: -1, cmd: 'rostopic hz /mavros/local_position/odom → 30.0 Hz', desc: '六层链路全部对齐，真机与仿真轨迹误差保持在厘米级。' },
    { id: 'lio_deg', label: '空旷场地 FAST-LIO 退化漂移', layer: 1, cmd: 'rostopic echo /Odometry → 位置缓慢发散漂移', desc: '最早偏离层：[2. 定位与状态估计] 空旷环境缺少几何特征导致激光里程计漂移，控制器忠实跟踪了错误的估计位置！' },
    { id: 'tf_flip', label: '传感器外参装反 90°', layer: 3, cmd: 'rosrun tf tf_echo base_link camera_link → RPY 轴向错误', desc: '最早偏离层：[4. 坐标与时间] 外参旋转未对齐，感知到的右方目标被解算到前方，飞机朝错误方向机动！' },
    { id: 'cpu_lag', label: '机载算力满载积压 180ms 延迟', layer: 2, cmd: 'rostopic delay /planning/pos_cmd → 0.18s (队列积压)', desc: '最早偏离层：[3. 接口与数据时效] 未做 VoxelGrid 降采样或 queue_size 过大导致控制指令滞后，闭环出现画龙震荡！' },
    { id: 'low_bat', label: '电池低压推重比衰减', layer: 5, cmd: 'rostopic echo /mavros/battery → voltage: 13.6V', desc: '最早偏离层：[6. 执行与反馈] 算法与指令均正常，但电池压降导致相同归一化油门下升力不足、高度明显掉高。' },
  ];
  let curDiag = FAULT_MODES[0];
  const fBtns = FAULT_MODES.map((fm, i) => {
    const b = el('button', i === 0 ? 'active' : '', fm.label);
    b.onclick = () => {
      curDiag = fm;
      fBtns.forEach((btn, j) => btn.classList.toggle('active', i === j));
    };
    faultRow.append(b);
    return b;
  });

  let simT = 0;

  tabSop.onclick = () => {
    tabSop.classList.add('active'); tabDiag.classList.remove('active');
    panelSop.hidden = false; panelDiag.hidden = true;
    drawSop();
  };
  tabDiag.onclick = () => {
    tabDiag.classList.add('active'); tabSop.classList.remove('active');
    panelDiag.hidden = false; panelSop.hidden = true;
  };

  const roSop = new ResizeObserver(() => { if (!panelSop.hidden) drawSop(); });
  roSop.observe(sopWrap);
  drawSop();

  return startLoop(
    wrap,
    (dt) => {
      if (panelDiag.hidden) return;
      simT += dt;
      // Ideal figure-8 / oval cruise around (x=1.8, y=0, z=1.35)
      const ix = 1.8 + 1.15 * Math.cos(simT * 0.9);
      const iy = 0.85 * Math.sin(simT * 1.8);
      const iz = 1.35;

      let rx = ix, ry = iy, rz = iz;
      if (curDiag.id === 'lio_deg') {
        rx += Math.sin(simT * 0.35) * 0.75 + 0.35;
        ry += Math.cos(simT * 0.28) * 0.65;
      } else if (curDiag.id === 'tf_flip') {
        rx = 1.8 - 0.85 * Math.sin(simT * 1.8);
        ry = 1.15 * Math.cos(simT * 0.9);
      } else if (curDiag.id === 'cpu_lag') {
        const lag = simT - 0.38;
        rx = 1.8 + 1.15 * Math.cos(lag * 0.9) + 0.22 * Math.sin(simT * 6.5);
        ry = 0.85 * Math.sin(lag * 1.8) + 0.22 * Math.cos(simT * 6.5);
      } else if (curDiag.id === 'low_bat') {
        rz = 0.62 + 0.08 * Math.sin(simT * 2.0);
      }

      idealQuad.root.position.set(iy, ix, iz);
      realQuad.root.position.set(ry, rx, rz);
      idealQuad.setRotorSpeeds([0.9, 0.9, 0.9, 0.9], dt, false);
      realQuad.setRotorSpeeds([0.9, 0.9, 0.9, 0.9], dt, false);
      studio.renderer.render(studio.scene, studio.camera);

      // Right 6-Layer Diagnostic Tree (from guide/debugging!)
      const { ctx: c, w, h } = prepCanvas2D(layerCanvas, layerPane, layerPane.clientHeight || 380);
      const LAYERS = [
        '1. 环境与构建 (分支 / 工作空间 / setup)',
        '2. 定位与状态估计 (VIO / FAST-LIO 可信度)',
        '3. 接口与数据节奏 (频率 / 延迟 / 队列积压)',
        '4. 坐标与时间对齐 (TF 外参 / 单位 / 时间戳)',
        '5. 算法与状态机流程 (条件转换 / 规划输出)',
        '6. 飞控执行与物理反馈 (模式 / 电压 / 推重比)',
      ];
      c.fillStyle = '#1d1d1f'; c.font = `600 12px ${SYS_FONT}`;
      c.fillText('六层排障定位树（定位最早偏离预期的一层）', 16, 22);

      LAYERS.forEach((name, idx) => {
        const y = 34 + idx * 45;
        const isRootCause = curDiag.layer === idx;
        const downstream = curDiag.layer >= 0 && idx > curDiag.layer;
        c.fillStyle = isRootCause ? '#fef2f2' : downstream ? '#fffbeb' : '#ffffff';
        c.strokeStyle = isRootCause ? '#ef4444' : downstream ? '#fcd34d' : '#e2e5ec';
        c.lineWidth = isRootCause ? 1.8 : 1.1;
        roundRect(c, 16, y, w - 32, 38, 9);
        c.fill(); c.stroke();
        c.fillStyle = isRootCause ? '#dc2626' : downstream ? '#b45309' : '#1d1d1f';
        c.font = `${isRootCause ? 600 : 500} 11.5px ${SYS_FONT}`;
        c.fillText(
          `${isRootCause ? '⚡ [最早根因] ' : downstream ? '↳ [下游受牵连] ' : '✓ '}${name}`,
          26,
          y + 23
        );
      });

      c.fillStyle = '#0071e3'; c.font = `11px ${MONO_FONT}`;
      c.fillText(`$ ${curDiag.cmd}`, 16, h - 18);
      capDiag.textContent = curDiag.desc;
    },
    () => {
      roSop.disconnect();
      studio.dispose();
    }
  );
}

/* ============================================================================
 * 3. Chapter 10 — Stage 5 Complete 17m x 8m Multi-Modal Arena Sandbox
 * ============================================================================ */
export function mountStage5Arena(host) {
  const wrap = el('div', 'ib-card');
  const stageBox = el('div', 'ib-stage');

  const topTabs = el('div', 'ib-float-tabs');
  const btnGlobal = el('button', 'active', '赛场全景俯瞰');
  const btnChase = el('button', '', '无人机跟随视角');
  topTabs.append(btnGlobal, btnChase);
  stageBox.append(topTabs);

  const hudCard = el('div', 'ib-part-card');
  const hTitle = el('strong');
  const hRole = el('span', 'ib-part-role');
  const hDesc = el('p');
  hudCard.append(hTitle, hRole, hDesc);
  stageBox.append(hudCard);

  const controls = el('div', 'ib-controls');
  const chipRow = el('div', 'ib-chip-row');
  const btnRoute120 = el('button', '', '常规单选路线（穿门 · 满分140）');
  const btnRoute180 = el('button', 'active', '跳关通道双刷路线（穿门+穿环 · 满分200/180加分制）');
  const btnReroll = el('button', '', '随机重生成赛场（柱林/门型/二维码/三靶标）');
  chipRow.append(btnRoute180, btnRoute120, btnReroll);
  const caption = el('p', 'ib-caption');
  controls.append(chipRow, caption);

  wrap.append(stageBox, controls);
  host.append(wrap);

  // Arena coordinates per PDF: x in [0..17], y in [-8..0].
  // Map to Three.js: X = -y - 4 (so y=0 is X=-4, y=-8 is X=+4), Y = x - 8.5 (so x=0 is Y=-8.5, x=17 is Y=+8.5), Z = z!
  const to3 = (ax, ay, az = 0) => new THREE.Vector3(-ay - 4.0, ax - 8.5, az);

  const studio = createMiniStudio(stageBox, { yaw: -0.78, pitch: 0.64, distance: 16.8, tx: 0.6, ty: -0.4, tz: 0.6, fov: 39 });
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(8.2, 17.2),
    new THREE.MeshBasicMaterial({ color: 0xedeff3, side: THREE.DoubleSide })
  );
  floor.position.z = -0.01;
  studio.scene.add(floor);
  const grid = new THREE.GridHelper(18, 18, 0xcbd2dc, 0xe1e5ec);
  grid.rotation.x = Math.PI / 2;
  studio.scene.add(grid);

  // Zone boundary lines (x=1, 7, 8, 12, 13 & y=-6 shortcut corridor wall)
  const zoneGroup = new THREE.Group();
  studio.scene.add(zoneGroup);
  const lineMat = new THREE.LineDashedMaterial({ color: 0x94a3b8, dashSize: 0.25, gapSize: 0.15 });
  for (const xDiv of [1, 7, 8, 12, 13]) {
    const g = new THREE.BufferGeometry().setFromPoints([to3(xDiv, 0, 0.01), to3(xDiv, -8, 0.01)]);
    const ln = new THREE.Line(g, lineMat);
    ln.computeLineDistances();
    zoneGroup.add(ln);
  }
  // Shortcut lane divider y=-6 for x in [1..12]
  zoneGroup.add(
    new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([to3(1, -6, 0.02), to3(12, -6, 0.02)]),
      new THREE.LineBasicMaterial({ color: 0xd97706 })
    )
  );

  const arenaGroup = new THREE.Group();
  const pathGroup = new THREE.Group();
  studio.scene.add(arenaGroup, pathGroup);

  const quad = buildQuadrotor({ scale: 0.72 });
  studio.scene.add(quad.root);

  let seed = 20261206;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  let fullBonusRoute = true;
  let chaseCam = false;
  let missionWaypoints = []; // {pos: Vector3, phase: string, score: number}
  let curQrWord = 'doubao';
  let targetPadY = -4;
  let uProg = 0;

  function buildArena() {
    arenaGroup.clear();
    pathGroup.clear();

    // 1. Takeoff H-pad at (0.5, -4), size 0.8m
    const hPad = new THREE.Mesh(
      new THREE.PlaneGeometry(0.8, 0.8),
      new THREE.MeshBasicMaterial({ color: 0x0071e3, side: THREE.DoubleSide })
    );
    hPad.position.copy(to3(0.5, -4, 0.02));
    arenaGroup.add(hPad);

    // 2. Random Pillars in x in [1.6..6.4], y in [-5.4..-0.6], r=0.1m (visual 0.14m), h=1.5m, clearance > 1.1m
    const pillars = [];
    let guard = 0;
    while (pillars.length < 9 && guard++ < 200) {
      const px = 1.6 + rnd() * 4.8;
      const py = -0.6 - rnd() * 4.8;
      if (pillars.every((q) => Math.hypot(px - q.x, py - q.y) > 1.25)) {
        pillars.push({ x: px, y: py });
      }
    }
    const matPil = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.5 });
    for (const p of pillars) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 1.5, 16), matPil);
      m.rotation.x = Math.PI / 2;
      m.position.copy(to3(p.x, p.y, 0.75));
      arenaGroup.add(m);
    }

    // 3. Doors in x in [8..12], y in [0..-3] (Door 1 at x=9.5, Door 2 fixed at x=12)
    // Door types: left y=-0.5, mid y=-1.5, right y=-2.5
    const doorCenters = [-0.5, -1.5, -2.5];
    const d1y = doorCenters[Math.floor(rnd() * 3)];
    const d2y = doorCenters[Math.floor(rnd() * 3)];
    const matDoor = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.45, transparent: true, opacity: 0.75 });
    for (const [dx, dy] of [[9.5, d1y], [12.0, d2y]]) {
      // Build door arch around opening (width 1.0m, height 1.5m)
      const leftPost = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 1.7), matDoor);
      leftPost.position.copy(to3(dx, dy + 0.5, 0.85));
      const rightPost = leftPost.clone();
      rightPost.position.copy(to3(dx, dy - 0.5, 0.85));
      const topBeam = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.14, 0.16), matDoor);
      topBeam.position.copy(to3(dx, dy, 1.68));
      arenaGroup.add(leftPost, rightPost, topBeam);
    }

    // 4. Square Ring in x in [9..11.5], y in [-5.3..-3.7], inner 1.0x0.75m, center z=1.2m
    const ringX = 9.3 + rnd() * 2.0;
    const ringY = -3.8 - rnd() * 1.3;
    const ringMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.45 });
    const rTop = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.08, 0.08), ringMat);
    rTop.position.copy(to3(ringX, ringY, 1.2 + 0.375));
    const rBot = rTop.clone();
    rBot.position.copy(to3(ringX, ringY, 1.2 - 0.375));
    const rL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.83), ringMat);
    rL.position.copy(to3(ringX, ringY + 0.5, 1.2));
    const rR = rL.clone();
    rR.position.copy(to3(ringX, ringY - 0.5, 1.2));
    // Two legs to ground
    const legL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.82), ringMat);
    legL.position.copy(to3(ringX, ringY + 0.45, 0.41));
    const legR = legL.clone();
    legR.position.copy(to3(ringX, ringY - 0.45, 0.41));
    arenaGroup.add(rTop, rBot, rL, rR, legL, legR);

    // 5. Visual Zone (x: 13..17): QR at (13.5, -4) + 3 shuffled pads at (15.5, -2/-4/-6)
    const names = ['doubao', 'qianwen', 'pangu'];
    // Fisher-Yates shuffle
    for (let i = 2; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [names[i], names[j]] = [names[j], names[i]];
    }
    curQrWord = names[Math.floor(rnd() * 3)];
    const padYs = [-2, -4, -6];
    targetPadY = padYs[names.indexOf(curQrWord)];

    const qrMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.65, 0.65),
      new THREE.MeshBasicMaterial({ color: 0x1e293b, side: THREE.DoubleSide })
    );
    qrMesh.position.copy(to3(13.5, -4, 0.02));
    arenaGroup.add(qrMesh);

    const padColors = { doubao: 0x2563eb, qianwen: 0x7c3aed, pangu: 0xd97706 };
    names.forEach((nm, idx) => {
      const isTarget = nm === curQrWord;
      const pm = new THREE.Mesh(
        new THREE.PlaneGeometry(0.7, 0.7),
        new THREE.MeshBasicMaterial({ color: padColors[nm], side: THREE.DoubleSide })
      );
      pm.position.copy(to3(15.5, padYs[idx], 0.02));
      arenaGroup.add(pm);
      if (isTarget) {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.44, 0.52, 28),
          new THREE.MeshBasicMaterial({ color: 0x16a34a, side: THREE.DoubleSide })
        );
        ring.position.copy(to3(15.5, padYs[idx], 0.03));
        arenaGroup.add(ring);
      }
    });

    // 6. Plan collision-free path through random pillars (x: 0.5 -> 7.5) using simple grid A*
    const pStart = [0.5, -3.5], pGoal = [7.5, -1.8];
    const res = 0.35;
    const cols = Math.round(7.5 / res) + 1, rows = Math.round(5.6 / res) + 1;
    const toG = ([x, y]) => [Math.max(0, Math.min(cols - 1, Math.round((x - 0.3) / res))), Math.max(0, Math.min(rows - 1, Math.round((-y - 0.3) / res)))];
    const toW = ([gx, gy]) => [0.3 + gx * res, -(0.3 + gy * res)];
    const blocked = (x, y) => pillars.some((p) => Math.hypot(x - p.x, y - p.y) < 0.52);
    const sc = toG(pStart), gc = toG(pGoal);
    const open = [[0, sc]], came = new Map([[sc.join(), null]]), cost = new Map([[sc.join(), 0]]);
    while (open.length) {
      open.sort((a, b) => a[0] - b[0]);
      const [, cur] = open.shift();
      const ck = cur.join();
      if (ck === gc.join()) break;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const nx = cur[0] + dx, ny = cur[1] + dy;
        if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
        const nk = `${nx},${ny}`;
        const [wx, wy] = toW([nx, ny]);
        if (nk !== gc.join() && blocked(wx, wy)) continue;
        const nc = cost.get(ck) + Math.hypot(dx, dy);
        if (!cost.has(nk) || nc < cost.get(nk)) {
          cost.set(nk, nc); came.set(nk, cur);
          open.push([nc + Math.hypot(gc[0] - nx, gc[1] - ny), [nx, ny]]);
        }
      }
    }
    const forestPts = [];
    let curr = came.has(gc.join()) ? gc : sc;
    while (curr) { forestPts.push(toW(curr)); curr = came.get(curr.join()); }
    forestPts.reverse();

    // Assemble complete multi-stage mission sequence!
    const rawSeq = [
      { x: 0.5, y: -4.0, z: 0.08, phase: '阶段 1：H 标解锁起飞', score: 0 },
      { x: 0.5, y: -4.0, z: 1.2, phase: '阶段 1：1.2m 稳定悬停 3 秒 (+20分)', score: 20 },
      ...forestPts.filter((_, i) => i % 3 === 0).map(([x, y]) => ({ x, y, z: 1.2, phase: '阶段 2：激光避障穿越随机柱林 (+30分)', score: 50 })),
      { x: 7.5, y: d1y, z: 1.2, phase: '阶段 3A：对准第一道随机门通道', score: 50 },
      { x: 9.5, y: d1y, z: 1.2, phase: '阶段 3A：穿过 1 号门 (+20分)', score: 70 },
      { x: 12.2, y: d2y, z: 1.2, phase: '阶段 3A：穿过 x=12 二号门 (+20分)', score: 90 },
    ];

    if (fullBonusRoute) {
      rawSeq.push(
        { x: 12.5, y: -7.0, z: 1.2, phase: '跳关走廊：进入右侧 y∈[-6,-8] 贯通走廊折返', score: 90 },
        { x: 7.5, y: -7.0, z: 1.2, phase: '跳关走廊：返回 x∈[7,8] 过渡区准备二刷穿环！', score: 90 },
        { x: 7.8, y: ringY, z: 1.2, phase: '阶段 3B：3D 点云模板匹配锁定方环中心', score: 90 },
        { x: ringX, y: ringY, z: 1.2, phase: '阶段 3B：精准穿过 1.0×0.75m 方环 (双刷加分 +60分！)', score: 150 },
        { x: 12.6, y: -4.0, z: 1.2, phase: '进入视觉识别区 (x∈[13,17])', score: 150 }
      );
    }

    const baseBeforeVis = fullBonusRoute ? 150 : 90;
    rawSeq.push(
      { x: 13.5, y: -4.0, z: 1.2, phase: `阶段 4A：下视相机解码二维码 → "${curQrWord}" (+10分)`, score: baseBeforeVis + 10 },
      { x: 15.5, y: targetPadY, z: 1.2, phase: `阶段 4B：视觉检索并飞临 "${curQrWord}" 图案垫正上方`, score: baseBeforeVis + 10 },
      { x: 15.5, y: targetPadY, z: 0.08, phase: `阶段 4B：精准降落至 "${curQrWord}" 靶标垫 (+40分 · 完赛！)`, score: baseBeforeVis + 50 }
    );

    missionWaypoints = rawSeq.map((s) => ({ ...s, pos: to3(s.x, s.y, s.z) }));
    pathGroup.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(missionWaypoints.map((m) => m.pos)),
        new THREE.LineBasicMaterial({ color: 0x0071e3 })
      )
    );
  }

  btnRoute180.onclick = () => {
    fullBonusRoute = true;
    btnRoute180.classList.add('active'); btnRoute120.classList.remove('active');
    uProg = 0; buildArena();
  };
  btnRoute120.onclick = () => {
    fullBonusRoute = false;
    btnRoute120.classList.add('active'); btnRoute180.classList.remove('active');
    uProg = 0; buildArena();
  };
  btnReroll.onclick = () => {
    uProg = 0; buildArena();
  };
  btnGlobal.onclick = () => {
    chaseCam = false;
    btnGlobal.classList.add('active'); btnChase.classList.remove('active');
    studio.orbit.target.set(0.6, -0.4, 0.6);
    studio.orbit.distance = 16.8; studio.orbit.yaw = -0.78; studio.orbit.pitch = 0.64;
    studio.syncCam();
  };
  btnChase.onclick = () => {
    chaseCam = true;
    btnChase.classList.add('active'); btnGlobal.classList.remove('active');
    studio.orbit.distance = 5.4; studio.orbit.pitch = 0.52;
  };

  buildArena();

  return startLoop(
    wrap,
    (dt) => {
      if (missionWaypoints.length >= 2) {
        uProg = (((uProg + dt * 0.055) % 1) + 1) % 1;
        const f = uProg * (missionWaypoints.length - 1);
        const i = Math.max(0, Math.min(missionWaypoints.length - 2, Math.floor(f)));
        const r = f - i;
        quad.root.position.lerpVectors(missionWaypoints[i].pos, missionWaypoints[i + 1].pos, r);
        quad.setRotorSpeeds([0.95, 0.95, 0.95, 0.95], dt, false);

        if (chaseCam) {
          studio.orbit.target.lerp(quad.root.position, 0.12);
          studio.syncCam();
        }

        const cur = missionWaypoints[i];
        hTitle.textContent = `第五关实时状态机 · 二维码指令 "${curQrWord}"`;
        hRole.textContent = `实时累计测试分：${cur.score} 分`;
        hDesc.textContent = cur.phase;
      }
      caption.textContent =
        `1:1 还原《第五关任务书》17m × 8m 封闭赛场（橙线右侧为 y∈[-6,-8] 跳关贯通通道）：本次随机二维码内容为 "${curQrWord}"，对应降落靶标位于 (15.5, ${targetPadY})。点击“随机重生成赛场”测试任意布局自适应！`;
      studio.renderer.render(studio.scene, studio.camera);
    },
    () => studio.dispose()
  );
}
