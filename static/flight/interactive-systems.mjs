/**
 * High-end interactive 3D & dynamic visual explainers for Chapters 2, 3, and 4,
 * aligned with AirHUST's UAV onboarding curriculum (ROS/MAVROS 20Hz closed loop,
 * 3D LiDAR z_band slicing + dual-ring APF, 3D C-Space inflation + laser LOS pruning,
 * switch(mission_num) FSM safety scenarios, and Chapter 4 3D mission blueprint).
 */
import * as THREE from '../three.module.min.js';
import { buildQuadrotor, createContactShadow, createStudioEnvironment } from './quadrotor-model.mjs';

function el(tag, cls = '', text = '') {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
}

function makeSlider(label, min, max, step, initial, fmt = (v) => String(v)) {
  const row = el('label', 'ib-slider');
  const head = el('div', 'ib-slider-head');
  const name = el('span', '', label);
  const val = el('b', '', fmt(initial));
  head.append(name, val);
  const input = document.createElement('input');
  input.type = 'range';
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  input.value = String(initial);
  row.append(head, input);
  return { row, input, val, fmt };
}

function createMiniStudio(container, opts = {}) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf5f5f7);

  const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 80);
  camera.up.set(0, 0, 1);

  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.append(renderer.domElement);

  const envTex = createStudioEnvironment(renderer);
  scene.environment = envTex;
  scene.add(new THREE.HemisphereLight(0xffffff, 0xd4dbe5, 1.35));
  const key = new THREE.DirectionalLight(0xffffff, 1.65);
  key.position.set(4, -5, 9);
  scene.add(key);

  const orbit = {
    yaw: opts.yaw ?? -0.85,
    pitch: opts.pitch ?? 0.52,
    distance: opts.distance ?? 8.5,
    target: new THREE.Vector3(opts.tx ?? 0, opts.ty ?? 0, opts.tz ?? 0.5),
    dragging: false,
    px: 0,
    py: 0,
  };

  function syncCam() {
    const cp = Math.cos(orbit.pitch);
    camera.position.set(
      orbit.target.x + orbit.distance * cp * Math.cos(orbit.yaw),
      orbit.target.y + orbit.distance * cp * Math.sin(orbit.yaw),
      orbit.target.z + orbit.distance * Math.sin(orbit.pitch)
    );
    camera.lookAt(orbit.target);
  }
  syncCam();

  const dom = renderer.domElement;
  dom.addEventListener('pointerdown', (e) => {
    orbit.dragging = true;
    orbit.px = e.clientX;
    orbit.py = e.clientY;
    dom.setPointerCapture(e.pointerId);
  });
  dom.addEventListener('pointermove', (e) => {
    if (!orbit.dragging) return;
    orbit.yaw -= (e.clientX - orbit.px) * 0.0075;
    orbit.pitch = Math.max(0.14, Math.min(1.48, orbit.pitch + (e.clientY - orbit.py) * 0.007));
    orbit.px = e.clientX;
    orbit.py = e.clientY;
    syncCam();
  });
  const endDrag = () => { orbit.dragging = false; };
  dom.addEventListener('pointerup', endDrag);
  dom.addEventListener('pointercancel', endDrag);
  dom.addEventListener('wheel', (e) => {
    e.preventDefault();
    orbit.distance = Math.max(3.2, Math.min(22, orbit.distance + e.deltaY * 0.006));
    syncCam();
  }, { passive: false });

  function resize() {
    const w = Math.max(200, container.clientWidth);
    const h = Math.max(200, container.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  return {
    scene,
    camera,
    renderer,
    orbit,
    syncCam,
    dispose() {
      ro.disconnect();
      envTex.dispose();
      renderer.dispose();
      renderer.forceContextLoss?.();
    },
  };
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

// Shared JS A* + LOS pruning for live interactive 3D previews in Ch 3 & Ch 4
function runGridAStar(start, goal, bounds, obstacles, margin, resolution) {
  const cols = Math.max(4, Math.round((bounds.xMax - bounds.xMin) / resolution)) + 1;
  const rows = Math.max(4, Math.round((bounds.yMax - bounds.yMin) / resolution)) + 1;
  const blocked = (x, y) =>
    obstacles.some((o) => Math.abs(x - o.x) <= o.sx * 0.5 + margin && Math.abs(y - o.y) <= o.sy * 0.5 + margin);
  const lineClear = (a, b) => {
    const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(2, Math.ceil(dist / 0.12));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const px = a[0] + (b[0] - a[0]) * t;
      const py = a[1] + (b[1] - a[1]) * t;
      if (i > 0 && i < n && blocked(px, py)) return false;
    }
    return true;
  };
  const toG = (pt) => [
    Math.max(0, Math.min(cols - 1, Math.round((pt[0] - bounds.xMin) / resolution))),
    Math.max(0, Math.min(rows - 1, Math.round((pt[1] - bounds.yMin) / resolution))),
  ];
  const toW = (c) => [
    Number((bounds.xMin + c[0] * resolution).toFixed(2)),
    Number((bounds.yMin + c[1] * resolution).toFixed(2)),
  ];
  const sc = toG(start), gc = toG(goal);
  const key = (c) => c[0] + ',' + c[1];
  const sk = key(sc), gk = key(gc);
  const open = [[0, sc]];
  const came = new Map([[sk, null]]);
  const cost = new Map([[sk, 0]]);
  const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]];

  while (open.length) {
    open.sort((a, b) => a[0] - b[0]);
    const [, cur] = open.shift();
    const ck = key(cur);
    if (ck === gk) break;
    for (const [dx, dy] of dirs) {
      const nx = cur[0] + dx, ny = cur[1] + dy;
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
      const nk = nx + ',' + ny;
      const [wx, wy] = toW([nx, ny]);
      if (nk !== gk && nk !== sk && blocked(wx, wy)) continue;
      const nc = cost.get(ck) + Math.hypot(dx, dy) * resolution;
      if (!cost.has(nk) || nc < cost.get(nk)) {
        cost.set(nk, nc);
        came.set(nk, cur);
        const h = Math.hypot(gc[0] - nx, gc[1] - ny) * resolution;
        open.push([nc + h, [nx, ny]]);
      }
    }
  }
  if (!came.has(gk)) return { ok: false, raw: [], pruned: [], steps: [], blockedFn: blocked, lineClearFn: lineClear };

  const raw = [];
  let node = gc;
  while (node) {
    raw.push(toW(node));
    node = came.get(key(node));
  }
  raw.reverse();
  raw[0] = [...start];
  raw[raw.length - 1] = [...goal];

  const pruned = [raw[0]];
  const steps = [];
  let idx = 0;
  while (idx < raw.length - 1) {
    let furthest = idx + 1;
    for (let j = raw.length - 1; j > idx; j--) {
      const clear = lineClear(raw[idx], raw[j]);
      steps.push({ from: raw[idx], to: raw[j], clear, chosen: clear });
      if (clear) {
        furthest = j;
        break;
      }
    }
    pruned.push(raw[furthest]);
    idx = furthest;
  }
  return { ok: true, raw, pruned, steps, blockedFn: blocked, lineClearFn: lineClear };
}

/* ============================================================================
 * 1. Chapter 2.1 — AirHUST ROS / MAVROS 20Hz Closed Loop & Callback Visualizer
 * ============================================================================ */
