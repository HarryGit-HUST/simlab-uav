/**
 * Vivid animated physics & system-architecture diagram explainers (Chapters 1 & 3).
 * Replaces static ASCII art and text walls with tangible, interactive Retina visual simulations.
 */
import { el, makeSlider, prepCanvas2D, roundRect, startLoop } from './interactive-studio.mjs';

const SYS_FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", sans-serif';
const MONO_FONT = '"SF Mono", ui-monospace, Menlo, Consolas, monospace';

/* ============================================================================
 * 1. Chapter 1 — Counter-Torque, Tilt Altitude-Drop Physics & Power/Signal Topology
 * ============================================================================ */
export function mountPowerSignalFlow(host) {
  const wrap = el('div', 'ib-card');
  const tabs = el('div', 'ib-header-tabs');
  const tabPhys = el('button', 'active', '反扭配平与前倾“掉高”物理实验室');
  const tabTopo = el('button', '', '整机强电大电流 vs 弱电信号脉冲拓扑');
  tabs.append(tabPhys, tabTopo);
  wrap.append(tabs);

  // ---- Panel A: Counter-Torque + Tilt Altitude Drop ----
  const panelPhys = el('div', 'ib-panel');
  const physWrap = el('div', 'ib-canvas-wrap');
  physWrap.style.paddingTop = '10px';
  const physCanvas = document.createElement('canvas');
  physCanvas.className = 'ib-plot-canvas';
  physWrap.append(physCanvas);

  const physCtrl = el('div', 'ib-controls');
  const physSliders = el('div', 'ib-sliders');
  const sTilt = makeSlider('机身前倾俯仰角 θ', 0, 34, 1, 22, (v) => `${v}°`);
  const btnComp = el('button', 'ib-reset-btn active', '✓ 已开启飞控 1/cosθ 自动补油门');
  const btnSameDir = el('button', 'ib-reset-btn', '故障实验：把 4 只桨全改成同向旋转！');
  physSliders.append(sTilt.row, btnComp, btnSameDir);
  const capPhys = el('p', 'ib-caption');
  physCtrl.append(physSliders, capPhys);
  panelPhys.append(physWrap, physCtrl);

  // ---- Panel B: Strong Power vs Weak Signal Animated Topology ----
  const panelTopo = el('div', 'ib-panel');
  panelTopo.hidden = true;
  const topoWrap = el('div', 'ib-canvas-wrap');
  topoWrap.style.paddingTop = '10px';
  const topoCanvas = document.createElement('canvas');
  topoCanvas.className = 'ib-plot-canvas';
  topoWrap.append(topoCanvas);

  const topoCtrl = el('div', 'ib-controls');
  const topoSliders = el('div', 'ib-sliders');
  const sThrottle = makeSlider('模拟推油门负载（观察电流与压降）', 10, 100, 5, 55, (v) => `${v}% 油门`);
  const btnVib = el('button', 'ib-reset-btn active', '✓ 飞控减震球正常隔离高频振动');
  topoSliders.append(sThrottle.row, btnVib);
  const capTopo = el('p', 'ib-caption');
  topoCtrl.append(topoSliders, capTopo);
  panelTopo.append(topoWrap, topoCtrl);

  wrap.append(panelPhys, panelTopo);
  host.append(wrap);

  let autoBoost = true;
  let allSameSpin = false;
  let dampingOk = true;
  let propAngle = 0;
  let bodySpinYaw = 0;
  let droneY = 0; // vertical offset in pixels (+ is down/drop!)
  let droneVy = 0;
  let droneTrail = [];
  let pulseT = 0;

  btnComp.onclick = () => {
    autoBoost = !autoBoost;
    btnComp.classList.toggle('active', autoBoost);
    btnComp.textContent = autoBoost ? '✓ 已开启飞控 1/cosθ 自动补油门' : '✕ 关闭补油门（观察倾斜掉高！）';
    droneY = 0; droneVy = 0; droneTrail = [];
  };
  btnSameDir.onclick = () => {
    allSameSpin = !allSameSpin;
    btnSameDir.classList.toggle('active', allSameSpin);
    btnSameDir.textContent = allSameSpin ? '⚠ 故障中：4桨同向顺时针，反扭叠加疯狂自旋！' : '故障实验：把 4 只桨全改成同向旋转！';
    if (!allSameSpin) bodySpinYaw = 0;
  };
  sTilt.input.oninput = () => {
    sTilt.val.textContent = sTilt.fmt(sTilt.input.value);
    droneTrail = [];
  };
  sThrottle.input.oninput = () => {
    sThrottle.val.textContent = sThrottle.fmt(sThrottle.input.value);
  };
  btnVib.onclick = () => {
    dampingOk = !dampingOk;
    btnVib.classList.toggle('active', dampingOk);
    btnVib.textContent = dampingOk ? '✓ 飞控减震球正常隔离高频振动' : '⚠ 未装减震球：电机振动灌入 IMU 乱打油门！';
  };

  tabPhys.onclick = () => {
    tabPhys.classList.add('active'); tabTopo.classList.remove('active');
    panelPhys.hidden = false; panelTopo.hidden = true;
  };
  tabTopo.onclick = () => {
    tabTopo.classList.add('active'); tabPhys.classList.remove('active');
    panelTopo.hidden = false; panelPhys.hidden = true;
  };

  function drawPhys(dt) {
    const { ctx: c, w, h } = prepCanvas2D(physCanvas, physWrap, 285);
    const midX = w * 0.44;

    // Left Card: Top-Down X-Quadrotor Counter-Torque Diagram
    c.fillStyle = '#ffffff'; c.strokeStyle = allSameSpin ? '#ef4444' : '#e2e5ec'; c.lineWidth = 1.3;
    roundRect(c, 14, 10, midX - 22, h - 20, 12); c.fill(); c.stroke();

    c.fillStyle = '#1d1d1f'; c.font = `600 12px ${SYS_FONT}`;
    c.fillText('① 俯视反扭力矩配平（对角同向 · 相邻反向）', 26, 30);

    const cx = 14 + (midX - 22) / 2, cy = h * 0.55;
    if (allSameSpin) bodySpinYaw -= dt * 5.8; // Newton's 3rd law: 4 CW props -> violent CCW body spin!

    c.save();
    c.translate(cx, cy);
    c.rotate(bodySpinYaw);

    // Nose indicator arrow
    c.fillStyle = '#0071e3';
    c.beginPath(); c.moveTo(0, -82); c.lineTo(-7, -68); c.lineTo(7, -68); c.closePath(); c.fill();
    c.font = `600 10.5px ${SYS_FONT}`; c.fillText('机头', -11, -86);

    // Carbon X arms
    const armR = 54;
    const motors = [
      { label: 'M3', dx: -armR, dy: -armR, dir: 1, tag: 'CW 顺' },
      { label: 'M1', dx: armR, dy: -armR, dir: allSameSpin ? 1 : -1, tag: allSameSpin ? 'CW(装错!)' : 'CCW 逆' },
      { label: 'M2', dx: -armR, dy: armR, dir: allSameSpin ? 1 : -1, tag: allSameSpin ? 'CW(装错!)' : 'CCW 逆' },
      { label: 'M4', dx: armR, dy: armR, dir: 1, tag: 'CW 顺' },
    ];
    c.strokeStyle = '#334155'; c.lineWidth = 5; c.lineCap = 'round';
    for (const m of motors) {
      c.beginPath(); c.moveTo(0, 0); c.lineTo(m.dx, m.dy); c.stroke();
    }
    // FCU center plate
    c.fillStyle = '#1e293b'; roundRect(c, -18, -18, 36, 36, 7); c.fill();
    c.fillStyle = '#fff'; c.font = `700 9.5px ${MONO_FONT}`; c.fillText('PX4', -11, 3);

    // Spinning blades & counter-torque swirl arcs
    for (const m of motors) {
      const col = m.dir > 0 ? '#0071e3' : '#16a34a';
      c.save();
      c.translate(m.dx, m.dy);
      // Swirl ring
      c.strokeStyle = m.dir > 0 ? 'rgba(0,113,227,0.32)' : 'rgba(22,163,74,0.32)';
      c.lineWidth = 2;
      c.beginPath();
      c.arc(0, 0, 26, 0.2, Math.PI * 1.65);
      c.stroke();

      // Rotating 2-blade prop
      c.rotate(propAngle * m.dir);
      c.fillStyle = col;
      c.beginPath(); c.ellipse(0, 0, 24, 4.2, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#fff'; c.beginPath(); c.arc(0, 0, 3.5, 0, Math.PI * 2); c.fill();
      c.restore();

      c.fillStyle = allSameSpin && (m.label === 'M1' || m.label === 'M2') ? '#dc2626' : '#424245';
      c.font = `600 10px ${MONO_FONT}`;
      const lx = m.dx < 0 ? m.dx - 34 : m.dx - 16;
      const ly = m.dy < 0 ? m.dy - 30 : m.dy + 39;
      c.fillText(`${m.label} ${m.tag}`, lx, ly);
    }
    c.restore();

    if (allSameSpin) {
      c.fillStyle = '#dc2626'; c.font = `600 11px ${SYS_FONT}`;
      c.fillText('⚡ 净反扭力矩 4·M ≠ 0：机身剧烈逆时针陀螺自旋！', 24, h - 18);
    } else {
      c.fillStyle = '#16a34a'; c.font = `500 11px ${SYS_FONT}`;
      c.fillText('✓ M1+M2 逆时针反扭 与 M3+M4 顺时针反扭 完美抵消', 24, h - 18);
    }

    // Right Card: Side-View Tilt Force Decomposition & Altitude Drop Trajectory
    const rx = midX + 6, rw = w - rx - 14;
    c.fillStyle = '#ffffff'; c.strokeStyle = '#e2e5ec'; c.lineWidth = 1.3;
    roundRect(c, rx, 10, rw, h - 20, 12); c.fill(); c.stroke();

    const deg = Number(sTilt.input.value);
    const rad = (deg * Math.PI) / 180;
    const cosT = Math.cos(rad), sinT = Math.sin(rad);
    const totalT = autoBoost ? 1 / cosT : 1.0; // relative to mg=1
    const vertT = totalT * cosT; // = 1.0 if boosted, cosT if unboosted!
    const horizT = totalT * sinT;

    // Integrate vertical motion when vertT < 1.0
    if (!autoBoost && deg > 0) {
      droneVy += (1.0 - vertT) * 68 * dt;
      droneY += droneVy * dt;
      if (droneY > 64) { droneY = 0; droneVy = 0; droneTrail = []; }
    } else {
      droneY += (0 - droneY) * Math.min(1, dt * 8);
      droneVy = 0;
    }
    droneTrail.push({ x: pulseT, y: droneY });
    if (droneTrail.length > 90) droneTrail.shift();

    c.fillStyle = '#1d1d1f'; c.font = `600 12px ${SYS_FONT}`;
    c.fillText('② 侧视倾转分力三角形与前飞“掉高度”实景', rx + 14, 30);

    const refY = 128;
    // Target hover altitude dashed line
    c.setLineDash([5, 4]); c.strokeStyle = '#94a3b8'; c.lineWidth = 1.2;
    c.beginPath(); c.moveTo(rx + 20, refY); c.lineTo(rx + rw - 20, refY); c.stroke();
    c.setLineDash([]);
    c.fillStyle = '#64748b'; c.font = `10.5px ${SYS_FONT}`;
    c.fillText('期望定高线 h = 2.0m', rx + rw - 122, refY - 6);

    const dx = rx + rw * 0.44, dy = refY + droneY;

    // Animated sinking trail if uncompensated
    if (!autoBoost && deg > 2) {
      c.strokeStyle = 'rgba(239,68,68,0.45)'; c.lineWidth = 2; c.beginPath();
      for (let i = 0; i < 45; i++) {
        const u = i / 44;
        const tx = rx + 36 + u * (dx - rx - 36);
        const ty = refY + u * u * droneY;
        i ? c.lineTo(tx, ty) : c.moveTo(tx, ty);
      }
      c.stroke();
    }

    const drawArrow = (x1, y1, x2, y2, col, width = 2.4) => {
      const ang = Math.atan2(y2 - y1, x2 - x1);
      const len = Math.hypot(x2 - x1, y2 - y1);
      if (len < 3) return;
      c.strokeStyle = col; c.fillStyle = col; c.lineWidth = width;
      c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke();
      c.beginPath();
      c.moveTo(x2, y2);
      c.lineTo(x2 - 8 * Math.cos(ang - 0.42), y2 - 8 * Math.sin(ang - 0.42));
      c.lineTo(x2 - 8 * Math.cos(ang + 0.42), y2 - 8 * Math.sin(ang + 0.42));
      c.closePath(); c.fill();
    };

    const scaleF = 68;
    // Gravity mg downward
    drawArrow(dx, dy, dx, dy + scaleF, '#64748b', 2.2);
    c.fillStyle = '#475569'; c.font = `600 10.5px ${MONO_FONT}`;
    c.fillText('重力 mg', dx + 6, dy + scaleF - 4);

    // Vertical component T*cos(theta)
    const vLen = vertT * scaleF;
    const vCol = vertT < 0.98 ? '#ef4444' : '#16a34a';
    drawArrow(dx, dy, dx, dy - vLen, vCol, 2.4);
    c.fillStyle = vCol;
    c.fillText(`T·cosθ = ${(vertT * 100).toFixed(0)}% mg`, dx - 118, dy - vLen + 10);

    // Horizontal forward pull T*sin(theta)
    const hLen = horizT * scaleF;
    if (hLen > 3) {
      drawArrow(dx, dy - vLen, dx + hLen, dy - vLen, '#d97706', 2.0);
      c.fillStyle = '#d97706';
      c.fillText(`前飞分力 T·sinθ`, dx + hLen + 6, dy - vLen + 4);
    }

    // Total Thrust T along tilted body normal (forward = right!)
    drawArrow(dx, dy, dx + hLen, dy - vLen, '#0071e3', 3.0);
    c.fillStyle = '#0071e3';
    c.fillText(`总推力 T=${(totalT * 100).toFixed(0)}%`, dx + hLen * 0.55 + 8, dy - vLen * 0.5);

    // Draw side-profile quadrotor tilted forward by +rad
    c.save();
    c.translate(dx, dy);
    c.rotate(rad);
    c.strokeStyle = '#1e293b'; c.lineWidth = 4.5;
    c.beginPath(); c.moveTo(-34, 0); c.lineTo(34, 0); c.stroke();
    c.fillStyle = '#0071e3'; roundRect(c, -10, -7, 20, 9, 3); c.fill();
    for (const mx of [-30, 30]) {
      c.strokeStyle = '#334155'; c.lineWidth = 2.5;
      c.beginPath(); c.moveTo(mx, 0); c.lineTo(mx, -8); c.stroke();
      const bw = 13 * Math.abs(Math.cos(propAngle * 1.4)) + 3;
      c.strokeStyle = '#0071e3'; c.lineWidth = 2.5;
      c.beginPath(); c.moveTo(mx - bw, -9); c.lineTo(mx + bw, -9); c.stroke();
    }
    c.restore();

    c.fillStyle = !autoBoost && deg > 2 ? '#dc2626' : '#16a34a';
    c.font = `600 11px ${SYS_FONT}`;
    c.fillText(
      !autoBoost && deg > 2
        ? `⚠ 未补油门：竖直升力仅剩 ${(cosT * 100).toFixed(0)}% mg < 重力，飞机一边前冲一边往下掉高！`
        : `✓ 飞控自动将油门放大 1/cos(${deg}°) = ${totalT.toFixed(2)} 倍，竖直分力严格锁死 100% mg！`,
      rx + 14,
      h - 18
    );

    capPhys.textContent =
      '点击“关闭补油门”并把倾角拉到 25°，亲眼观察总升力倾斜后竖直托举力缩水导致的抛物线掉高；再点“把 4 只桨改成同向”观察失去反扭配平后的陀螺自旋。';
  }

  function drawTopo() {
    const { ctx: c, w, h } = prepCanvas2D(topoCanvas, topoWrap, 280);
    const thr = Number(sThrottle.input.value) / 100;
    const amps = (8 + thr * thr * 112).toFixed(1);
    const cellV = (4.20 - thr * 0.42).toFixed(2);
    const packV = (Number(cellV) * 4).toFixed(1);

    const drawNode = (x, y, nw, nh, title, sub1, sub2, borderCol, fill = '#ffffff') => {
      c.fillStyle = fill; c.strokeStyle = borderCol; c.lineWidth = 1.6;
      roundRect(c, x, y, nw, nh, 11); c.fill(); c.stroke();
      c.fillStyle = '#1d1d1f'; c.font = `600 12px ${SYS_FONT}`;
      c.fillText(title, x + 12, y + 22);
      c.fillStyle = '#475569'; c.font = `10.5px ${MONO_FONT}`;
      c.fillText(sub1, x + 12, y + 41);
      if (sub2) {
        c.fillStyle = '#0071e3'; c.font = `10.5px ${SYS_FONT}`;
        c.fillText(sub2, x + 12, y + 58);
      }
    };

    const drawPulsePipe = (x1, y1, x2, y2, col, thick, speed, count) => {
      c.strokeStyle = col; c.globalAlpha = 0.24; c.lineWidth = thick; c.lineCap = 'round';
      c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke();
      c.globalAlpha = 1.0;
      for (let i = 0; i < count; i++) {
        const u = (((pulseT * speed + i / count) % 1) + 1) % 1;
        const px = x1 + (x2 - x1) * u, py = y1 + (y2 - y1) * u;
        c.fillStyle = col;
        c.beginPath(); c.arc(px, py, thick * 0.62, 0, Math.PI * 2); c.fill();
      }
    };

    const c1 = 18, c2 = w * 0.36, c3 = w * 0.70, nw = w * 0.26;
    // Top Row: Strong Power (Red High-Current Bus)
    c.fillStyle = '#dc2626'; c.font = `700 11.5px ${SYS_FONT}`;
    c.fillText('⚡ 强电能量主干道（大电流高压驱动 · 粗硅胶线）', 20, 22);

    drawPulsePipe(c1 + nw, 68, c2, 68, '#ef4444', 6, 0.6 + thr * 1.8, 5);
    drawPulsePipe(c2 + nw, 68, c3, 68, '#f97316', 5, 0.8 + thr * 2.2, 6);
    // BEC 5V step-down vertical pipe
    drawPulsePipe(c2 + nw * 0.36, 104, c2 + nw * 0.36, 172, '#16a34a', 3.5, 0.7, 3);
    c.fillStyle = '#16a34a'; c.font = `600 10px ${MONO_FONT}`;
    c.fillText('BEC 5.0V ↓', c2 + nw * 0.36 - 68, 142);

    drawNode(c1, 34, nw, 70, '4S LiPo 动力锂电池', `${packV}V (单片 ${cellV}V)`, `实时放电电流: ${amps} A`, '#ef4444', '#fff5f5');
    drawNode(c2, 34, nw, 70, '4合1 ESC 电调板', 'DC → 三相高频逆变', '把数字信号放大为百安电流', '#f97316', '#fffaf5');
    drawNode(c3, 34, nw, 70, '4 × 无刷外转子电机', `转速 ${(1800 + thr * 9200).toFixed(0)} RPM`, '2212 低KV配大桨高效', '#ea580c', '#fffaf5');

    // Draw mini 3-phase sine wave inside motor box corner
    c.save();
    c.strokeStyle = '#ea580c'; c.lineWidth = 1.5;
    c.beginPath();
    for (let k = 0; k <= 36; k++) {
      const sx = c3 + nw - 54 + k * 1.2;
      const sy = 52 + Math.sin(k * 0.45 + pulseT * (4 + thr * 14)) * 7;
      k ? c.lineTo(sx, sy) : c.moveTo(sx, sy);
    }
    c.stroke();
    c.restore();

    // Bottom Row: Weak Signal & Compute Chain (Blue Crisp Digital Pulses)
    c.fillStyle = '#0071e3'; c.font = `700 11.5px ${SYS_FONT}`;
    c.fillText('📡 弱电计算与控制信号链（5V / 3.3V 毫秒级数字指令）', 20, 160);

    drawPulsePipe(c1 + nw, 208, c2, 208, '#0071e3', 3.2, 1.2, 5);
    // PWM / DShot signal up from PX4 to ESC!
    const jitter = dampingOk ? 0 : Math.sin(pulseT * 45) * 6;
    drawPulsePipe(c2 + nw * 0.78, 172, c2 + nw * 0.78, 104, dampingOk ? '#0071e3' : '#dc2626', 3.2, 2.2, 4);
    c.fillStyle = dampingOk ? '#0071e3' : '#dc2626'; c.font = `600 10.5px ${MONO_FONT}`;
    c.fillText(dampingOk ? '↑ DShot 油门' : '↑ 振动噪声失控!', c2 + nw * 0.78 + 6, 128);

    // Sensor feedback into NUC & PX4
    drawPulsePipe(c3, 208, c2 + nw, 208, '#0284c7', 3.2, 1.5, 4);

    drawNode(c1, 174, nw, 70, '机载电脑 (NUC/Orin)', 'Ubuntu + ROS 20~30Hz', '跑点云避障/YOLO → 发航点', '#0071e3');
    drawNode(
      c2,
      174 + jitter * 0.4,
      nw,
      70,
      'PX4 飞控小脑 (FMU)',
      dampingOk ? '500Hz 硬实时串级 PID' : '⚠ IMU 混叠高频机身震动!',
      dampingOk ? '装在减震球上保姿态不翻' : '误判机身剧烈翻滚乱推油门!',
      dampingOk ? '#0071e3' : '#ef4444',
      dampingOk ? '#ffffff' : '#fef2f2'
    );
    drawNode(c3, 174, nw, 70, '雷达/相机 & 遥控接收机', 'LiDAR / Cam / 2.4G SBUS', '感知环境 + 飞手一键接管', '#0284c7');

    capTopo.textContent =
      '拖动油门滑块观察强电电流激增与电芯动态压降（低于 3.50V/片易永久损伤），再点击右侧按钮体验“飞控不装减震球”时高频机架振动灌入陀螺仪引发的信号污染！';
  }

  return startLoop(wrap, (dt) => {
    propAngle += dt * 15;
    pulseT += dt;
    if (!panelPhys.hidden) drawPhys(dt);
    else drawTopo();
  });
}

/* ============================================================================
 * 2. Chapter 3.1 — Gazebo + PX4 SITL + MAVROS + RViz 4-Process Closed Loop
 * ============================================================================ */
export function mountSitlLoop(host) {
  const wrap = el('div', 'ib-card');
  const canvasWrap = el('div', 'ib-canvas-wrap');
  canvasWrap.style.paddingTop = '12px';
  const canvas = document.createElement('canvas');
  canvas.className = 'ib-plot-canvas';
  canvasWrap.append(canvas);

  const controls = el('div', 'ib-controls');
  const row = el('div', 'ib-chip-row');
  const btnSimTime = el('button', 'active', '✓ use_sim_time=true（仿真时钟统一）');
  const btnRviz = el('button', 'active', 'RViz 透视窗已打开（试着关掉看飞机停不停？）');
  const btnSlow = el('button', '', '慢动作看清数据包翻译');
  row.append(btnSimTime, btnRviz, btnSlow);
  const caption = el('p', 'ib-caption');
  controls.append(row, caption);
  wrap.append(canvasWrap, controls);
  host.append(wrap);

  let simTimeOk = true;
  let rvizOpen = true;
  let slowMo = false;
  let t = 0;

  btnSimTime.onclick = () => {
    simTimeOk = !simTimeOk;
    btnSimTime.classList.toggle('active', simTimeOk);
    btnSimTime.textContent = simTimeOk ? '✓ use_sim_time=true（仿真时钟统一）' : '⚠ use_sim_time 漏设：系统墙钟与物理时钟错位拒收 TF！';
  };
  btnRviz.onclick = () => {
    rvizOpen = !rvizOpen;
    btnRviz.classList.toggle('active', rvizOpen);
    btnRviz.textContent = rvizOpen ? 'RViz 透视窗已打开（试着关掉看飞机停不停？）' : 'RViz 已关闭（物理仿真与飞行照常闭环运行！）';
  };
  btnSlow.onclick = () => {
    slowMo = !slowMo;
    btnSlow.classList.toggle('active', slowMo);
  };

  return startLoop(wrap, (dt) => {
    t += dt * (slowMo ? 0.28 : 1.0);
    const { ctx: c, w, h } = prepCanvas2D(canvas, canvasWrap, 265);

    const bw = Math.min(205, (w - 92) / 3);
    const xGaz = 20;
    const xPx4 = xGaz + bw + 26;
    const xMav = xPx4 + bw + 26;
    const xRos = w - bw - 20;

    // 4 stations with wide center corridor (144px) so pipe labels are 100% unobstructed!
    const gapX = 148;
    const boxW = (w - 40 - gapX) / 2;
    const boxH = 88;
    const L = 20, R = 20 + boxW + gapX;
    const T = 18, B = 152;

    const card = (x, y, title, badge, desc1, desc2, border, bg = '#fff', dim = false) => {
      c.save();
      if (dim) c.globalAlpha = 0.42;
      c.fillStyle = bg; c.strokeStyle = border; c.lineWidth = 1.6;
      roundRect(c, x, y, boxW, boxH, 12); c.fill(); c.stroke();
      c.fillStyle = border; c.font = `700 10px ${MONO_FONT}`;
      c.fillText(badge, x + boxW - c.measureText(badge).width - 10, y + 22);
      c.fillStyle = '#1d1d1f'; c.font = `600 12px ${SYS_FONT}`;
      c.fillText(title, x + 12, y + 22);
      c.fillStyle = '#475569'; c.font = `10.5px ${SYS_FONT}`;
      c.fillText(desc1, x + 12, y + 46);
      c.fillStyle = '#0071e3'; c.font = `10px ${MONO_FONT}`;
      c.fillText(desc2, x + 12, y + 68);
      c.restore();
    };

    const flow = (x1, y1, x2, y2, label, col, broken = false, labelDy = -8) => {
      c.strokeStyle = broken ? '#ef4444' : col;
      c.lineWidth = 2.4;
      if (broken) c.setLineDash([4, 4]);
      c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke();
      c.setLineDash([]);
      for (let i = 0; i < 3; i++) {
        const u = (((t * 0.9 + i / 3) % 1) + 1) % 1;
        const px = x1 + (x2 - x1) * u, py = y1 + (y2 - y1) * u;
        c.fillStyle = broken ? '#ef4444' : col;
        c.beginPath(); c.arc(px, py, 4.2, 0, Math.PI * 2); c.fill();
      }
      c.fillStyle = broken ? '#dc2626' : '#334155';
      c.font = `600 10px ${MONO_FONT}`;
      c.fillText(label, (x1 + x2) / 2 - c.measureText(label).width / 2, (y1 + y2) / 2 + labelDy);
    };

    // Draw cards first, then connecting pipelines & labels cleanly on top!
    card(
      L, T,
      '① Gazebo 物理与传感器',
      '物理真值',
      '解算重力碰撞，按 .sdf 发射虚拟激光与渲染图像',
      'iris_rplidar.sdf + obstacle.world',
      '#16a34a'
    );
    card(
      R, T,
      '② PX4 SITL 飞控固件',
      '250Hz 实时环',
      '运行真机同源飞控代码：EKF2、看门狗与四环 PID',
      'NED 北东下坐标系 (向上 z 为负)',
      '#ea580c'
    );
    card(
      R, B,
      '③ MAVROS 协议翻译官',
      '协议转换桥',
      '双向翻译二进制 MAVLink 帧并翻转 NED ⇄ ENU 轴',
      'px4_config.yaml · 转 14550 给 QGC',
      '#7c3aed'
    );
    card(
      L, B,
      rvizOpen ? '④ 算法节点 + RViz 透视镜' : '④ 算法节点（RViz 已关，飞行不停！）',
      rvizOpen ? '20Hz 决策' : '纯后台闭环',
      '算法读 /scan 发 setpoint；RViz 仅负责画图展示',
      simTimeOk ? 'Fixed Frame: odom / map ✓' : 'TF Extrapolation Error!',
      simTimeOk ? '#0071e3' : '#ef4444',
      simTimeOk ? '#ffffff' : '#fef2f2'
    );

    flow(L + boxW, T + 30, R, T + 30, 'IMU / 气压真值 →', '#0284c7', false, -8);
    flow(R, T + 62, L + boxW, T + 62, '← 四电机转速', '#ea580c', false, 15);
    flow(R + boxW * 0.5, T + boxH, R + boxW * 0.5, B, 'UDP 14540 MAVLink ⇄', '#7c3aed', false, 4);
    flow(R, B + 44, L + boxW, B + 44, simTimeOk ? '← ROS话题 ENU ⇄' : '⚠ 时间戳错位拒收!', '#0071e3', !simTimeOk, -9);
    flow(L + boxW * 0.42, T + boxH, L + boxW * 0.42, B, '/laser/scan & 图像 ↓', '#16a34a', false, 4);

    caption.textContent = !rvizOpen
      ? '看！关掉 RViz 后，Gazebo ⇄ PX4 ⇄ MAVROS ⇄ 你的控制节点依然全速闭环运转——RViz 只是“透视显示器”，不做任何物理计算。'
      : !simTimeOk
        ? '当漏设 use_sim_time 时，Gazebo 发出的点云盖着“仿真启动后 12 秒”的戳，而节点用“2026 年系统墙钟”去查 TF，两边差了几十年导致全部被拒收！'
        : '四件套各司其职：Gazebo 造物理世界与传感器、PX4 稳姿态、MAVROS 翻协议与坐标轴、你的节点算航点、RViz 把看不见的话题画成三维图像。';
  });
}
