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
 * 1. Chapter 8 — Dual-Drone Polyline Overshoot vs EGO-Planner Elastic B-Spline
 * ============================================================================ */
export function mountEgoBspline(host) {
  const wrap = el('div', 'ib-card');
  const split = el('div', 'ib-split');

  const stageBox = el('div', 'ib-split-pane ib-stage ib-stage-compact');
  const legend = el('div', 'ib-legend');
  legend.innerHTML =
    '<span><i style="background:#0071e3"></i>蓝机：EGO 弹性软管丝滑贴弯</span>' +
    '<span><i style="background:#d97706"></i>黄机：折线尖角急刹甩尾</span>' +
    '<span><i style="background:#ef4444"></i>弹簧控制点推离 {p,v}</span>';
  stageBox.append(legend);

  const velPane = el('div', 'ib-split-pane');
  const velCanvas = document.createElement('canvas');
  velCanvas.className = 'ib-bus-canvas';
  velPane.append(velCanvas);
  split.append(stageBox, velPane);

  const controls = el('div', 'ib-controls');
  const chipRow = el('div', 'ib-chip-row');
  const btnMode = el('button', 'active', '★ 双机同场过弯PK（黄机折线甩尾 vs 蓝机样条贴弯）');
  const btnShowVec = el('button', 'active', '显示弹簧控制点推离 {p, v}');
  chipRow.append(btnMode, btnShowVec);

  const sliderGrid = el('div', 'ib-sliders');
  const sObsY = makeSlider('拖动障碍柱往航线上撞 y', -0.85, 0.85, 0.05, 0.08, (v) => `${Number(v).toFixed(2)} m`);
  const sPush = makeSlider('弹性推离安全半径 d_safe', 0.45, 1.15, 0.05, 0.80, (v) => `${Number(v).toFixed(2)} m`);
  const sMaxV = makeSlider('巡航目标速度 max_vel', 0.7, 2.4, 0.1, 1.5, (v) => `${Number(v).toFixed(1)} m/s`);
  sliderGrid.append(sObsY.row, sPush.row, sMaxV.row);
  const caption = el('p', 'ib-caption');
  controls.append(chipRow, sliderGrid, caption);

  wrap.append(split, controls);
  host.append(wrap);

  const studio = createMiniStudio(stageBox, { yaw: -1.12, pitch: 0.68, distance: 7.3, tx: 0.0, ty: 2.8, tz: 1.0 });
  const grid = new THREE.GridHelper(10, 10, 0xcbd2dc, 0xe4e8ef);
  grid.rotation.x = Math.PI / 2;
  grid.position.set(0, 2.8, 0);
  studio.scene.add(grid);

  const blueQuad = buildQuadrotor({ scale: 0.6 });
  const amberQuad = buildQuadrotor({ scale: 0.54 });
  const amberRing = new THREE.Mesh(
    new THREE.RingGeometry(0.18, 0.25, 24),
    new THREE.MeshBasicMaterial({ color: 0xd97706, side: THREE.DoubleSide })
  );
  amberRing.position.z = 0.02;
  amberQuad.root.add(amberRing);
  studio.scene.add(blueQuad.root, amberQuad.root);

  const dynGroup = new THREE.Group();
  studio.scene.add(dynGroup);

  let dualRace = true;
  let showVectors = true;
  let uAnim = 0;
  let splineCurve3 = [];
  let polyOvershoot3 = [];

  function evalBSpline(ctrl, samples = 96) {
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
    const matP = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.55, transparent: true, opacity: 0.46 });
    for (const p of pillars) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(p.r, p.r, p.h, 24), matP);
      m.rotation.x = Math.PI / 2;
      m.position.set(p.y, p.x, p.h / 2);
      dynGroup.add(m);
    }

    const initCtrl = [];
    for (let i = 0; i <= 8; i++) initCtrl.push([(5.6 * i) / 8, 0]);
    const optCtrl = initCtrl.map(([x, y]) => [x, y]);

    for (let iter = 0; iter < 28; iter++) {
      for (let i = 1; i < optCtrl.length - 1; i++) {
        let [qx, qy] = optCtrl[i];
        qx += (0.5 * (optCtrl[i - 1][0] + optCtrl[i + 1][0]) - qx) * 0.28;
        qy += (0.5 * (optCtrl[i - 1][1] + optCtrl[i + 1][1]) - qy) * 0.28;
        for (const p of pillars) {
          const dx = qx - p.x, dy = qy - p.y;
          const dist = Math.hypot(dx, dy);
          const req = p.r + dSafe;
          if (dist < req) {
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

    const guidePts = [optCtrl[0], optCtrl[3], optCtrl[5], optCtrl[8]];
    const guideLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(guidePts.map(([x, y]) => new THREE.Vector3(y, x, ALT))),
      new THREE.LineDashedMaterial({ color: 0xd97706, dashSize: 0.16, gapSize: 0.1 })
    );
    guideLine.computeLineDistances();
    dynGroup.add(guideLine);

    // Simulate realistic inertial overshoot trajectory when tracking raw sharp polyline corners!
    polyOvershoot3 = [];
    for (let k = 0; k <= 96; k++) {
      const u = k / 96;
      const segF = u * (guidePts.length - 1);
      const idx = Math.min(guidePts.length - 2, Math.floor(segF));
      const r = segF - idx;
      let px = guidePts[idx][0] + (guidePts[idx + 1][0] - guidePts[idx][0]) * r;
      let py = guidePts[idx][1] + (guidePts[idx + 1][1] - guidePts[idx][1]) * r;
      // Add inertial corner whip right after vertices idx=1 and idx=2!
      const whip = Math.exp(-((u - 0.36) ** 2) / 0.004) * 0.28 * Math.sign(guidePts[1][1] || -1)
                 + Math.exp(-((u - 0.69) ** 2) / 0.004) * 0.26 * Math.sign(guidePts[2][1] - guidePts[1][1] || 1);
      polyOvershoot3.push(new THREE.Vector3(py + whip, px, ALT + 0.04));
    }

    if (showVectors) {
      for (let i = 1; i < optCtrl.length - 1; i++) {
        const [ix, iy] = initCtrl[i];
        const [ox, oy] = optCtrl[i];
        const disp = Math.hypot(ox - ix, oy - iy);
        const cp = new THREE.Mesh(
          new THREE.SphereGeometry(0.068, 12, 10),
          new THREE.MeshBasicMaterial({ color: disp > 0.12 ? 0xef4444 : 0x64748b })
        );
        cp.position.set(oy, ox, ALT);
        dynGroup.add(cp);
        if (disp > 0.12) {
          // Draw zig-zag spring coil pushing control point away!
          const spPts = [];
          for (let s = 0; s <= 8; s++) {
            const su = s / 8;
            const perpX = -(oy - iy) / disp, perpY = (ox - ix) / disp;
            const off = s === 0 || s === 8 ? 0 : (s % 2 === 0 ? 0.05 : -0.05);
            spPts.push(new THREE.Vector3(
              iy + (oy - iy) * su + perpX * off,
              ix + (ox - ix) * su + perpY * off,
              ALT
            ));
          }
          dynGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(spPts), new THREE.LineBasicMaterial({ color: 0xef4444 })));
        }
      }
    }

    const padded = [optCtrl[0], optCtrl[0], ...optCtrl, optCtrl.at(-1), optCtrl.at(-1)];
    const spline2D = evalBSpline(padded, 96);
    splineCurve3 = spline2D.map(([x, y]) => new THREE.Vector3(y, x, ALT));

    // Translucent glowing 3D Elastic B-Spline Corridor Tube!
    const curveObj = new THREE.CatmullRomCurve3(splineCurve3);
    dynGroup.add(
      new THREE.Mesh(
        new THREE.TubeGeometry(curveObj, 64, 0.085, 10, false),
        new THREE.MeshBasicMaterial({ color: 0x0071e3, transparent: true, opacity: 0.18 })
      ),
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(splineCurve3),
        new THREE.LineBasicMaterial({ color: 0x0071e3 })
      )
    );

    const { ctx: c, w, h } = prepCanvas2D(velCanvas, velPane, velPane.clientHeight || 380);
    c.fillStyle = '#1d1d1f'; c.font = `600 12px ${SYS_FONT}`;
    c.fillText('traj_server 运动参考对比（黄虚线=折线突变 vs 蓝实线=样条丝滑）', 18, 24);

    const drawSub = (y0, subH, label, isAcc) => {
      c.fillStyle = '#fff'; c.strokeStyle = '#e2e5ec'; c.lineWidth = 1;
      roundRect(c, 18, y0, w - 36, subH, 10); c.fill(); c.stroke();
      c.fillStyle = '#515154'; c.font = `500 11px ${SYS_FONT}`;
      c.fillText(label, 28, y0 + 18);
      const mid = y0 + subH * 0.58;
      c.strokeStyle = '#e2e5ec'; c.beginPath(); c.moveTo(28, mid); c.lineTo(w - 28, mid); c.stroke();

      c.strokeStyle = 'rgba(217,119,6,0.68)'; c.lineWidth = 1.8; c.setLineDash([4, 3]);
      c.beginPath();
      for (let i = 0; i <= 100; i++) {
        const u = i / 100;
        const spike = !isAcc
          ? (u < 0.35 ? 0.55 : u < 0.68 ? -0.48 : 0.35)
          : Math.abs(u - 0.35) < 0.03 || Math.abs(u - 0.68) < 0.03 ? 0.92 : 0.0;
        const x = 28 + u * (w - 56);
        const y = mid - spike * (subH * 0.38);
        i ? c.lineTo(x, y) : c.moveTo(x, y);
      }
      c.stroke(); c.setLineDash([]);

      c.strokeStyle = '#0071e3'; c.lineWidth = 2.4;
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

    drawSub(38, 132, `横向速度 vy(t)  ·  黄机拐角速度瞬变  |  蓝机连续平滑 (≤${maxV.toFixed(1)}m/s)`, false);
    drawSub(182, 132, '横向加速度 ay(t) ∝ 机身横滚倾角  ·  尖角处无穷大冲击导致黄机猛烈甩尾！', true);

    c.fillStyle = '#424245'; c.font = `10.5px ${MONO_FONT}`;
    c.fillText('planning_horizon = 1.5 × sensing_horizon · 免全局 ESDF，重规划 ~1 ms', 20, h - 18);

    caption.textContent =
      '拖动“拖动障碍柱往航线上撞 y”，亲眼观察石柱如何像磁铁一样把红色弹簧控制点顶开、蓝色发光软管实时自动弯曲，蓝机优雅侧倾贴弯而黄机在尖角猛烈甩尾！';
  }

  btnMode.onclick = () => {
    dualRace = !dualRace;
    btnMode.classList.toggle('active', dualRace);
    btnMode.textContent = dualRace ? '★ 双机同场过弯PK（黄机折线甩尾 vs 蓝机样条贴弯）' : '仅显示蓝机 EGO-Planner 软管飞行';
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
      if (splineCurve3.length >= 2) {
        const speed = 0.16 * (Number(sMaxV.input.value) / 1.4);
        uAnim = (((uAnim + dt * speed) % 1) + 1) % 1;
        const f = uAnim * (splineCurve3.length - 1);
        const i = Math.max(0, Math.min(splineCurve3.length - 2, Math.floor(f)));
        const r = f - i;
        blueQuad.root.position.lerpVectors(splineCurve3[i], splineCurve3[i + 1], r);
        const tang = splineCurve3[i + 1].clone().sub(splineCurve3[i]);
        blueQuad.root.rotation.set(-0.14, tang.x * 4.2, 0, 'ZYX');

        amberQuad.root.visible = dualRace;
        if (dualRace && polyOvershoot3.length >= 2) {
          amberQuad.root.position.lerpVectors(polyOvershoot3[i], polyOvershoot3[i + 1], r);
          const nearCorner = Math.abs(uAnim - 0.35) < 0.05 || Math.abs(uAnim - 0.68) < 0.05;
          amberQuad.root.rotation.set(nearCorner ? 0.34 : -0.12, nearCorner ? 0.38 * Math.sin(uAnim * 90) : 0, 0, 'ZYX');
          amberQuad.setRotorSpeeds([0.95, 0.95, 0.95, 0.95], dt, false);
        }
      }
      blueQuad.setRotorSpeeds([0.95, 0.95, 0.95, 0.95], dt, false);
      studio.renderer.render(studio.scene, studio.camera);
    },
    () => studio.dispose()
  );
}