export function mountAirhustRosLoop(host) {
  const wrap = el('div', 'ib-card');
  const split = el('div', 'ib-split');

  // Left: DPR-2 animated ROS/MAVROS node & message bus schematic
  const leftBox = el('div', 'ib-split-pane');
  const busCanvas = document.createElement('canvas');
  busCanvas.className = 'ib-bus-canvas';
  leftBox.append(busCanvas);

  // Right: Live Three.js 3D quadrotor + target arrival sphere + stale local_pos ghost
  const rightBox = el('div', 'ib-split-pane ib-stage ib-stage-compact');
  const modePill = el('div', 'ib-legend');
  modePill.innerHTML = '<span><i style="background:#0071e3"></i>真实飞机</span><span><i style="background:#94a3b8"></i>local_pos 回调观测</span><span><i style="background:#d97706"></i>err_max 到位球</span>';
  rightBox.append(modePill);

  split.append(leftBox, rightBox);
  wrap.append(split);

  const controls = el('div', 'ib-controls');
  const wpRow = el('div', 'ib-chip-row');
  const faultRow = el('div', 'ib-chip-row');
  faultRow.style.marginTop = '8px';
  const caption = el('p', 'ib-caption');
  controls.append(wpRow, faultRow, caption);
  wrap.append(controls);
  host.append(wrap);

  const studio = createMiniStudio(rightBox, { yaw: -0.95, pitch: 0.5, distance: 5.8, tx: 0.9, ty: 0.5, tz: 0.9 });
  const grid = new THREE.GridHelper(8, 8, 0xcbd2dc, 0xe4e8ef);
  grid.rotation.x = Math.PI / 2;
  studio.scene.add(grid);

  const quad = buildQuadrotor({ scale: 0.68 });
  studio.scene.add(quad.root);
  const shadow = createContactShadow(0.55);
  studio.scene.add(shadow);

  // Stale ghost drone (visible when spinOnce is frozen!)
  const ghostQuad = buildQuadrotor({ scale: 0.68 });
  ghostQuad.root.traverse((o) => {
    if (o.isMesh) {
      o.material = o.material.clone();
      o.material.transparent = true;
      o.material.opacity = 0.25;
    }
  });
  ghostQuad.root.visible = false;
  studio.scene.add(ghostQuad.root);

  // Target sphere + translucent err_max sphere
  const targetDot = new THREE.Mesh(new THREE.SphereGeometry(0.08, 16, 12), new THREE.MeshBasicMaterial({ color: 0xd97706 }));
  const errSphere = new THREE.Mesh(
    new THREE.SphereGeometry(0.28, 24, 18),
    new THREE.MeshBasicMaterial({ color: 0x0071e3, transparent: true, opacity: 0.14, wireframe: false })
  );
  const errWire = new THREE.Mesh(
    new THREE.SphereGeometry(0.28, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0x0071e3, transparent: true, opacity: 0.32, wireframe: true })
  );
  studio.scene.add(targetDot, errSphere, errWire);

  const WAYPOINTS = [
    { label: '目标 A (1.8, 0.0)', x: 1.8, y: 0.0, z: 1.2 },
    { label: '目标 B (1.8, 1.4)', x: 1.8, y: 1.4, z: 1.2 },
    { label: '目标 C (0.0, 1.4)', x: 0.0, y: 1.4, z: 1.2 },
    { label: '回原点 (0.0, 0.0)', x: 0.0, y: 0.0, z: 1.2 },
  ];
  let activeWp = WAYPOINTS[0];
  let controlType = 'pos'; // 'pos' | 'vel'
  let spinFrozen = false;
  let pubStopped = false;

  // Simulation state
  const realPos = new THREE.Vector3(0, 0, 1.2);
  const realVel = new THREE.Vector3(0, 0, 0);
  const cbPos = new THREE.Vector3(0, 0, 1.2); // local_pos updated only when spinOnce runs!
  let dwellTime = 0;
  let arrived = false;
  let heartbeatMs = 500;
  let px4Mode = 'OFFBOARD';
  let pulsePhase = 0;

  const wpBtns = [];
  WAYPOINTS.forEach((wp, i) => {
    const b = el('button', i === 0 ? 'active' : '', wp.label);
    b.onclick = () => {
      activeWp = wp;
      dwellTime = 0;
      arrived = false;
      wpBtns.forEach((btn, j) => btn.classList.toggle('active', i === j));
    };
    wpBtns.push(b);
    wpRow.append(b);
  });

  const btnMask = el('button', '', 'type_mask：位置控制');
  const btnFreeze = el('button', '', '模拟漏写 ros::spinOnce()');
  const btnDrop = el('button', '', '模拟断开发布 (>500ms)');

  btnMask.onclick = () => {
    controlType = controlType === 'pos' ? 'vel' : 'pos';
    btnMask.classList.toggle('active', controlType === 'vel');
    btnMask.textContent = controlType === 'pos' ? 'type_mask：位置控制' : 'type_mask：XY速度+Z定高';
  };
  btnFreeze.onclick = () => {
    spinFrozen = !spinFrozen;
    btnFreeze.classList.toggle('active', spinFrozen);
    btnFreeze.textContent = spinFrozen ? '恢复 ros::spinOnce()' : '模拟漏写 ros::spinOnce()';
    ghostQuad.root.visible = spinFrozen;
  };
  btnDrop.onclick = () => {
    pubStopped = !pubStopped;
    btnDrop.classList.toggle('active', pubStopped);
    btnDrop.textContent = pubStopped ? '恢复 20Hz 目标流' : '模拟断开发布 (>500ms)';
    if (!pubStopped) {
      heartbeatMs = 500;
      px4Mode = 'OFFBOARD';
    }
  };
  faultRow.append(btnMask, btnFreeze, btnDrop);

  function updateCaption() {
    if (pubStopped) {
      caption.textContent =
        px4Mode === 'OFFBOARD'
          ? `已停止 publish(setpoint_raw)：500ms 心跳倒计时 ${Math.round(heartbeatMs)} ms…`
          : '超过 500 ms 未收到外部设定值！PX4 看门狗判定外部程序失联，已自动退出 OFFBOARD 切入 AUTO.LOITER 原地悬停保护。';
    } else if (spinFrozen) {
      caption.textContent =
        '已冻结 ros::spinOnce()：里程计消息积压在队列中，local_pos_cb 不再触发！主循环一直拿旧坐标算误差，导致飞机盲目过冲或无法判定到位。';
    } else if (arrived) {
      caption.textContent =
        `实测位置进入 err_max 球内并保持满 1.0 s（lib_time_record_func 确认通过），mission_num 允许推进到下一阶段！可点击上方其他航点观察闭环过程。`;
    } else {
      caption.textContent =
        controlType === 'pos'
          ? '20Hz 闭环运行中：PX4 发布 odom → spinOnce() 触发 local_pos_cb 更新当前位置 → 主循环对比目标误差并持续 publish(setpoint_raw)。'
          : 'Avoidance 常用混合掩码（type_mask = 1+2+32+...）：屏蔽 XY 位置位、启用 XY 速度控制 + Z 轴定高，适合人工势场实时输出避障速度。';
    }
  }

  function drawBus() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(260, leftBox.clientWidth || 380);
    const h = Math.max(300, leftBox.clientHeight || 380);
    if (busCanvas.width !== Math.round(w * dpr) || busCanvas.height !== Math.round(h * dpr)) {
      busCanvas.width = Math.round(w * dpr);
      busCanvas.height = Math.round(h * dpr);
    }
    const c = busCanvas.getContext('2d');
    c.save();
    c.scale(dpr, dpr);
    c.fillStyle = '#f5f5f7';
    c.fillRect(0, 0, w, h);

    const padX = 20;
    const boxW = w - padX * 2;
    const font = (sz, wt = 500) => `${wt} ${sz}px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif`;

    // 3 stacked cards representing: [Top] template 20Hz Node, [Mid] MAVROS Topics, [Bot] PX4 Flight Stack
    const topY = 18, topH = 104;
    const midY = 152, midH = 88;
    const botY = 270, botH = 92;

    // Connectors (Left = Feedback UP, Right = Setpoint DOWN)
    const lx = padX + boxW * 0.24;
    const rx = padX + boxW * 0.76;

    c.lineWidth = 2;
    c.strokeStyle = spinFrozen ? '#cbd5e1' : '#64748b';
    c.beginPath();
    c.moveTo(lx, botY);
    c.lineTo(lx, topY + topH);
    c.stroke();

    c.strokeStyle = pubStopped ? '#fca5a5' : '#0071e3';
    c.beginPath();
    c.moveTo(rx, topY + topH);
    c.lineTo(rx, botY);
    c.stroke();

    // Animated signal dots along connectors
    for (let i = 0; i < 3; i++) {
      const u = (pulsePhase + i / 3) % 1;
      // Left upward odom packet
      const pyUp = spinFrozen ? midY + 8 : botY - u * (botY - (topY + topH));
      c.fillStyle = spinFrozen ? '#ef4444' : '#475569';
      c.beginPath();
      c.arc(lx, pyUp, 4.2, 0, Math.PI * 2);
      c.fill();

      // Right downward setpoint packet
      if (!pubStopped) {
        const pyDn = topY + topH + u * (botY - (topY + topH));
        c.fillStyle = '#0071e3';
        c.beginPath();
        c.arc(rx, pyDn, 4.5, 0, Math.PI * 2);
        c.fill();
      }
    }

    // Card helper
    const drawCard = (y, ch, borderCol, title, l1, l2) => {
      c.fillStyle = '#ffffff';
      c.strokeStyle = borderCol;
      c.lineWidth = 1.2;
      roundRect(c, padX, y, boxW, ch, 12);
      c.fill();
      c.stroke();
      c.fillStyle = '#1d1d1f';
      c.font = font(12.5, 600);
      c.fillText(title, padX + 12, y + 22);
      c.fillStyle = '#515154';
      c.font = font(11.5, 400);
      c.fillText(l1, padX + 12, y + 44);
      if (l2) {
        c.fillStyle = '#0071e3';
        c.font = `11px ui-monospace, SFMono-Regular, Menlo, monospace`;
        c.fillText(l2, padX + 12, y + 66);
      }
    };

    const errDist = realPos.distanceTo(new THREE.Vector3(activeWp.x, activeWp.y, activeWp.z));
    drawCard(
      topY,
      topH,
      spinFrozen ? '#ef4444' : '#e2e5ec',
      'template 任务节点（20 Hz 主循环）',
      spinFrozen
        ? '⚠ spinOnce() 未执行：local_pos 停留在旧值！'
        : `local_pos=(${cbPos.x.toFixed(1)}, ${cbPos.y.toFixed(1)}) · 误差 ${errDist.toFixed(2)}m`,
      arrived
        ? `✓ 已驻留 1.0s -> mission_num++`
        : `驻留计时 ${(dwellTime).toFixed(1)} / 1.0s (err_max=0.28m)`
    );

    // Mid topic pills
    c.fillStyle = '#ffffff';
    c.strokeStyle = '#e2e5ec';
    roundRect(c, padX, midY, boxW * 0.47, midH, 10);
    c.fill();
    c.stroke();
    roundRect(c, padX + boxW * 0.53, midY, boxW * 0.47, midH, 10);
    c.fill();
    c.stroke();

    c.fillStyle = '#1d1d1f';
    c.font = font(11.5, 600);
    c.fillText('↑ local_position/odom', padX + 10, midY + 22);
    c.fillStyle = spinFrozen ? '#dc2626' : '#6e6e73';
    c.font = font(11, 400);
    c.fillText(spinFrozen ? '队列阻塞，回调未触发' : '触发 local_pos_cb 更新', padX + 10, midY + 44);
    c.fillStyle = '#86868b';
    c.fillText('nav_msgs::Odometry', padX + 10, midY + 66);

    const rx0 = padX + boxW * 0.53 + 10;
    c.fillStyle = '#1d1d1f';
    c.font = font(11.5, 600);
    c.fillText('↓ setpoint_raw/local', rx0, midY + 22);
    c.fillStyle = '#0071e3';
    c.font = font(11, 500);
    c.fillText(controlType === 'pos' ? 'XYZ 位置设定值' : 'XY 速度 + Z 定高', rx0, midY + 44);
    c.fillStyle = '#86868b';
    c.font = `10.5px ui-monospace, monospace`;
    c.fillText(controlType === 'pos' ? 'mask: 0b110111111000' : 'mask: 1+2+32+64+...', rx0, midY + 66);

    // Bottom PX4 card + 500ms Heartbeat bar
    drawCard(
      botY,
      botH,
      px4Mode === 'OFFBOARD' ? '#e2e5ec' : '#f59e0b',
      `PX4 飞控与串级环 · 当前模式：${px4Mode}`,
      `实测真值：(${realPos.x.toFixed(2)}, ${realPos.y.toFixed(2)}, ${realPos.z.toFixed(2)}) m`,
      ''
    );

    // Heartbeat bar inside bottom card
    const barX = padX + 12, barY = botY + 62, barW = boxW - 24, barH = 10;
    c.fillStyle = '#eef0f4';
    roundRect(c, barX, barY, barW, barH, 5);
    c.fill();
    const ratio = Math.max(0, Math.min(1, heartbeatMs / 500));
    c.fillStyle = ratio > 0.35 ? '#0071e3' : '#ef4444';
    if (ratio > 0) {
      roundRect(c, barX, barY, barW * ratio, barH, 5);
      c.fill();
    }
    c.fillStyle = '#6e6e73';
    c.font = font(10.5, 500);
    c.fillText(`Offboard 心跳看门狗：${Math.round(heartbeatMs)} / 500 ms`, barX, barY - 4);

    c.restore();
  }

  let raf = 0;
  let last = performance.now();
  function loop(now) {
    if (!wrap.isConnected) {
      studio.dispose();
      return;
    }
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
    last = now;
    pulsePhase = (((pulsePhase + dt * 1.35) % 1) + 1) % 1;

    if (!spinFrozen) cbPos.copy(realPos);
    ghostQuad.root.position.set(cbPos.y, cbPos.x, cbPos.z);

    if (pubStopped) {
      heartbeatMs = Math.max(0, heartbeatMs - dt * 1000);
      if (heartbeatMs <= 0) px4Mode = 'AUTO.LOITER';
    } else {
      heartbeatMs = 500;
      px4Mode = 'OFFBOARD';
    }

    const goalVec = new THREE.Vector3(activeWp.x, activeWp.y, activeWp.z);
    targetDot.position.set(activeWp.y, activeWp.x, activeWp.z);
    errSphere.position.copy(targetDot.position);
    errWire.position.copy(targetDot.position);

    if (px4Mode === 'OFFBOARD') {
      // Notice: controller computes error using cbPos (what local_pos_cb gave it!)
      const perceivedErr = goalVec.clone().sub(cbPos);
      const desAcc = perceivedErr.multiplyScalar(2.4).sub(realVel.clone().multiplyScalar(2.2));
      desAcc.clampLength(0, 3.8);
      realVel.addScaledVector(desAcc, dt);
      realVel.clampLength(0, 1.8);
      realPos.addScaledVector(realVel, dt);
      // Soft arena clamp so frozen-callback overshoot stays visible on stage
      realPos.x = Math.max(-0.8, Math.min(2.9, realPos.x));
      realPos.y = Math.max(-0.8, Math.min(2.4, realPos.y));
    } else {
      // AUTO.LOITER brakes smoothly to hover
      realVel.multiplyScalar(Math.max(0, 1 - dt * 3.5));
      realPos.addScaledVector(realVel, dt);
    }

    // Arrival check uses cbPos (just like template.h!)
    if (!spinFrozen && px4Mode === 'OFFBOARD' && cbPos.distanceTo(goalVec) < 0.28) {
      dwellTime = Math.min(1.0, dwellTime + dt);
      if (dwellTime >= 1.0) arrived = true;
    } else if (!arrived) {
      dwellTime = Math.max(0, dwellTime - dt * 0.5);
    }

    errSphere.material.color.setHex(arrived ? 0x16a34a : 0x0071e3);
    errWire.material.color.setHex(arrived ? 0x16a34a : 0x0071e3);

    // Update 3D drone pose (Three.js X=East=y, Y=North=x, Z=Up=z)
    quad.root.position.set(realPos.y, realPos.x, realPos.z);
    const pitchTilt = Math.max(-0.24, Math.min(0.24, -realVel.x * 0.16));
    const rollTilt = Math.max(-0.24, Math.min(0.24, realVel.y * 0.16));
    quad.root.rotation.set(pitchTilt, rollTilt, 0, 'ZYX');
    quad.setRotorSpeeds([0.95, 0.95, 0.95, 0.95], dt, false);
    shadow.position.set(realPos.y, realPos.x, 0.01);

    updateCaption();
    drawBus();
    studio.renderer.render(studio.scene, studio.camera);
    raf = requestAnimationFrame(loop);
  }
  raf = requestAnimationFrame(loop);

  return () => {
    cancelAnimationFrame(raf);
    studio.dispose();
  };
}

/* ============================================================================
 * 2. Chapter 3.1 — AirHUST 3D LiDAR z_band Slicing + Dual-Ring APF Visualizer
 * ============================================================================ */
export function mountAirhustLidarApf(host) {
  const wrap = el('div', 'ib-card');
  const tabs = el('div', 'ib-header-tabs');
  const tab3D = el('button', 'active', '三维点云切片与双圈人工势场');
  const tabCurve = el('button', '', '分段斥力函数 F_rep(ρ) 连续性曲线');
  tabs.append(tab3D, tabCurve);
  wrap.append(tabs);

  // ---- Panel A: 3D LiDAR PointCloud + R_out/R_in APF ----
  const panel3D = el('div', 'ib-panel');
  const stageBox = el('div', 'ib-stage');
  const legend = el('div', 'ib-legend');
  legend.innerHTML =
    '<span><i style="background:#0071e3"></i>z_band 有效点云 / 追踪速度</span>' +
    '<span><i style="background:#ef4444"></i>最近障碍射线 / 斥力速度</span>' +
    '<span><i style="background:#16a34a"></i>合成输出速度 vel_sp</span>';
  stageBox.append(legend);
  panel3D.append(stageBox);

  const chipRow = el('div', 'ib-chip-row');
  chipRow.style.padding = '12px 18px 0';
  const sliderGrid = el('div', 'ib-sliders');
  const sRout = makeSlider('外圈半径 R_outside', 1.1, 2.4, 0.1, 1.6, (v) => `${Number(v).toFixed(1)} m`);
  const sRin = makeSlider('内圈半径 R_inside', 0.5, 1.2, 0.05, 0.85, (v) => `${Number(v).toFixed(2)} m`);
  const sPr = makeSlider('内圈强斥力 p_r', 0.6, 2.6, 0.2, 1.5, (v) => Number(v).toFixed(1));
  const sZband = makeSlider('点云切片厚度 z_band', 0.15, 0.8, 0.05, 0.30, (v) => `±${Number(v).toFixed(2)} m`);
  sliderGrid.append(sRout.row, sRin.row, sPr.row, sZband.row);
  const cap3D = el('p', 'ib-caption');
  panel3D.append(chipRow, sliderGrid, cap3D);

  // ---- Panel B: Interactive Piecewise Curve ----
  const panelCurve = el('div', 'ib-panel');
  panelCurve.hidden = true;
  const curveWrap = el('div', 'ib-canvas-wrap');
  curveWrap.style.paddingTop = '12px';
  const curveCanvas = document.createElement('canvas');
  curveCanvas.className = 'ib-plot-canvas';
  curveWrap.append(curveCanvas);
  const curveSliders = el('div', 'ib-sliders');
  const sDist = makeSlider('测试最近障碍距离 ρ', 0.25, 2.4, 0.05, 1.1, (v) => `${Number(v).toFixed(2)} m`);
  const sPR2 = makeSlider('外圈增益 p_R', 0.2, 1.2, 0.1, 0.5, (v) => Number(v).toFixed(1));
  const sPr2 = makeSlider('内圈增益 p_r', 0.6, 2.8, 0.2, 1.6, (v) => Number(v).toFixed(1));
  curveSliders.append(sDist.row, sPR2.row, sPr2.row);
  const capCurve = el('p', 'ib-caption');
  panelCurve.append(curveWrap, curveSliders, capCurve);

  wrap.append(panel3D, panelCurve);
  host.append(wrap);

  // Three.js Scene
  const studio = createMiniStudio(stageBox, { yaw: -1.15, pitch: 0.62, distance: 7.4, tx: 0.2, ty: 2.5, tz: 1.0 });
  const grid = new THREE.GridHelper(12, 12, 0xcbd2dc, 0xe4e8ef);
  grid.rotation.x = Math.PI / 2;
  studio.scene.add(grid);

  const quad = buildQuadrotor({ scale: 0.65 });
  studio.scene.add(quad.root);
  const shadow = createContactShadow(0.5);
  studio.scene.add(shadow);

  // Concentric R_outside & R_inside rings attached horizontally around drone
  const ringOut = new THREE.Mesh(
    new THREE.RingGeometry(0.985, 1.0, 64),
    new THREE.MeshBasicMaterial({ color: 0xd97706, side: THREE.DoubleSide, transparent: true, opacity: 0.55 })
  );
  const ringIn = new THREE.Mesh(
    new THREE.RingGeometry(0.975, 1.0, 64),
    new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide, transparent: true, opacity: 0.65 })
  );
  // Translucent z_band laser slice disc
  const sliceDisc = new THREE.Mesh(
    new THREE.CylinderGeometry(2.2, 2.2, 1, 48, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x0071e3, side: THREE.DoubleSide, transparent: true, opacity: 0.08, depthWrite: false })
  );
  sliceDisc.rotation.x = Math.PI / 2;
  studio.scene.add(ringOut, ringIn, sliceDisc);

  // Vectors: vel_track (blue), vel_collision (red), vel_sp (green), nearest lidar ray (red line)
  const arrowTrack = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(), 1, 0x0071e3, 0.14, 0.07);
  const arrowRep = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(), 1, 0xef4444, 0.14, 0.07);
  const arrowTotal = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(), 1, 0x16a34a, 0.16, 0.08);
  const lidarLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
    new THREE.LineBasicMaterial({ color: 0xef4444 })
  );
  studio.scene.add(arrowTrack, arrowRep, arrowTotal, lidarLine);

  const goalMesh = new THREE.Mesh(
    new THREE.RingGeometry(0.22, 0.3, 32),
    new THREE.MeshBasicMaterial({ color: 0x0071e3, side: THREE.DoubleSide })
  );
  studio.scene.add(goalMesh);

  const obsGroup = new THREE.Group();
  const potGroup = new THREE.Group();
  studio.scene.add(obsGroup, potGroup);
  let showPotMesh = true;

  function buildPotentialSurface(sc) {
    potGroup.clear();
    if (!showPotMesh) return;
    const Rout = Number(sRout.input.value);
    const NX = 38, NY = 28;
    const geo = new THREE.PlaneGeometry(4.0, 6.4, NX, NY);
    const pos = geo.getAttribute('position');
    const cols = new Float32Array(pos.count * 3);
    const gx = sc.goal[0], gy = sc.goal[1];

    for (let i = 0; i < pos.count; i++) {
      // Local Plane X -> East y in [-2..2], Local Plane Y -> North x in [-0.4..6.0]
      const py = pos.getX(i);
      const px = pos.getY(i) + 2.8;
      pos.setY(i, px);

      // Attractive parabolic bowl + repulsive Gaussian/conical volcanic peaks!
      const att = 0.045 * Math.hypot(px - gx, py - gy);
      let rep = 0;
      for (const p of sc.pillars) {
        const d = Math.max(0.12, Math.hypot(px - p.x, py - p.y) - p.r * 0.45);
        if (d < Rout * 1.15) {
          const u = 1 - d / (Rout * 1.15);
          rep += 0.92 * u * u;
        }
      }
      const hVal = Math.min(1.15, att + rep);
      pos.setZ(i, 0.03 + hVal * 0.68);

      // Color gradient: deep blue funnel -> soft slate -> glowing orange/red repulsion volcano!
      const danger = Math.min(1, rep / 0.75);
      const r = 0.05 + danger * 0.89;
      const g = 0.44 * (1 - danger * 0.6) + 0.12;
      const b = 0.88 * (1 - danger) + 0.14 * danger;
      cols[i * 3] = r; cols[i * 3 + 1] = g; cols[i * 3 + 2] = b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    geo.computeVertexNormals();

    potGroup.add(
      new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({ vertexColors: true, wireframe: true, transparent: true, opacity: 0.42 })
      ),
      new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.14, depthWrite: false })
      )
    );
  }

  const SCENARIOS = [
    {
      id: 'single',
      label: '单柱侧向绕行',
      start: [0, 0.18],
      goal: [5.2, 0.0],
      pillars: [{ x: 2.5, y: 0.0, r: 0.38, h: 2.6 }],
    },
    {
      id: 'corridor',
      label: '双柱交错穿梭',
      start: [0, 0],
      goal: [5.4, 0.4],
      pillars: [
        { x: 2.0, y: -0.45, r: 0.35, h: 2.6 },
        { x: 3.6, y: 0.65, r: 0.35, h: 2.6 },
      ],
    },
    {
      id: 'trap',
      label: 'U 形凹槽死锁（APF 典型缺陷）',
      start: [0, 0],
      goal: [5.2, 0],
      pillars: [
        { x: 2.9, y: 0.0, r: 0.36, h: 2.6 },
        { x: 2.55, y: 0.58, r: 0.34, h: 2.6 },
        { x: 2.55, y: -0.58, r: 0.34, h: 2.6 },
        { x: 2.05, y: 0.88, r: 0.32, h: 2.6 },
        { x: 2.05, y: -0.88, r: 0.32, h: 2.6 },
      ],
    },
  ];

  let curScen = SCENARIOS[0];
  let lidarPts = []; // {x, y, z} in NED-like (x=North, y=East, z=Up)
  let ptsGeo = null;
  let trailLine = null;
  let trail = [];
  const dPos = { x: 0, y: 0.18, z: 1.25 };
  let playing = true;

  function rebuildScenario(sc) {
    curScen = sc;
    dPos.x = sc.start[0];
    dPos.y = sc.start[1];
    dPos.z = 1.25;
    trail = [];
    obsGroup.clear();
    lidarPts = [];

    const matPillar = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.6, transparent: true, opacity: 0.22 });
    for (const p of sc.pillars) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(p.r, p.r, p.h, 24), matPillar);
      m.rotation.x = Math.PI / 2;
      m.position.set(p.y, p.x, p.h / 2);
      obsGroup.add(m);
      // Sample synthetic 3D LiDAR rings along cylinder height + ground clutter
      for (let hz = 0.08; hz <= p.h; hz += 0.16) {
        for (let a = 0; a < Math.PI * 2; a += Math.PI / 9) {
          lidarPts.push({ x: p.x + Math.cos(a) * p.r, y: p.y + Math.sin(a) * p.r, z: hz });
        }
      }
    }
    // Add a few low ground points (<0.12m) so student sees z_band filtering out floor noise!
    for (let gx = 0.5; gx <= 4.8; gx += 0.6) {
      for (let gy = -1.4; gy <= 1.4; gy += 0.6) {
        lidarPts.push({ x: gx, y: gy, z: 0.03 });
      }
    }

    const posArr = new Float32Array(lidarPts.length * 3);
    const colArr = new Float32Array(lidarPts.length * 3);
    lidarPts.forEach((pt, i) => {
      posArr[i * 3] = pt.y;
      posArr[i * 3 + 1] = pt.x;
      posArr[i * 3 + 2] = pt.z;
    });
    ptsGeo = new THREE.BufferGeometry();
    ptsGeo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    ptsGeo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    const cloud = new THREE.Points(
      ptsGeo,
      new THREE.PointsMaterial({ size: 0.065, vertexColors: true })
    );
    obsGroup.add(cloud);
    goalMesh.position.set(sc.goal[1], sc.goal[0], dPos.z);
    buildPotentialSurface(sc);
  }

  const scenBtns = [];
  SCENARIOS.forEach((sc, i) => {
    const b = el('button', i === 0 ? 'active' : '', sc.label);
    b.onclick = () => {
      scenBtns.forEach((btn, j) => btn.classList.toggle('active', i === j));
      rebuildScenario(sc);
      playing = true;
      btnPlay.textContent = '暂停';
    };
    scenBtns.push(b);
    chipRow.append(b);
  });
  let tangentMode = false;
  const btnPotSurf = el('button', 'active', '三维势场火山/漏斗地形');
  const btnTangent = el('button', '', '切换：圆锥切线绕障法');
  const btnPlay = el('button', '', '暂停');
  const btnReplay = el('button', '', '重飞');
  btnPotSurf.onclick = () => {
    showPotMesh = !showPotMesh;
    btnPotSurf.classList.toggle('active', showPotMesh);
    buildPotentialSurface(curScen);
  };
  btnTangent.onclick = () => {
    tangentMode = !tangentMode;
    btnTangent.classList.toggle('active', tangentMode);
    btnTangent.textContent = tangentMode ? '当前：圆锥切线绕障 (实训2讲进阶)' : '切换：圆锥切线绕障法';
    rebuildScenario(curScen);
    playing = true;
    btnPlay.textContent = '暂停';
  };
  btnPlay.onclick = () => {
    playing = !playing;
    btnPlay.textContent = playing ? '暂停' : '继续';
  };
  btnReplay.onclick = () => {
    rebuildScenario(curScen);
    playing = true;
    btnPlay.textContent = '暂停';
  };
  chipRow.append(btnPotSurf, btnTangent, btnPlay, btnReplay);

  rebuildScenario(SCENARIOS[0]);

  function drawCurve() {
    const Rout = Number(sRout.input.value);
    const Rin = Math.min(Rout - 0.15, Number(sRin.input.value));
    const rho = Number(sDist.input.value);
    const pR = Number(sPR2.input.value);
    const pr = Number(sPr2.input.value);
    sDist.val.textContent = sDist.fmt(rho);
    sPR2.val.textContent = sPR2.fmt(pR);
    sPr2.val.textContent = sPr2.fmt(pr);

    const frep = (d) => {
      if (d > Rout) return 0;
      if (d > Rin) return pR * (Rout - d);
      return pR * (Rout - Rin) + pr * (Rin - d);
    };

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(280, curveWrap.clientWidth || 640);
    const h = 230;
    if (curveCanvas.width !== Math.round(w * dpr) || curveCanvas.height !== Math.round(h * dpr)) {
      curveCanvas.width = Math.round(w * dpr);
      curveCanvas.height = Math.round(h * dpr);
    }
    curveCanvas.style.width = `${w}px`;
    curveCanvas.style.height = `${h}px`;
    const c = curveCanvas.getContext('2d');
    c.save();
    c.scale(dpr, dpr);
    c.fillStyle = '#f5f5f7';
    c.fillRect(0, 0, w, h);

    const padL = 48, padR = 24, padT = 28, padB = 34;
    const pw = w - padL - padR, ph = h - padT - padB;
    const maxD = 2.5;
    const maxF = Math.max(1.8, frep(0.2));
    const xMap = (d) => padL + (d / maxD) * pw;
    const yMap = (f) => padT + ph - (f / maxF) * ph;

    // Zone backgrounds
    c.fillStyle = 'rgba(239,68,68,0.07)';
    c.fillRect(xMap(0), padT, xMap(Rin) - xMap(0), ph);
    c.fillStyle = 'rgba(217,119,6,0.07)';
    c.fillRect(xMap(Rin), padT, xMap(Rout) - xMap(Rin), ph);

    // Threshold dashed lines
    c.setLineDash([4, 4]);
    c.strokeStyle = '#ef4444';
    c.beginPath(); c.moveTo(xMap(Rin), padT); c.lineTo(xMap(Rin), padT + ph); c.stroke();
    c.strokeStyle = '#d97706';
    c.beginPath(); c.moveTo(xMap(Rout), padT); c.lineTo(xMap(Rout), padT + ph); c.stroke();
    c.setLineDash([]);

    // Piecewise curve
    c.strokeStyle = '#0071e3';
    c.lineWidth = 2.5;
    c.beginPath();
    for (let i = 0; i <= 200; i++) {
      const d = 0.2 + (i / 200) * (maxD - 0.2);
      const x = xMap(d), y = yMap(frep(d));
      i ? c.lineTo(x, y) : c.moveTo(x, y);
    }
    c.stroke();

    // Current operating point
    const curF = frep(rho);
    c.fillStyle = rho <= Rin ? '#ef4444' : rho <= Rout ? '#d97706' : '#16a34a';
    c.beginPath();
    c.arc(xMap(rho), yMap(curF), 6, 0, Math.PI * 2);
    c.fill();

    c.font = '11.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    c.fillStyle = '#ef4444'; c.fillText(`内圈 R_in=${Rin.toFixed(2)}m`, xMap(0) + 6, padT + 16);
    c.fillStyle = '#d97706'; c.fillText(`外圈 R_out=${Rout.toFixed(1)}m`, xMap(Rin) + 6, padT + 16);
    c.fillStyle = '#6e6e73'; c.fillText('无作用区 (F=0)', xMap(Rout) + 8, padT + 16);
    c.fillStyle = '#515154';
    c.fillText('障碍距离 ρ (m) →', w - 120, h - 10);
    c.fillText(`F_rep = ${curF.toFixed(2)}`, padL, 18);
    c.restore();

    capCurve.textContent =
      rho > Rout
        ? `ρ = ${rho.toFixed(2)} m > R_out：障碍在警戒圈外，斥力为 0，无人机专心沿引力奔向目标。`
        : rho > Rin
          ? `R_in < ρ = ${rho.toFixed(2)} m ≤ R_out（外圈温和避让）：斥力按斜率 -p_R 平滑增长，在 R_out 交界处连续无跳变。`
          : `ρ = ${rho.toFixed(2)} m ≤ R_in（内圈紧急推离）：在 R_in 处无缝衔接外圈基值并叠加高斜率 -p_r，强力防止擦碰！`;
  }

  for (const s of [sRout, sRin, sPr, sZband]) {
    s.input.oninput = () => {
      if (Number(sRin.input.value) >= Number(sRout.input.value) - 0.15) {
        sRin.input.value = String((Number(sRout.input.value) - 0.15).toFixed(2));
      }
      s.val.textContent = s.fmt(s.input.value);
      sRin.val.textContent = sRin.fmt(sRin.input.value);
      if (s === sRout) buildPotentialSurface(curScen);
      if (!panelCurve.hidden) drawCurve();
    };
  }
  for (const s of [sDist, sPR2, sPr2]) s.input.oninput = drawCurve;

  tab3D.onclick = () => {
    tab3D.classList.add('active'); tabCurve.classList.remove('active');
    panel3D.hidden = false; panelCurve.hidden = true;
  };
  tabCurve.onclick = () => {
    tabCurve.classList.add('active'); tab3D.classList.remove('active');
    panelCurve.hidden = false; panel3D.hidden = true;
    drawCurve();
  };

  let raf = 0;
  let last = performance.now();
  function loop(now) {
    if (!wrap.isConnected) {
      studio.dispose();
      return;
    }
    const dt = Math.max(0, Math.min(0.04, (now - last) / 1000));
    last = now;

    if (!panel3D.hidden) {
      const Rout = Number(sRout.input.value);
      const Rin = Math.min(Rout - 0.15, Number(sRin.input.value));
      const pR = 0.55;
      const pr = Number(sPr.input.value);
      const zBand = Number(sZband.input.value);

      // 1. Update point cloud colors (blue inside z_band, faint grey outside) & find closest bin (distance_c)
      const colAttr = ptsGeo.getAttribute('color');
      let minDist = 100, closestPt = null;
      for (let i = 0; i < lidarPts.length; i++) {
        const pt = lidarPts[i];
        const inBand = Math.abs(pt.z - dPos.z) <= zBand;
        const hd = Math.hypot(pt.x - dPos.x, pt.y - dPos.y);
        if (inBand && hd >= 0.15 && hd <= 8.0) {
          colAttr.setXYZ(i, 0.0, 0.44, 0.89);
          if (hd < minDist) {
            minDist = hd;
            closestPt = pt;
          }
        } else {
          colAttr.setXYZ(i, 0.78, 0.81, 0.86);
        }
      }
      colAttr.needsUpdate = true;

      // 2. Compute AirHUST APF velocities: vel_track + vel_collision
      const gx = curScen.goal[0], gy = curScen.goal[1];
      let vtx = 0.65 * (gx - dPos.x);
      let vty = 0.65 * (gy - dPos.y);
      const vtMag = Math.hypot(vtx, vty);
      if (vtMag > 0.85) { vtx = (vtx / vtMag) * 0.85; vty = (vty / vtMag) * 0.85; }

      let vcx = 0, vcy = 0;
      if (closestPt && minDist < Rout && minDist > 0.02) {
        const fc = minDist > Rin ? pR * (Rout - minDist) : pR * (Rout - Rin) + pr * (Rin - minDist);
        const rx = (closestPt.x - dPos.x) / minDist;
        const ry = (closestPt.y - dPos.y) / minDist;
        if (tangentMode) {
          // Conical tangent avoidance (Flight Training Lecture 2): steer along tangent aligned with goal!
          const t1x = -ry, t1y = rx;
          const t2x = ry, t2y = -rx;
          const use1 = t1x * vtx + t1y * vty >= t2x * vtx + t2y * vty;
          const tx = use1 ? t1x : t2x;
          const ty = use1 ? t1y : t2y;
          const pushOut = minDist < Rin ? pr * (Rin - minDist) : 0.12 * (Rout - minDist);
          vcx = tx * Math.min(0.95, fc * 0.85) - rx * pushOut;
          vcy = ty * Math.min(0.95, fc * 0.85) - ry * pushOut;
        } else {
          // Pure radial repulsion away from obstacle
          vcx = -fc * rx;
          vcy = -fc * ry;
        }
      }
      let vsx = vtx + vcx, vsy = vty + vcy;
      const vsMag = Math.hypot(vsx, vsy);
      if (vsMag > 1.05) { vsx = (vsx / vsMag) * 1.05; vsy = (vsy / vsMag) * 1.05; }

      if (playing && Math.hypot(gx - dPos.x, gy - dPos.y) > 0.14) {
        dPos.x += vsx * dt;
        dPos.y += vsy * dt;
        trail.push(new THREE.Vector3(dPos.y, dPos.x, dPos.z));
        if (trail.length > 360) trail.shift();
        if (trailLine) {
          studio.scene.remove(trailLine);
          trailLine.geometry.dispose();
          trailLine.material.dispose();
        }
        if (trail.length > 1) {
          trailLine = new THREE.Line(
            new THREE.BufferGeometry().setFromPoints(trail),
            new THREE.LineBasicMaterial({ color: 0x0071e3 })
          );
          studio.scene.add(trailLine);
        }
      }

      // Sync 3D visuals (Three.js X=East=y, Y=North=x, Z=Up=z)
      quad.root.position.set(dPos.y, dPos.x, dPos.z);
      quad.root.rotation.set(Math.max(-0.2, Math.min(0.2, -vsx * 0.15)), Math.max(-0.2, Math.min(0.2, vsy * 0.15)), 0, 'ZYX');
      quad.setRotorSpeeds([0.95, 0.95, 0.95, 0.95], dt, false);
      shadow.position.set(dPos.y, dPos.x, 0.01);

      ringOut.position.set(dPos.y, dPos.x, dPos.z - 0.04);
      ringOut.scale.setScalar(Rout);
      ringIn.position.set(dPos.y, dPos.x, dPos.z - 0.03);
      ringIn.scale.setScalar(Rin);
      sliceDisc.position.set(dPos.y, dPos.x, dPos.z);
      sliceDisc.scale.set(1, zBand * 2, 1);

      const origin3 = new THREE.Vector3(dPos.y, dPos.x, dPos.z + 0.08);
      arrowTrack.position.copy(origin3);
      if (vtMag > 0.03) {
        arrowTrack.visible = true;
        arrowTrack.setDirection(new THREE.Vector3(vty, vtx, 0).normalize());
        arrowTrack.setLength(Math.max(0.25, vtMag * 0.95), 0.14, 0.07);
      } else arrowTrack.visible = false;

      const vcMag = Math.hypot(vcx, vcy);
      arrowRep.position.copy(origin3);
      if (vcMag > 0.03 && closestPt) {
        arrowRep.visible = true;
        arrowRep.setDirection(new THREE.Vector3(vcy, vcx, 0).normalize());
        arrowRep.setLength(Math.max(0.25, Math.min(1.4, vcMag * 0.85)), 0.14, 0.07);
        lidarLine.visible = true;
        lidarLine.geometry.setFromPoints([
          new THREE.Vector3(dPos.y, dPos.x, dPos.z),
          new THREE.Vector3(closestPt.y, closestPt.x, closestPt.z),
        ]);
      } else {
        arrowRep.visible = false;
        lidarLine.visible = false;
      }

      arrowTotal.position.copy(origin3);
      if (vsMag > 0.03) {
        arrowTotal.visible = true;
        arrowTotal.setDirection(new THREE.Vector3(vsy, vsx, 0).normalize());
        arrowTotal.setLength(Math.max(0.25, vsMag * 0.95), 0.16, 0.08);
      } else arrowTotal.visible = false;

      const stuck = curScen.id === 'trap' && vsMag < 0.08 && Math.hypot(gx - dPos.x, gy - dPos.y) > 0.6;
      cap3D.textContent = stuck
        ? `⚠ 局部极小值死锁：前方 U 形凹槽斥力（红）与目标引力（蓝）大小相等、方向相反，合成速度 vel_sp ≈ 0！试着点“切换：圆锥切线绕障法”或升级全局 A*。`
        : tangentMode
          ? `圆锥切线绕障运行中（distance_c = ${minDist < 50 ? minDist.toFixed(2) + ' m' : '无障碍'}）：将背离斥力旋转为与目标同侧的切向导引速度，避免迎头顶牛减速！`
          : `最近有效点距离 distance_c = ${minDist < 50 ? minDist.toFixed(2) + ' m' : '无障碍'} · 地面低矮噪点已被 z_band (±${zBand.toFixed(2)} m) 自动滤除。`;

      studio.renderer.render(studio.scene, studio.camera);
    }
    raf = requestAnimationFrame(loop);
  }
  raf = requestAnimationFrame(loop);

  return () => {
    cancelAnimationFrame(raf);
    studio.dispose();
  };
}