/* ============================================================================
 * 2. Chapter 9 — 3D Netted Indoor Flight Test Arena & Animated 6-Layer Scope
 * ============================================================================ */
export function mountFlightSopSim2Real(host) {
  const wrap = el('div', 'ib-card');
  const tabs = el('div', 'ib-header-tabs');
  const tabSop = el('button', 'active', '三维室内试飞场事故剧场：桨洗乱蹦、扯线与遥控器救机');
  const tabDiag = el('button', '', 'Sim-to-Real 双机对比与六层信号波形排障仪');
  tabs.append(tabSop, tabDiag);
  wrap.append(tabs);

  // ---- Panel A: Real 3D Indoor Netted Flight Arena + RC Transmitter HUD ----
  const panelSop = el('div', 'ib-panel');
  const sopRow = el('div', 'ib-chip-row');
  sopRow.style.padding = '12px 18px 6px';
  const rcRow = el('div', 'ib-chip-row');
  rcRow.style.padding = '4px 18px 8px';

  const splitSop = el('div', 'ib-split');
  const sopStageBox = el('div', 'ib-split-pane ib-stage ib-stage-compact');
  const legSop = el('div', 'ib-legend');
  legSop.innerHTML =
    '<span><i style="background:#0071e3"></i>安全网试飞场 & 防摔海绵垫</span>' +
    '<span><i style="background:#ef4444"></i>漏检引发的真实物理事故</span>';
  sopStageBox.append(legSop);

  const rcPane = el('div', 'ib-split-pane');
  const rcCanvas = document.createElement('canvas');
  rcCanvas.className = 'ib-bus-canvas';
  rcPane.append(rcCanvas);
  splitSop.append(sopStageBox, rcPane);
  const capSop = el('p', 'ib-caption');
  panelSop.append(sopRow, rcRow, splitSop, capSop);

  // ---- Panel B: Dual-Drone Sim-to-Real & Animated 6-Layer Waveform Scope ----
  const panelDiag = el('div', 'ib-panel');
  panelDiag.hidden = true;
  const faultRow = el('div', 'ib-chip-row');
  faultRow.style.padding = '12px 18px 8px';

  const splitDiag = el('div', 'ib-split');
  const diagStage = el('div', 'ib-split-pane ib-stage ib-stage-compact');
  const legDiag = el('div', 'ib-legend');
  legDiag.innerHTML = '<span><i style="background:#94a3b8"></i>半透明仿真真值机</span><span><i style="background:#0071e3"></i>实飞真机轨迹</span>';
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
    { key: 'ekf', label: '✓ QGC高度源=Vision (点我改错成气压计!)', failMsg: '⚡ 气压计惨案：近地下洗气流涡环吹乱气压读数，飞机上下抽风猛蹿冲顶！快拨 SwC 迫降！' },
    { key: 'cable', label: '✓ 已拔除机载 HDMI 线 (点我忘拔线起飞!)', failMsg: '⚡ 忘拔 HDMI 线惨案：飞到 0.9m 瞬间黑线绷紧猛拽机身，侧翻失衡！快拨救机开关！' },
    { key: 'topic', label: '✓ 雷达话题已改 /scan (点我保留仿真名!)', failMsg: '⚡ 瞎子直撞：实机雷达发 /scan 而代码还在等 /laser/scan，飞机闭眼撞向测试柱！' },
    { key: 'reboot', label: '✓ 上电重启清零漂移 (点我带漂移起飞!)', failMsg: '⚡ 静置零偏累积：VIO 与 IMU 未重启清零，解锁后越飞越歪画大圈！' },
  ];
  const sopState = { ekf: true, cable: true, topic: true, reboot: true, rc: 'offboard' };

  CHECKS.forEach((ck) => {
    const b = el('button', 'active', ck.label);
    b.onclick = () => {
      sopState[ck.key] = !sopState[ck.key];
      b.classList.toggle('active', sopState[ck.key]);
      sopState.rc = 'offboard';
      rcBtns.forEach((rb, j) => rb.classList.toggle('active', j === 0));
      sopSim.t = 0; sopSim.z = 0.12; sopSim.x = 0; sopSim.y = 0;
    };
    sopRow.append(b);
  });

  const RC_MODES = [
    { id: 'offboard', label: '遥控器 SwD 下拨：自主程控飞行中' },
    { id: 'land', label: '🛬 救机1：拨动 SwC 一键飞控接管缓降' },
    { id: 'kill', label: '🛑 救机2：SwA + 左杆打左 危急锁桨断电！' },
  ];
  const rcBtns = RC_MODES.map((m, i) => {
    const b = el('button', i === 0 ? 'active' : '', m.label);
    b.onclick = () => {
      sopState.rc = m.id;
      rcBtns.forEach((btn, j) => btn.classList.toggle('active', i === j));
    };
    rcRow.append(b);
    return b;
  });

  // ---- Build 3D Indoor Netted Flight Cage (Panel A) ----
  const studioSop = createMiniStudio(sopStageBox, { yaw: -0.88, pitch: 0.48, distance: 5.8, tx: 0.0, ty: 0.4, tz: 0.95 });
  const gridSop = new THREE.GridHelper(6, 6, 0xcbd2dc, 0xe4e8ef);
  gridSop.rotation.x = Math.PI / 2;
  studioSop.scene.add(gridSop);

  // Blue Foam Crash Mat + Safety Net Cage Frame + Ground Laptop Desk + Test Pillar!
  const foamMat = new THREE.Mesh(
    new THREE.BoxGeometry(2.6, 2.8, 0.06),
    new THREE.MeshBasicMaterial({ color: 0xdbeafe })
  );
  foamMat.position.set(0, 0.3, 0.03);
  const cageWire = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(3.8, 4.2, 2.5)),
    new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.42 })
  );
  cageWire.position.set(0, 0.4, 1.25);

  const deskMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.65, 0.5, 0.65),
    new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.6 })
  );
  deskMesh.position.set(-1.35, -0.6, 0.32);

  const testPillar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.24, 2.2, 20),
    new THREE.MeshStandardMaterial({ color: 0x64748b, transparent: true, opacity: 0.48 })
  );
  testPillar.rotation.x = Math.PI / 2;
  testPillar.position.set(0, 1.65, 1.1);

  const sopQuad = buildQuadrotor({ scale: 0.72 });
  const sopShadow = createContactShadow(0.55);

  // 3D Prop-Wash Vortex Rings (for Baro height bug!)
  const vortexRings = new THREE.Group();
  for (let k = 0; k < 3; k++) {
    const vr = new THREE.Mesh(
      new THREE.RingGeometry(0.2 + k * 0.16, 0.25 + k * 0.16, 28),
      new THREE.MeshBasicMaterial({ color: 0x06b6d4, side: THREE.DoubleSide, transparent: true, opacity: 0.55 })
    );
    vortexRings.add(vr);
  }
  // 3D Black HDMI Tether Cable from desk (-1.1, -0.6, 0.65) to drone!
  const hdmiLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(Array.from({ length: 12 }, () => new THREE.Vector3())),
    new THREE.LineBasicMaterial({ color: 0x111827 })
  );
  // Amber Rescue Ring when SwC emergency land is engaged!
  const rescueHalo = new THREE.Mesh(
    new THREE.RingGeometry(0.36, 0.44, 32),
    new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide })
  );

  studioSop.scene.add(foamMat, cageWire, deskMesh, testPillar, sopQuad.root, sopShadow, vortexRings, hdmiLine, rescueHalo);

  const sopSim = { t: 0, x: 0, y: 0, z: 0.12 };

  // ---- Panel B: Sim-to-Real Dual Drone + Animated 6-Layer Waveform Scope ----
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
    { id: 'none', label: '真机正常标定', layer: -1, cmd: 'rostopic hz /mavros/local_position/odom → 30.0 Hz', desc: '六层信号波形全部平顺绿通，真机与半透明理想机严丝合缝！' },
    { id: 'lio_deg', label: '空旷场地 FAST-LIO 退化漂移', layer: 1, cmd: 'rostopic echo /Odometry → 协方差发散漂移', desc: '看第 2 层波形最先变红畸变！空旷场地缺少几何特征导致里程计飘走，下游规划与飞控全被带沟里！' },
    { id: 'tf_flip', label: '传感器外参装反 90°', layer: 3, cmd: 'rosrun tf tf_echo base_link camera_link → RPY 错位', desc: '看第 4 层相位反转！外参旋转差了 90°，原本向前的轨迹被解算成向侧面横冲！' },
    { id: 'cpu_lag', label: '算力满载积压 180ms 延迟', layer: 2, cmd: 'rostopic delay /planning/pos_cmd → 0.18s 队列积压', desc: '看第 3 层脉冲拥堵滞后！未做降采样导致旧帧排队，真机追着过时指令来回画龙震荡！' },
    { id: 'low_bat', label: '电池低压推重比衰减', layer: 5, cmd: 'rostopic echo /mavros/battery → 13.6V (<3.5V/片)', desc: '前 5 层信号全绿正常，唯独第 6 层物理执行动力不足，真机明显掉高贴地！' },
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
  };
  tabDiag.onclick = () => {
    tabDiag.classList.add('active'); tabSop.classList.remove('active');
    panelDiag.hidden = false; panelSop.hidden = true;
  };

  return startLoop(
    wrap,
    (dt) => {
      simT += dt;

      if (!panelSop.hidden) {
        sopSim.t += dt;
        const missing = CHECKS.find((ck) => !sopState[ck.key]);
        let roll = 0, pitch = 0, rotorSpd = 0.92;

        if (sopState.rc === 'kill') {
          // Kill switch: rotors STOP immediately, free-fall onto foam mat (z=0.09)!
          rotorSpd = 0;
          sopSim.z = Math.max(0.09, sopSim.z - dt * 3.4);
          roll = sopSim.z > 0.12 ? 0.25 : 0;
        } else if (sopState.rc === 'land') {
          // Smooth emergency land!
          sopSim.z = Math.max(0.09, sopSim.z - dt * 0.72);
          sopSim.x *= Math.max(0, 1 - dt * 2.5);
          sopSim.y *= Math.max(0, 1 - dt * 2.5);
          if (sopSim.z <= 0.1) rotorSpd = 0;
        } else if (!sopState.ekf) {
          // Barometer prop-wash pogo-jumping violently up and down!
          sopSim.x = 0.1 * Math.sin(sopSim.t * 2);
          sopSim.y = 0;
          sopSim.z = 1.15 + 0.78 * Math.sin(sopSim.t * 6.2);
          sopSim.z = Math.max(0.22, Math.min(2.25, sopSim.z));
          pitch = Math.sin(sopSim.t * 8) * 0.16;
        } else if (!sopState.cable) {
          // Snagged HDMI cable pulls taut at z=0.95m and yanks drone sideways toward desk (-1.35, -0.6)!
          const climb = Math.min(1.05, 0.15 + sopSim.t * 0.65);
          sopSim.z = climb;
          if (climb > 0.82) {
            sopSim.y = -0.52 - Math.sin(sopSim.t * 9) * 0.08;
            sopSim.x = -0.18;
            roll = -0.58; // Steep yank tilt toward desk!
          }
        } else if (!sopState.topic) {
          // Blind collision into testPillar at x=1.4!
          sopSim.z = 1.15;
          const cyc = (sopSim.t * 0.85) % 2.4;
          sopSim.x = Math.min(1.38, cyc);
          sopSim.y = 0;
          if (sopSim.x >= 1.35) pitch = 0.42 * Math.sin(sopSim.t * 28); // Impact shudder!
        } else if (!sopState.reboot) {
          // Toilet-bowl spiral drift!
          sopSim.z = 1.15;
          const rad = Math.min(1.1, sopSim.t * 0.18);
          sopSim.x = 0.4 + Math.cos(sopSim.t * 2.2) * rad;
          sopSim.y = Math.sin(sopSim.t * 2.2) * rad;
          roll = 0.22;
        } else {
          // All checks passed: rock-solid 1.20m hover + gentle safe cruise before pillar!
          sopSim.z = 1.2;
          sopSim.x = 0.45 + Math.sin(sopSim.t * 1.1) * 0.35;
          sopSim.y = 0;
        }

        sopQuad.root.position.set(sopSim.y, sopSim.x, sopSim.z);
        sopQuad.root.rotation.set(pitch, roll, 0, 'ZYX');
        sopQuad.setRotorSpeeds([rotorSpd, rotorSpd, rotorSpd, rotorSpd], dt, false);
        sopShadow.position.set(sopSim.y, sopSim.x, 0.07);

        // Prop-wash vortex rings when Baro is active!
        vortexRings.visible = !sopState.ekf && rotorSpd > 0;
        if (vortexRings.visible) {
          vortexRings.children.forEach((vr, idx) => {
            const ph = ((sopSim.t * 2.4 + idx / 3) % 1);
            vr.position.set(sopSim.y, sopSim.x, 0.08 + (1 - ph) * 0.35);
            vr.scale.setScalar(0.6 + ph * 1.6);
            vr.material.opacity = (1 - ph) * 0.65;
          });
        }

        // 3D HDMI Tether Cable when forgotten!
        hdmiLine.visible = !sopState.cable;
        if (hdmiLine.visible) {
          const cPts = [];
          const p0 = new THREE.Vector3(-1.1, -0.55, 0.65);
          const p1 = new THREE.Vector3(sopSim.y - 0.1, sopSim.x, sopSim.z);
          for (let k = 0; k <= 11; k++) {
            const u = k / 11;
            const v = new THREE.Vector3().lerpVectors(p0, p1, u);
            const sag = sopSim.z > 0.85 ? 0.02 : Math.sin(u * Math.PI) * 0.28;
            v.z -= sag;
            cPts.push(v);
          }
          hdmiLine.geometry.setFromPoints(cPts);
          hdmiLine.material.color.setHex(sopSim.z > 0.85 ? 0xef4444 : 0x111827);
        }

        rescueHalo.visible = sopState.rc === 'land';
        rescueHalo.position.set(sopSim.y, sopSim.x, sopSim.z + 0.05);

        studioSop.renderer.render(studioSop.scene, studioSop.camera);

        // Right Pane: Interactive 2D RC Transmitter Switch Console + 4-Crew Live Status!
        const { ctx: c, w, h } = prepCanvas2D(rcCanvas, rcPane, rcPane.clientHeight || 380);
        c.fillStyle = '#ffffff'; c.strokeStyle = '#e2e5ec'; c.lineWidth = 1.3;
        roundRect(c, 16, 12, w - 32, 168, 12); c.fill(); c.stroke();

        c.fillStyle = '#1d1d1f'; c.font = `600 12px ${SYS_FONT}`;
        c.fillText('🎮 飞手遥控器拨杆实时面板（异常时绝不是敲 Ctrl+C 关终端！）', 28, 34);

        const drawSwitch = (sx, name, stateLabel, col, down) => {
          c.fillStyle = '#f8fafc'; c.strokeStyle = col; c.lineWidth = 1.6;
          roundRect(c, sx, 48, (w - 84) / 3, 114, 10); c.fill(); c.stroke();
          const swMid = sx + (w - 84) / 6;
          c.fillStyle = '#334155'; c.font = `700 11.5px ${MONO_FONT}`;
          c.fillText(name, swMid - 16, 68);
          // Physical toggle slot + lever knob!
          c.fillStyle = '#cbd5e1'; roundRect(c, swMid - 7, 78, 14, 48, 7); c.fill();
          c.fillStyle = col;
          c.beginPath(); c.arc(swMid, down ? 116 : 88, 9, 0, Math.PI * 2); c.fill();
          c.font = `600 10.5px ${SYS_FONT}`;
          c.fillText(stateLabel, sx + 10, 148);
        };

        drawSwitch(28, 'SwD 程控', sopState.rc === 'offboard' ? '▼ Offboard接管' : '▲ 已退出程控', sopState.rc === 'offboard' ? '#0071e3' : '#64748b', sopState.rc === 'offboard');
        drawSwitch(28 + (w - 84) / 3 + 14, 'SwC 迫降', sopState.rc === 'land' ? '▼ 紧急缓降中!' : '▲ 待命上位', sopState.rc === 'land' ? '#d97706' : '#64748b', sopState.rc === 'land');
        drawSwitch(28 + ((w - 84) / 3 + 14) * 2, 'SwA 锁桨', sopState.rc === 'kill' ? '▼ 已断电停桨!' : '▲ 安全上位', sopState.rc === 'kill' ? '#ef4444' : '#64748b', sopState.rc === 'kill');

        // Bottom Crew & Live Alert Card
        const alertY = 192, alertH = h - alertY - 12;
        const isBad = !!missing && sopState.rc === 'offboard';
        c.fillStyle = isBad ? '#fff1f2' : sopState.rc !== 'offboard' ? '#fffbeb' : '#f0fdf4';
        c.strokeStyle = isBad ? '#ef4444' : sopState.rc !== 'offboard' ? '#f59e0b' : '#16a34a';
        c.lineWidth = 1.5;
        roundRect(c, 16, alertY, w - 32, alertH, 12); c.fill(); c.stroke();

        c.fillStyle = isBad ? '#dc2626' : sopState.rc !== 'offboard' ? '#b45309' : '#15803d';
        c.font = `600 12px ${SYS_FONT}`;
        const msg =
          sopState.rc === 'kill'
            ? '🛑 已执行 SwA 锁桨断电：四电机归零跌落海绵垫（仅在即将伤人危急关头使用！）'
            : sopState.rc === 'land'
              ? '🛬 已执行 SwC 一键迫降：飞控夺回控制权，切断错误外部指令平稳缓冲着陆！'
              : missing
                ? missing.failMsg
                : '✓ 四人机组核查全绿通过：飞手守杆、安全员已拔线、QGC 视觉定高稳稳悬停！';
        c.fillText(msg.slice(0, 34), 28, alertY + 28);
        if (msg.length > 34) c.fillText(msg.slice(34), 28, alertY + 48);

        c.fillStyle = '#475569'; c.font = `10.5px ${SYS_FONT}`;
        c.fillText('四人分工：1.飞手守杆 · 2.操作手查话题 · 3.QGC盯视觉与电压 · 4.安全员拔线清场', 26, alertY + alertH - 20);

        capSop.textContent =
          '点上方任意蓝色按钮模拟“忘改视觉定高”或“忘拔 HDMI 线”，在左窗亲眼看三维事故演出来，再点“救机1：拨动 SwC”亲手救下飞机！';
        return;
      }

      // ---- Panel B: Sim-to-Real Dual Drone + Live Waveform 6-Layer Scope ----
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

      // Right Animated 6-Layer Signal Waveform Scope!
      const { ctx: c, w, h } = prepCanvas2D(layerCanvas, layerPane, layerPane.clientHeight || 380);
      const LAYERS = [
        '1. 环境构建 (分支 / setup 顺序)',
        '2. 定位估计 (VIO / FAST-LIO)',
        '3. 接口时效 (频率 / 队列延迟)',
        '4. 坐标时间 (TF 外参 / 单位)',
        '5. 算法流程 (状态机 / 规划)',
        '6. 飞控执行 (模式 / 电池推重)',
      ];
      c.fillStyle = '#1d1d1f'; c.font = `600 12px ${SYS_FONT}`;
      c.fillText('六层实时信号示波器（一眼锁定最早畸变的那一层！）', 16, 22);

      LAYERS.forEach((name, idx) => {
        const y = 34 + idx * 46;
        const isRoot = curDiag.layer === idx;
        const down = curDiag.layer >= 0 && idx > curDiag.layer;
        const col = isRoot ? '#ef4444' : down ? '#d97706' : '#16a34a';

        c.fillStyle = isRoot ? '#fff1f2' : down ? '#fffbeb' : '#ffffff';
        c.strokeStyle = isRoot ? '#ef4444' : down ? '#fcd34d' : '#e2e5ec';
        c.lineWidth = isRoot ? 2.0 : 1.1;
        roundRect(c, 16, y, w - 32, 39, 9);
        c.fill(); c.stroke();

        c.fillStyle = isRoot ? '#dc2626' : down ? '#b45309' : '#1d1d1f';
        c.font = `${isRoot ? 600 : 500} 11px ${SYS_FONT}`;
        c.fillText(`${isRoot ? '⚡[根因] ' : down ? '↳[牵连] ' : '✓ '}${name}`, 24, y + 24);

        // Live mini oscilloscope waveform on the right half of each layer bar!
        const wx0 = Math.max(245, w * 0.58), ww = w - 28 - wx0, wyMid = y + 20;
        c.strokeStyle = col; c.lineWidth = 1.8;
        c.beginPath();
        for (let k = 0; k <= 36; k++) {
          const u = k / 36;
          let amp = Math.sin(u * Math.PI * 4 - simT * 6) * 7;
          if (isRoot) amp = Math.sin(u * 29 + simT * 18) * 11; // Jagged fault burst!
          else if (down) amp = Math.sin(u * Math.PI * 4 - simT * 6 + 1.4) * 9 + Math.cos(u * 19) * 3;
          const px = wx0 + u * ww, py = wyMid - amp;
          k ? c.lineTo(px, py) : c.moveTo(px, py);
        }
        c.stroke();
      });

      c.fillStyle = '#0071e3'; c.font = `600 11px ${MONO_FONT}`;
      c.fillText(`$ ${curDiag.cmd}`, 16, h - 16);
      capDiag.textContent = curDiag.desc;
    },
    () => {
      studioSop.dispose();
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