/* ============================================================================
 * 3. Chapter 3.2 — 3D C-Space Inflation + Laser Line-of-Sight Pruning & Race
 * ============================================================================ */
export function mountCSpacePruning(host) {
  const wrap = el('div', 'ib-card');
  const tabs = el('div', 'ib-header-tabs');
  const tabCS = el('button', 'active', '三维 C-Space 安全膨胀走廊');
  const tabLOS = el('button', '', '激光视线剪枝（LOS）与双机竞速');
  tabs.append(tabCS, tabLOS);
  wrap.append(tabs);

  const OBSTACLES = [
    { x: 2.0, y: 0.2, sx: 0.9, sy: 2.2, h: 2.6 },
    { x: 4.0, y: 1.8, sx: 0.9, sy: 2.0, h: 2.6 },
  ];
  const BOUNDS = { xMin: -1.2, xMax: 6.8, yMin: -2.8, yMax: 3.6 };
  const START = [0, 0], GOAL = [5.6, 1.2];

  // ---- Panel A: 3D C-Space Inflation ----
  const panelCS = el('div', 'ib-panel');
  const stageBox = el('div', 'ib-stage ib-stage-compact');
  const legendCS = el('div', 'ib-legend');
  legendCS.innerHTML =
    '<span><i style="background:#64748b"></i>真实实体墙</span>' +
    '<span><i style="background:#3b82f6"></i>C-Space 膨胀禁行壳</span>' +
    '<span><i style="background:#0071e3"></i>A* 全局无碰路径</span>';
  stageBox.append(legendCS);
  const csSliders = el('div', 'ib-sliders');
  const sMargin = makeSlider('安全膨胀边距 safety_margin', 0.15, 1.15, 0.05, 0.65, (v) => `${Number(v).toFixed(2)} m`);
  csSliders.append(sMargin.row);
  const capCS = el('p', 'ib-caption');
  panelCS.append(stageBox, csSliders, capCS);

  // ---- Panel B: Laser LOS Pruning & Dual-Drone Race ----
  const panelLOS = el('div', 'ib-panel');
  panelLOS.hidden = true;
  const losActions = el('div', 'ib-chip-row');
  losActions.style.padding = '12px 18px 10px';
  const btnStepLaser = el('button', 'active', '单步激光扫描');
  const btnAutoLaser = el('button', '', '自动演示剪枝');
  const btnRace = el('button', '', '双机竞速：原始22点 vs 剪枝4段');
  const btnResetLos = el('button', '', '重置');
  losActions.append(btnStepLaser, btnAutoLaser, btnRace, btnResetLos);

  const losCanvasWrap = el('div', 'ib-canvas-wrap');
  const losCanvas = document.createElement('canvas');
  losCanvas.className = 'ib-plot-canvas';
  losCanvasWrap.append(losCanvas);
  const capLOS = el('p', 'ib-caption');
  panelLOS.append(losActions, losCanvasWrap, capLOS);

  wrap.append(panelCS, panelLOS);
  host.append(wrap);

  // Build 3D C-Space Stage
  const studio = createMiniStudio(stageBox, { yaw: -1.1, pitch: 0.72, distance: 9.2, tx: 0.3, ty: 2.7, tz: 0.9 });
  const grid = new THREE.GridHelper(14, 14, 0xcbd2dc, 0xe4e8ef);
  grid.rotation.x = Math.PI / 2;
  studio.scene.add(grid);

  const quad = buildQuadrotor({ scale: 0.65 });
  studio.scene.add(quad.root);
  // Physical safety envelope ring around drone (0.42m = rotor + tracking)
  const droneEnvelope = new THREE.Mesh(
    new THREE.RingGeometry(0.40, 0.44, 48),
    new THREE.MeshBasicMaterial({ color: 0xd97706, side: THREE.DoubleSide })
  );
  quad.root.add(droneEnvelope);

  const shellGroup = new THREE.Group();
  const pathGroup = new THREE.Group();
  studio.scene.add(shellGroup, pathGroup);

  const matWall = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.55, transparent: true, opacity: 0.55 });
  for (const o of OBSTACLES) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(o.sy, o.sx, o.h), matWall);
    m.position.set(o.y, o.x, o.h / 2);
    studio.scene.add(m);
  }

  let curPlan = runGridAStar(START, GOAL, BOUNDS, OBSTACLES, 0.65, 0.4);
  let pathProgress = 0;

  function updateCSpace() {
    const margin = Number(sMargin.input.value);
    sMargin.val.textContent = sMargin.fmt(margin);
    shellGroup.clear();
    pathGroup.clear();

    const matShell = new THREE.MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.14, depthWrite: false });
    const matEdge = new THREE.LineBasicMaterial({ color: 0x2563eb, transparent: true, opacity: 0.42 });
    for (const o of OBSTACLES) {
      const geo = new THREE.BoxGeometry(o.sy + margin * 2, o.sx + margin * 2, o.h);
      const mesh = new THREE.Mesh(geo, matShell);
      mesh.position.set(o.y, o.x, o.h / 2);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), matEdge);
      edges.position.copy(mesh.position);
      shellGroup.add(mesh, edges);
    }

    curPlan = runGridAStar(START, GOAL, BOUNDS, OBSTACLES, margin, 0.4);
    if (!curPlan.ok) {
      capCS.textContent = `⚠ safety_margin = ${margin.toFixed(2)} m 过大：两道障碍物的蓝色膨胀壳重叠并彻底封死了走廊，A* 返回“无解”！`;
      return;
    }

    const pts3 = curPlan.pruned.map(([x, y]) => new THREE.Vector3(y, x, 1.4));
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts3),
      new THREE.LineBasicMaterial({ color: margin < 0.42 ? 0xd97706 : 0x0071e3 })
    );
    pathGroup.add(line);
    for (const v of pts3) {
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 10), new THREE.MeshBasicMaterial({ color: 0x0071e3 }));
      dot.position.copy(v);
      pathGroup.add(dot);
    }

    capCS.textContent =
      margin < 0.42
        ? `⚠ safety_margin = ${margin.toFixed(2)} m 偏小（小于桨尖半径+控制误差橙圈 0.42 m）：拐角处机身外缘极易擦撞真实墙体！`
        : `✓ safety_margin = ${margin.toFixed(2)} m 合理：质点路径完全避开蓝色膨胀壳，等效保证真实机身与墙面留足安全净空（共 ${curPlan.pruned.length - 1} 段折线）。`;
  }
  sMargin.input.oninput = updateCSpace;
  updateCSpace();

  // ---- Panel B State: Laser LOS Pruning & Race ----
  const basePlan = runGridAStar(START, GOAL, BOUNDS, OBSTACLES, 0.65, 0.4);
  let stepIdx = 0;
  let autoTimer = 0;
  let racing = false;
  let raceT = 0;

  function drawLOS() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(280, losCanvasWrap.clientWidth || 640);
    const h = 290;
    if (losCanvas.width !== Math.round(w * dpr) || losCanvas.height !== Math.round(h * dpr)) {
      losCanvas.width = Math.round(w * dpr);
      losCanvas.height = Math.round(h * dpr);
    }
    losCanvas.style.width = `${w}px`;
    losCanvas.style.height = `${h}px`;
    const c = losCanvas.getContext('2d');
    c.save();
    c.scale(dpr, dpr);
    c.fillStyle = '#f5f5f7';
    c.fillRect(0, 0, w, h);

    // Top-down coordinate map: Horizontal = North x [-0.8..6.4], Vertical = East y [-2.6..3.2]
    const pad = 26;
    const xMap = (nx) => pad + ((nx - -0.8) / 7.2) * (w - pad * 2);
    const yMap = (ey) => h - pad - ((ey - -2.6) / 5.8) * (h - pad * 2);

    // Inflated & physical obstacles
    for (const o of OBSTACLES) {
      const ix0 = xMap(o.x - o.sx / 2 - 0.65), ix1 = xMap(o.x + o.sx / 2 + 0.65);
      const iy0 = yMap(o.y + o.sy / 2 + 0.65), iy1 = yMap(o.y - o.sy / 2 - 0.65);
      c.fillStyle = 'rgba(59,130,246,0.10)';
      c.strokeStyle = 'rgba(37,99,235,0.32)';
      c.setLineDash([4, 4]);
      roundRect(c, ix0, iy0, ix1 - ix0, iy1 - iy0, 6);
      c.fill(); c.stroke();
      c.setLineDash([]);

      const wx0 = xMap(o.x - o.sx / 2), wx1 = xMap(o.x + o.sx / 2);
      const wy0 = yMap(o.y + o.sy / 2), wy1 = yMap(o.y - o.sy / 2);
      c.fillStyle = '#64748b';
      roundRect(c, wx0, wy0, wx1 - wx0, wy1 - wy0, 3);
      c.fill();
    }

    // Raw jagged A* path
    c.strokeStyle = '#94a3b8';
    c.lineWidth = 1.6;
    c.beginPath();
    basePlan.raw.forEach(([x, y], i) => (i ? c.lineTo(xMap(x), yMap(y)) : c.moveTo(xMap(x), yMap(y))));
    c.stroke();
    for (const [x, y] of basePlan.raw) {
      c.fillStyle = '#94a3b8';
      c.beginPath(); c.arc(xMap(x), yMap(y), 2.8, 0, Math.PI * 2); c.fill();
    }

    if (!racing) {
      // Show laser rays tested up to stepIdx
      const shown = basePlan.steps.slice(0, stepIdx);
      const locked = [basePlan.raw[0]];
      for (let i = 0; i < shown.length; i++) {
        const st = shown[i];
        const isLatest = i === shown.length - 1;
        if (st.chosen) locked.push(st.to);
        if (isLatest || st.chosen) {
          c.strokeStyle = st.clear ? '#16a34a' : 'rgba(239,68,68,0.65)';
          c.lineWidth = st.chosen ? 2.6 : 1.5;
          if (!st.clear) c.setLineDash([5, 4]);
          c.beginPath();
          c.moveTo(xMap(st.from[0]), yMap(st.from[1]));
          c.lineTo(xMap(st.to[0]), yMap(st.to[1]));
          c.stroke();
          c.setLineDash([]);
        }
      }
      for (const [x, y] of locked) {
        c.fillStyle = '#0071e3';
        c.beginPath(); c.arc(xMap(x), yMap(y), 5.2, 0, Math.PI * 2); c.fill();
      }
      const curSt = shown.at(-1);
      capLOS.textContent = !curSt
        ? `灰色折线为栅格 A* 搜出的 ${basePlan.raw.length} 个锯齿点。点击“单步激光扫描”观察如何从终点倒序试探视线，剔除中间冗余点。`
        : curSt.clear
          ? `✓ 视线畅通：锚点 (${curSt.from[0]}, ${curSt.from[1]}) 直连 (${curSt.to[0]}, ${curSt.to[1]}) 不碰任何膨胀区，直接锁定为关键转折点！`
          : `✕ 视线受阻：连线穿过蓝色安全膨胀区（红色虚线），向回退一格继续检测…`;
    } else {
      // Draw pruned crisp blue path + race two drones!
      c.strokeStyle = '#0071e3';
      c.lineWidth = 2.6;
      c.beginPath();
      basePlan.pruned.forEach(([x, y], i) => (i ? c.lineTo(xMap(x), yMap(y)) : c.moveTo(xMap(x), yMap(y))));
      c.stroke();

      // Pruned drone finishes in 5.0s; Raw jagged drone takes 9.5s due to stop-and-go at 22 points!
      const samplePoly = (pts, u) => {
        const segs = [];
        let tot = 0;
        for (let i = 1; i < pts.length; i++) {
          const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
          segs.push(d); tot += d;
        }
        let rem = Math.min(1, u) * tot;
        for (let i = 0; i < segs.length; i++) {
          if (rem <= segs[i] || i === segs.length - 1) {
            const t = segs[i] > 0 ? rem / segs[i] : 0;
            return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t];
          }
          rem -= segs[i];
        }
        return pts.at(-1);
      };

      const pPruned = samplePoly(basePlan.pruned, raceT / 4.8);
      // Add stop-and-go stutter on raw path
      const rawU = Math.min(1, raceT / 9.2);
      const pRaw = samplePoly(basePlan.raw, rawU);

      // Draw Raw Drone (Amber) & Pruned Drone (Blue)
      c.fillStyle = '#d97706';
      c.beginPath(); c.arc(xMap(pRaw[0]), yMap(pRaw[1]), 6.5, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#0071e3';
      c.beginPath(); c.arc(xMap(pPruned[0]), yMap(pPruned[1]), 7, 0, Math.PI * 2); c.fill();

      c.font = '600 11.5px -apple-system, sans-serif';
      c.fillStyle = '#0071e3'; c.fillText(`剪枝后（${basePlan.pruned.length - 1} 段流畅直飞）`, xMap(pPruned[0]) - 36, yMap(pPruned[1]) - 11);
      c.fillStyle = '#d97706'; c.fillText(`未剪枝（${basePlan.raw.length} 点频繁启停）`, xMap(pRaw[0]) - 42, yMap(pRaw[1]) + 20);

      capLOS.textContent =
        `双机同场对比：视线剪枝将 ${basePlan.raw.length} 个栅格点压缩为 ${basePlan.pruned.length - 1} 段直飞航迹，消除了 45° 锯齿折返与逐点驻留加减速，航时缩短近一半！`;
    }
    c.restore();
  }

  btnRace.textContent = `双机竞速：原始${basePlan.raw.length}点 vs 剪枝${basePlan.pruned.length - 1}段`;
  const setLosActive = (activeBtn) => {
    for (const b of [btnStepLaser, btnAutoLaser, btnRace]) b.classList.toggle('active', b === activeBtn);
  };

  btnStepLaser.onclick = () => {
    setLosActive(btnStepLaser);
    racing = false; clearInterval(autoTimer);
    stepIdx = Math.min(basePlan.steps.length, stepIdx + 1);
    drawLOS();
  };
  btnAutoLaser.onclick = () => {
    setLosActive(btnAutoLaser);
    racing = false; clearInterval(autoTimer);
    if (stepIdx >= basePlan.steps.length) stepIdx = 0;
    autoTimer = setInterval(() => {
      stepIdx++;
      drawLOS();
      if (stepIdx >= basePlan.steps.length) clearInterval(autoTimer);
    }, 240);
  };
  btnRace.onclick = () => {
    setLosActive(btnRace);
    clearInterval(autoTimer);
    racing = true;
    raceT = 0;
  };
  btnResetLos.onclick = () => {
    setLosActive(btnStepLaser);
    clearInterval(autoTimer);
    racing = false;
    stepIdx = 0;
    drawLOS();
  };

  tabCS.onclick = () => {
    tabCS.classList.add('active'); tabLOS.classList.remove('active');
    panelCS.hidden = false; panelLOS.hidden = true;
  };
  tabLOS.onclick = () => {
    tabLOS.classList.add('active'); tabCS.classList.remove('active');
    panelLOS.hidden = false; panelCS.hidden = true;
    drawLOS();
  };

  let raf = 0;
  let last = performance.now();
  function loop(now) {
    if (!wrap.isConnected) {
      clearInterval(autoTimer);
      studio.dispose();
      return;
    }
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
    last = now;

    if (!panelCS.hidden) {
      if (curPlan.ok && curPlan.pruned.length > 1) {
        pathProgress = (((pathProgress + dt * 0.22) % 1) + 1) % 1;
        const pts = curPlan.pruned;
        const segF = pathProgress * (pts.length - 1);
        const idx = Math.max(0, Math.min(pts.length - 2, Math.floor(segF)));
        const u = segF - idx;
        const nx = pts[idx][0] + (pts[idx + 1][0] - pts[idx][0]) * u;
        const ny = pts[idx][1] + (pts[idx + 1][1] - pts[idx][1]) * u;
        quad.root.position.set(ny, nx, 1.4);
      } else {
        quad.root.position.set(0, 0, 0.25);
      }
      quad.setRotorSpeeds([0.9, 0.9, 0.9, 0.9], dt, false);
      studio.renderer.render(studio.scene, studio.camera);
    } else if (racing) {
      raceT += dt;
      if (raceT > 9.6) raceT = 0;
      drawLOS();
    }
    raf = requestAnimationFrame(loop);
  }
  raf = requestAnimationFrame(loop);

  return () => {
    cancelAnimationFrame(raf);
    clearInterval(autoTimer);
    studio.dispose();
  };
}

/* ============================================================================
 * 4. Chapter 3.3 — AirHUST switch(mission_num) FSM & Return-Home Crash Demo
 * ============================================================================ */
export function mountFsmFlow(host) {
  const wrap = el('div', 'ib-card');
  const scenRow = el('div', 'ib-chip-row');
  scenRow.style.padding = '14px 18px 8px';

  const btnOk = el('button', 'active', '标准闭环（沿安全通道逆序返航）');
  const btnAbort = el('button', '', '前置拦截（规划无解 → 地面拒飞）');
  const btnCrash = el('button', '', '致命反例（返航直接 goto(0,0) 直线撞墙！）');
  scenRow.append(btnOk, btnAbort, btnCrash);

  const flowStrip = el('div', 'ib-flow-strip');
  const STATES = [
    '0. 地面规划校验',
    '1. 解锁起飞建高',
    '2. 去程逐点跟踪',
    '3. 目标悬停驻留',
    '4. 安全返航',
    '5. 原点着陆上锁',
  ];
  const nodes = STATES.map((s) => el('span', 'ib-flow-node', s));
  nodes.forEach((n) => flowStrip.append(n));

  const canvasWrap = el('div', 'ib-canvas-wrap');
  const canvas = document.createElement('canvas');
  canvas.className = 'ib-plot-canvas';
  canvasWrap.append(canvas);
  const caption = el('p', 'ib-caption');
  caption.style.padding = '0 18px 16px';

  wrap.append(scenRow, flowStrip, canvasWrap, caption);
  host.append(wrap);

  const OBSTACLES = [
    { x: 2.0, y: 0.2, sx: 0.9, sy: 2.2 },
    { x: 4.0, y: 1.8, sx: 0.9, sy: 2.0 },
  ];
  const SAFE_OUT = [[0, 0], [0.8, -1.75], [3.0, -1.75], [5.2, 0.2], [5.6, 1.2]];
  const SAFE_IN = [...SAFE_OUT].reverse();

  let mode = 'ok'; // 'ok' | 'abort' | 'crash'
  let t = 0;

  const setScenario = (m) => {
    mode = m;
    t = 0;
    btnOk.classList.toggle('active', m === 'ok');
    btnAbort.classList.toggle('active', m === 'abort');
    btnCrash.classList.toggle('active', m === 'crash');
  };
  btnOk.onclick = () => setScenario('ok');
  btnAbort.onclick = () => setScenario('abort');
  btnCrash.onclick = () => setScenario('crash');

  function interpPath(pts, u) {
    const clamped = Math.max(0, Math.min(1, u));
    const f = clamped * (pts.length - 1);
    const i = Math.max(0, Math.min(pts.length - 2, Math.floor(f)));
    const r = f - i;
    return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * r, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * r];
  }

  function draw() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(280, canvasWrap.clientWidth || 640);
    const h = 255;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    const c = canvas.getContext('2d');
    c.save();
    c.scale(dpr, dpr);
    c.fillStyle = '#f5f5f7';
    c.fillRect(0, 0, w, h);

    const pad = 26, altBarW = 70;
    const mapW = w - altBarW - pad * 2;
    const xMap = (nx) => pad + ((nx - -0.7) / 7.0) * mapW;
    const yMap = (ey) => h - pad - ((ey - -2.5) / 5.4) * (h - pad * 2);

    // Compute current mission_num state, drone (x, y, alt), and status
    let stateIdx = 0, dx = 0, dy = 0, alt = 0, crashed = false, aborted = false;
    if (mode === 'abort') {
      stateIdx = 0;
      aborted = true;
      dx = 0; dy = 0; alt = 0;
    } else if (t < 1.0) {
      stateIdx = 0; dx = 0; dy = 0; alt = 0;
    } else if (t < 2.2) {
      stateIdx = 1; dx = 0; dy = 0; alt = ((t - 1.0) / 1.2) * 2.0;
    } else if (t < 5.6) {
      stateIdx = 2; alt = 2.0;
      [dx, dy] = interpPath(SAFE_OUT, (t - 2.2) / 3.4);
    } else if (t < 6.8) {
      stateIdx = 3; dx = 5.6; dy = 1.2; alt = 2.0;
    } else if (mode === 'ok') {
      if (t < 10.2) {
        stateIdx = 4; alt = 2.0;
        [dx, dy] = interpPath(SAFE_IN, (t - 6.8) / 3.4);
      } else if (t < 11.6) {
        stateIdx = 5; dx = 0; dy = 0; alt = Math.max(0, 2.0 * (1 - (t - 10.2) / 1.4));
      } else {
        t = 0;
      }
    } else if (mode === 'crash') {
      stateIdx = 4; alt = 2.0;
      // Straight line from (5.6, 1.2) -> (0, 0) immediately hits Wall 2 outer face at u ≈ 0.21 (N=4.42, E=0.95)
      const u = Math.min(0.215, (t - 6.8) / 1.6);
      dx = 5.6 * (1 - u);
      dy = 1.2 * (1 - u);
      if (u >= 0.21) crashed = true;
      if (t > 9.8) t = 0;
    }

    // Highlight active FSM chip
    nodes.forEach((n, idx) => {
      const active = idx === stateIdx;
      n.style.background = active ? (aborted || crashed ? '#ef4444' : '#0071e3') : '#ffffff';
      n.style.color = active ? '#ffffff' : '#424245';
      n.style.borderColor = active ? (aborted || crashed ? '#ef4444' : '#0071e3') : '#e5e7ec';
    });

    // Draw obstacles
    for (const o of OBSTACLES) {
      const wx0 = xMap(o.x - o.sx / 2), wx1 = xMap(o.x + o.sx / 2);
      const wy0 = yMap(o.y + o.sy / 2), wy1 = yMap(o.y - o.sy / 2);
      c.fillStyle = aborted ? 'rgba(239,68,68,0.18)' : 'rgba(59,130,246,0.10)';
      roundRect(c, wx0 - 16, wy0 - 16, wx1 - wx0 + 32, wy1 - wy0 + 32, 6);
      c.fill();
      c.fillStyle = '#64748b';
      roundRect(c, wx0, wy0, wx1 - wx0, wy1 - wy0, 3);
      c.fill();
    }

    // Draw planned safe outbound path
    if (!aborted) {
      c.strokeStyle = '#93c5fd';
      c.lineWidth = 2;
      c.beginPath();
      SAFE_OUT.forEach(([x, y], i) => (i ? c.lineTo(xMap(x), yMap(y)) : c.moveTo(xMap(x), yMap(y))));
      c.stroke();
    }

    // If crash mode in state 4, draw the fatal straight return line
    if (mode === 'crash' && stateIdx === 4) {
      c.strokeStyle = '#ef4444';
      c.lineWidth = 2.2;
      c.setLineDash([5, 4]);
      c.beginPath();
      c.moveTo(xMap(5.6), yMap(1.2));
      c.lineTo(xMap(0), yMap(0));
      c.stroke();
      c.setLineDash([]);
    }

    // Origin & Goal markers
    c.fillStyle = '#475569'; c.beginPath(); c.arc(xMap(0), yMap(0), 5, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#0071e3'; c.lineWidth = 2; c.beginPath(); c.arc(xMap(5.6), yMap(1.2), 7, 0, Math.PI * 2); c.stroke();

    // Drone marker
    c.fillStyle = crashed || aborted ? '#ef4444' : '#0071e3';
    c.beginPath(); c.arc(xMap(dx), yMap(dy), crashed ? 8.5 : 6.5, 0, Math.PI * 2); c.fill();

    // Right-side live altitude gauge
    const gx = w - altBarW + 16, gy = 32, gh = h - 64;
    c.fillStyle = '#e5e7ec';
    roundRect(c, gx, gy, 14, gh, 7);
    c.fill();
    const ah = (alt / 2.2) * gh;
    c.fillStyle = '#0071e3';
    if (ah > 1) {
      roundRect(c, gx, gy + gh - ah, 14, ah, 7);
      c.fill();
    }
    c.fillStyle = '#515154';
    c.font = '11px -apple-system, sans-serif';
    c.fillText(`${alt.toFixed(1)}m`, gx - 4, gy - 8);
    c.fillText('高度', gx - 4, h - 14);

    c.restore();

    caption.textContent = aborted
      ? '状态 0 地面拦截：起飞前先跑 plan_path()，发现膨胀通道被封死后直接在地面抛出异常中止，电机全程未解锁，0 风险！'
      : crashed
        ? '✕ 致命返航错误：去程绕障成功，但返航状态直接写 goto(0, 0, alt)，无人机刚折返就拉直线撞上 2 号障碍墙外侧（N=4.42, E=0.95）！返航必须沿安全航点逆序飞回。'
        : `当前执行 [${STATES[stateIdx]}]：按 switch(mission_num) 确认每一阶段到位与驻留条件后再切换下一阶段，去程与返航全程处于无碰走廊内。`;
  }

  let raf = 0;
  let last = performance.now();
  function loop(now) {
    if (!wrap.isConnected) return;
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
    last = now;
    t += dt;
    draw();
    raf = requestAnimationFrame(loop);
  }
  raf = requestAnimationFrame(loop);
  return () => cancelAnimationFrame(raf);
}

/* ============================================================================
 * 5. Chapter 4.1 — 3D Mission Arena Blueprint & 3-File Architecture Inspector
 * ============================================================================ */
export function mountArenaInspector(host) {
  const wrap = el('div', 'ib-card');
  const stageBox = el('div', 'ib-stage');

  const topTabs = el('div', 'ib-float-tabs');
  const btnOrbit = el('button', 'active', '三维透视');
  const btnTop = el('button', '', '工程俯视');
  topTabs.append(btnOrbit, btnTop);
  stageBox.append(topTabs);

  const fileCard = el('div', 'ib-part-card');
  fileCard.hidden = true;
  const fTitle = el('strong');
  const fRole = el('span', 'ib-part-role');
  const fDesc = el('p');
  fileCard.append(fTitle, fRole, fDesc);
  stageBox.append(fileCard);

  const controls = el('div', 'ib-controls');
  const chipRow = el('div', 'ib-chip-row');
  const sliderGrid = el('div', 'ib-sliders');
  const sMargin = makeSlider('预演 safety_margin', 0.40, 0.95, 0.05, 0.65, (v) => `${Number(v).toFixed(2)} m`);
  const sRes = makeSlider('预演网格 resolution', 0.25, 0.60, 0.05, 0.40, (v) => `${Number(v).toFixed(2)} m`);
  sliderGrid.append(sMargin.row, sRes.row);
  const caption = el('p', 'ib-caption');
  controls.append(chipRow, sliderGrid, caption);

  wrap.append(stageBox, controls);
  host.append(wrap);

  const OBSTACLES = [
    { x: 2.0, y: 0.2, sx: 0.9, sy: 2.2, h: 3.5 },
    { x: 4.0, y: 1.8, sx: 0.9, sy: 2.0, h: 3.5 },
  ];
  const BOUNDS = { xMin: -1.5, xMax: 7.5, yMin: -3.0, yMax: 4.0 };
  const START = [0, 0], GOAL = [5.6, 1.2], ALT = 2.0;

  const studio = createMiniStudio(stageBox, { yaw: -0.95, pitch: 0.62, distance: 10.6, tx: 0.4, ty: 2.8, tz: 1.1 });
  const grid = new THREE.GridHelper(16, 16, 0xcbd2dc, 0xe4e8ef);
  grid.rotation.x = Math.PI / 2;
  studio.scene.add(grid);

  const quad = buildQuadrotor({ scale: 0.68 });
  quad.root.position.set(0, 0, 0.14);
  studio.scene.add(quad.root);

  const mapGroup = new THREE.Group();
  const planGroup = new THREE.Group();
  const mainGroup = new THREE.Group();
  const crashGroup = new THREE.Group();
  studio.scene.add(mapGroup, planGroup, mainGroup, crashGroup);

  // Build map.json elements: Walls + Bounds + Goal ring
  const matWall = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.55, transparent: true, opacity: 0.34 });
  const matWallEdge = new THREE.LineBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.65 });
  for (const o of OBSTACLES) {
    const geo = new THREE.BoxGeometry(o.sy, o.sx, o.h);
    const m = new THREE.Mesh(geo, matWall);
    m.position.set(o.y, o.x, o.h / 2);
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo), matWallEdge);
    e.position.copy(m.position);
    mapGroup.add(m, e);
  }
  const goalRing = new THREE.Mesh(
    new THREE.RingGeometry(0.24, 0.34, 32),
    new THREE.MeshBasicMaterial({ color: 0x0071e3, side: THREE.DoubleSide })
  );
  goalRing.position.set(GOAL[1], GOAL[0], ALT);
  mapGroup.add(goalRing);

  // Build straight-line blind collision ray: (0,0,2) -> (5.6,1.2,2), hits Wall 1 at N=1.55, E=0.33
  const hitLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, ALT),
      new THREE.Vector3(1.2, 5.6, ALT),
    ]),
    new THREE.LineDashedMaterial({ color: 0xef4444, dashSize: 0.22, gapSize: 0.14 })
  );
  hitLine.computeLineDistances();
  const hitDot = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12), new THREE.MeshBasicMaterial({ color: 0xef4444 }));
  hitDot.position.set(0.33, 1.55, ALT);
  crashGroup.add(hitLine, hitDot);

  let showCrashLine = true;
  let activeLayer = 'all';

  const LAYERS = [
    { id: 'all', label: '全览视图', title: '', role: '', desc: '' },
    {
      id: 'map',
      label: 'map.json 场地配置',
      title: 'map.json · 场景与几何边界层',
      role: '零代码解耦场地参数',
      desc: '定义起终点、巡航高度 2.0 m、safety_margin 以及两道障碍墙的中心与长宽高。更换比赛场地时只需修改此 JSON。',
    },
    {
      id: 'planner',
      label: 'planner.py 膨胀与剪枝',
      title: 'planner.py · 纯几何规划层',
      role: 'C-Space 膨胀 + 8邻域 A* + 视线剪枝',
      desc: '不依赖任何飞控 API：将障碍向外膨胀 margin 后搜索全局最短格点（灰线），再用视线剪枝提炼出蓝色关键转折航点。',
    },
    {
      id: 'main',
      label: 'main.py 状态机轨迹',
      title: 'main.py · 任务控制流层',
      role: '起飞 → 去程跟踪 → 悬停 → 逆序安全返航 → 降落',
      desc: '在地面先调用 plan_path() 校验可达性，随后解锁爬升至 2.0 m，逐段执行 goto 并记录实测误差，最后沿安全走廊返航降落。',
    },
  ];

  const layerBtns = {};
  for (const l of LAYERS) {
    const b = el('button', l.id === 'all' ? 'active' : '', l.label);
    b.onclick = () => {
      activeLayer = l.id;
      for (const [k, btn] of Object.entries(layerBtns)) btn.classList.toggle('active', k === l.id);
      if (l.id === 'all') {
        fileCard.hidden = true;
      } else {
        fTitle.textContent = l.title;
        fRole.textContent = l.role;
        fDesc.textContent = l.desc;
        fileCard.hidden = false;
      }
      rebuildPreview();
    };
    layerBtns[l.id] = b;
    chipRow.append(b);
  }

  const btnCrashLine = el('button', 'active', '直线盲飞必撞线');
  btnCrashLine.onclick = () => {
    showCrashLine = !showCrashLine;
    btnCrashLine.classList.toggle('active', showCrashLine);
    crashGroup.visible = showCrashLine;
  };
  chipRow.append(btnCrashLine);

  btnOrbit.onclick = () => {
    btnOrbit.classList.add('active'); btnTop.classList.remove('active');
    studio.orbit.yaw = -0.95; studio.orbit.pitch = 0.62; studio.orbit.distance = 10.6;
    studio.syncCam();
  };
  btnTop.onclick = () => {
    btnTop.classList.add('active'); btnOrbit.classList.remove('active');
    studio.orbit.yaw = -Math.PI / 2; studio.orbit.pitch = 1.55; studio.orbit.distance = 11.8;
    studio.syncCam();
  };

  let latestPlan = null;
  let animT = 0;

  function rebuildPreview() {
    const margin = Number(sMargin.input.value);
    const res = Number(sRes.input.value);
    sMargin.val.textContent = sMargin.fmt(margin);
    sRes.val.textContent = sRes.fmt(res);

    planGroup.clear();
    mainGroup.clear();

    // C-Space shells
    const showShell = activeLayer === 'all' || activeLayer === 'planner' || activeLayer === 'map';
    if (showShell) {
      const matS = new THREE.MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: activeLayer === 'planner' ? 0.18 : 0.09, depthWrite: false });
      for (const o of OBSTACLES) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(o.sy + margin * 2, o.sx + margin * 2, o.h), matS);
        m.position.set(o.y, o.x, o.h / 2);
        planGroup.add(m);
      }
    }

    latestPlan = runGridAStar(START, GOAL, BOUNDS, OBSTACLES, margin, res);
    if (!latestPlan.ok) {
      caption.textContent = `⚠ 当前预演参数（margin=${margin.toFixed(2)}m, res=${res.toFixed(2)}m）下安全走廊被完全封死，planner.py 将在地面报错中止！`;
      return;
    }

    // Raw grid path (subtle)
    const rawPts = latestPlan.raw.map(([x, y]) => new THREE.Vector3(y, x, ALT));
    planGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(rawPts), new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.55 })));

    // Full 3D mission trajectory (takeoff -> pruned outbound -> goal -> return -> land)
    const fullPts = [
      new THREE.Vector3(0, 0, 0.12),
      ...latestPlan.pruned.map(([x, y]) => new THREE.Vector3(y, x, ALT)),
      new THREE.Vector3(0, 0, ALT), // note: visual trace uses pruned waypoints; drone animates true round-trip below
    ];
    const pruned3 = latestPlan.pruned.map(([x, y]) => new THREE.Vector3(y, x, ALT));
    mainGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0.12), ...pruned3]), new THREE.LineBasicMaterial({ color: 0x0071e3 })));
    for (const p of pruned3) {
      const sp = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), new THREE.MeshBasicMaterial({ color: 0x0071e3 }));
      sp.position.copy(p);
      mainGroup.add(sp);
    }

    let oneWay = 0;
    for (let i = 1; i < latestPlan.pruned.length; i++) {
      oneWay += Math.hypot(
        latestPlan.pruned[i][0] - latestPlan.pruned[i - 1][0],
        latestPlan.pruned[i][1] - latestPlan.pruned[i - 1][1]
      );
    }
    caption.textContent =
      `实时规划预览：A* 原始格点 ${latestPlan.raw.length} 个 → 剪枝后关键航点 ${latestPlan.pruned.length - 1} 段 · 预计去程水平距离 ${oneWay.toFixed(2)} m（往返约 ${(oneWay * 2 + 4).toFixed(1)} m）。满意后即可在下方实验台修改对应文件实飞！`;
  }

  sMargin.input.oninput = rebuildPreview;
  sRes.input.oninput = rebuildPreview;
  rebuildPreview();

  let raf = 0;
  let last = performance.now();
  function loop(now) {
    if (!wrap.isConnected) {
      studio.dispose();
      return;
    }
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
    last = now;

    if (latestPlan?.ok && latestPlan.pruned.length > 1) {
      const roundTrip = [
        [0, 0, 0.14],
        ...latestPlan.pruned.map(([x, y]) => [x, y, ALT]),
        ...[...latestPlan.pruned].reverse().slice(1).map(([x, y]) => [x, y, ALT]),
        [0, 0, 0.14],
      ];
      animT = (((animT + dt * 0.11) % 1) + 1) % 1;
      const f = animT * (roundTrip.length - 1);
      const i = Math.max(0, Math.min(roundTrip.length - 2, Math.floor(f)));
      const u = f - i;
      const nx = roundTrip[i][0] + (roundTrip[i + 1][0] - roundTrip[i][0]) * u;
      const ny = roundTrip[i][1] + (roundTrip[i + 1][1] - roundTrip[i][1]) * u;
      const nz = roundTrip[i][2] + (roundTrip[i + 1][2] - roundTrip[i][2]) * u;
      quad.root.position.set(ny, nx, nz);
      quad.setRotorSpeeds([0.95, 0.95, 0.95, 0.95], dt, false);
    }
    studio.renderer.render(studio.scene, studio.camera);
    raf = requestAnimationFrame(loop);
  }
  raf = requestAnimationFrame(loop);

  return () => {
    cancelAnimationFrame(raf);
    studio.dispose();
  };
}
