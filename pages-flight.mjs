import * as THREE from './static/three.module.min.js';
import { buildQuadrotor, createContactShadow, createStudioEnvironment } from './static/flight/quadrotor-model.mjs';

function el(tag, cls = '', text = '') {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
}

export function mountMissionPlayback(host, block, runData) {
  const shell = el('div', 'ms-shell');

  // ---- Left column: 3-file engineering codebase + playback controls ----
  const left = el('div', 'ms-left');
  const fileTabs = el('div', 'ms-file-tabs');
  const codePre = el('pre', 'ms-code');
  const files = block.project?.files || { 'main.py': block.code || '' };
  const fileNames = Object.keys(files);
  let activeFile = fileNames.includes('main.py') ? 'main.py' : fileNames[0];

  const tabBtns = {};
  for (const name of fileNames) {
    const b = el('button', name === activeFile ? 'active' : '', name);
    b.onclick = () => {
      activeFile = name;
      for (const [k, btn] of Object.entries(tabBtns)) btn.classList.toggle('active', k === name);
      codePre.textContent = files[name] || '';
    };
    tabBtns[name] = b;
    fileTabs.append(b);
  }
  codePre.textContent = files[activeFile] || '';

  const runRow = el('div', 'ms-run-row');
  const btnPlay = el('button', 'primary', '播放 PX4 实飞回放');
  const btnReset = el('button', '', '重播');
  const speeds = [1, 2, 4];
  let speed = 2;
  const speedBtns = {};
  runRow.append(btnPlay, btnReset);
  for (const s of speeds) {
    const b = el('button', s === speed ? 'active' : '', `${s}×`);
    b.onclick = () => {
      speed = s;
      for (const [k, btn] of Object.entries(speedBtns)) btn.classList.toggle('active', Number(k) === s);
    };
    speedBtns[s] = b;
    runRow.append(b);
  }

  left.append(fileTabs, codePre, runRow);

  // ---- Right column: 3D PBR Quadrotor + real obstacles + altitude curve ----
  const right = el('div', 'ms-right');
  const stage = el('div', 'ms-stage');
  const statusBadge = el('div', 'ms-status', 'PX4 v1.17 实飞记录就绪');
  const camBar = el('div', 'ms-cams');
  const camBtns = {};
  let camMode = 'orbit';
  for (const [id, label] of [['orbit', '自由'], ['top', '俯视'], ['follow', '跟随']]) {
    const b = el('button', id === camMode ? 'active' : '', label);
    b.onclick = () => {
      camMode = id;
      for (const [k, btn] of Object.entries(camBtns)) btn.classList.toggle('active', k === id);
      render3D();
    };
    camBtns[id] = b;
    camBar.append(b);
  }
  stage.append(statusBadge, camBar);

  const telem = el('div', 'ms-telemetry');
  const hVal = el('b', '', '0.00');
  const vVal = el('b', '', '0.00');
  const mVal = el('span', '', 'OFFBOARD');
  const hSpan = el('span', '', '本地高度 ');
  hSpan.append(hVal, ' m');
  const vSpan = el('span', '', '水平速度 ');
  vSpan.append(vVal, ' m/s');
  telem.append(el('span', '', '橙：目标 · 蓝：实测'), hSpan, vSpan, mVal);

  const plot = document.createElement('canvas');
  plot.className = 'ms-plot';
  right.append(stage, telem, plot);

  // ---- Bottom: Verified metrics & PX4 flight logs ----
  const metricsRow = el('div', 'ms-metrics');
  const m = runData?.metrics || {};
  metricsRow.innerHTML =
    `<span>实测总航程 <b>${m.path_length_m ?? '—'} m</b></span>` +
    `<span>任务耗时 <b>${m.duration_s ?? '—'} s</b></span>` +
    `<span>最小障碍净空 <b>${m.min_clearance_m ?? '—'} m</b></span>` +
    `<span>障碍碰撞 <b>${m.collided ? '是' : '无碰撞'}</b></span>`;

  const logsPre = el('pre', 'ms-logs');

  shell.append(left, right, metricsRow, logsPre);
  host.append(shell);

  // ---- Three.js Scene Setup (identical studio PBR look to live lab.mjs) ----
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#f5f5f7');
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
  camera.up.set(0, 0, 1);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  stage.append(renderer.domElement);

  scene.environment = createStudioEnvironment(renderer);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xd0d7e2, 1.45));
  const sun = new THREE.DirectionalLight(0xffffff, 1.55);
  sun.position.set(5, -7, 12);
  scene.add(sun);

  const grid = new THREE.GridHelper(24, 24, 0xcbd2dc, 0xe4e8ef);
  grid.rotation.x = Math.PI / 2;
  scene.add(grid);

  const quad = buildQuadrotor({ scale: 0.74 });
  const drone = quad.root;
  scene.add(drone);

  const shadow = createContactShadow(0.62);
  scene.add(shadow);

  const waypoint = new THREE.Mesh(
    new THREE.SphereGeometry(0.13, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xd97706 })
  );
  waypoint.visible = false;
  scene.add(waypoint);

  // Obstacles + Goal Ring + dynamic sceneCenter
  let minX = 0, maxX = 0, minY = 0, maxY = 0;
  const inc = (x, y) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };
  const matBox = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.55, metalness: 0.08, transparent: true, opacity: 0.26 });
  const matEdge = new THREE.LineBasicMaterial({ color: 0x475569, transparent: true, opacity: 0.55 });
  for (const o of block.obstacles || []) {
    const geo = new THREE.BoxGeometry(o.sy, o.sx, o.h);
    const mesh = new THREE.Mesh(geo, matBox);
    mesh.position.set(o.y, o.x, o.h / 2);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), matEdge);
    edges.position.copy(mesh.position);
    scene.add(mesh, edges);
    inc(o.y - o.sy / 2, o.x - o.sx / 2);
    inc(o.y + o.sy / 2, o.x + o.sx / 2);
  }
  const goal = block.goal;
  if (goal && typeof goal.x === 'number' && typeof goal.y === 'number') {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.24, 0.32, 32),
      new THREE.MeshBasicMaterial({ color: 0x0071e3, side: THREE.DoubleSide, transparent: true, opacity: 0.7 })
    );
    ring.position.set(goal.y, goal.x, Math.max(0.02, goal.altitude || 0));
    const stem = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(goal.y, goal.x, 0),
        new THREE.Vector3(goal.y, goal.x, goal.altitude || 2),
      ]),
      new THREE.LineBasicMaterial({ color: 0x0071e3, transparent: true, opacity: 0.35 })
    );
    scene.add(ring, stem);
    inc(goal.y, goal.x);
  }
  const sceneCenter = [(minX + maxX) / 2, (minY + maxY) / 2];
  const sceneSpan = Math.max(9, maxX - minX + 3.5, maxY - minY + 3.5);

  let yaw = -0.9, pitch = 0.55, distance = 12.2, drag = null;
  function applyCamera() {
    if (camMode === 'top') {
      camera.position.set(sceneCenter[0], sceneCenter[1] - 0.01, Math.max(11, sceneSpan * 1.35, distance * 1.15));
      camera.lookAt(sceneCenter[0], sceneCenter[1], 0);
    } else if (camMode === 'follow') {
      const t = drone.position;
      camera.position.set(t.x + 4.2 * Math.cos(yaw), t.y + 4.2 * Math.sin(yaw), Math.max(1.2, t.z + 2.2));
      camera.lookAt(t.x, t.y, t.z + 0.1);
    } else {
      const tx = sceneCenter[0] * 0.55, ty = sceneCenter[1] * 0.55;
      camera.position.set(
        tx + distance * Math.cos(pitch) * Math.cos(yaw),
        ty + distance * Math.cos(pitch) * Math.sin(yaw),
        distance * Math.sin(pitch)
      );
      camera.lookAt(tx, ty, 1);
    }
  }
  function render3D() {
    applyCamera();
    renderer.render(scene, camera);
  }

  renderer.domElement.onpointerdown = (e) => {
    drag = [e.clientX, e.clientY];
    renderer.domElement.setPointerCapture(e.pointerId);
  };
  renderer.domElement.onpointerup = () => (drag = null);
  renderer.domElement.onpointermove = (e) => {
    if (!drag) return;
    yaw -= (e.clientX - drag[0]) * 0.008;
    if (camMode === 'orbit') pitch = Math.max(0.15, Math.min(1.42, pitch + (e.clientY - drag[1]) * 0.008));
    drag = [e.clientX, e.clientY];
    render3D();
  };
  renderer.domElement.onwheel = (e) => {
    e.preventDefault();
    distance = Math.max(4, Math.min(28, distance + e.deltaY * 0.01));
    render3D();
  };

  // ---- Trajectory & Playback State ----
  const traj = runData?.trajectory || [];
  const allLogs = runData?.logs || [];
  const tStart = traj.length ? (traj[0].sim_time ?? traj[0].elapsed ?? 0) : 0;
  const tEnd = traj.length ? (traj[traj.length - 1].sim_time ?? traj[traj.length - 1].elapsed ?? 0) : 0;
  const totalDur = Math.max(0.1, tEnd - tStart);

  let trailLine = null;
  let playing = false;
  let playT = totalDur; // Start showing complete verified trajectory so visitor immediately sees the flight!

  function drawPlot(curT) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(240, plot.clientWidth || 500);
    const h = 112;
    if (plot.width !== Math.round(w * dpr) || plot.height !== Math.round(h * dpr)) {
      plot.width = Math.round(w * dpr);
      plot.height = Math.round(h * dpr);
    }
    const c = plot.getContext('2d');
    c.save();
    c.scale(dpr, dpr);
    c.fillStyle = '#f5f5f7';
    c.fillRect(0, 0, w, h);
    c.font = '11.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    c.fillStyle = '#86868b';
    c.fillText('实测本地高度 / m', 12, 18);

    const padL = 36, padR = 14, padT = 26, padB = 14;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const maxAlt = 3.0;

    c.strokeStyle = '#e2e5ea';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(padL, padT + plotH);
    c.lineTo(w - padR, padT + plotH);
    c.stroke();

    c.strokeStyle = '#0071e3';
    c.lineWidth = 2;
    c.beginPath();
    let started = false;
    for (const s of traj) {
      const st = (s.sim_time ?? s.elapsed ?? tStart) - tStart;
      if (st > curT + 0.05) break;
      const alt = Math.max(0, -(s.position?.z ?? 0));
      const x = padL + (st / totalDur) * plotW;
      const y = padT + plotH - (Math.min(maxAlt, alt) / maxAlt) * plotH;
      if (!started) { c.moveTo(x, y); started = true; }
      else c.lineTo(x, y);
    }
    c.stroke();
    c.fillStyle = '#86868b';
    c.fillText('0', 14, padT + plotH + 3);
    c.fillText('3', 14, padT + 6);
    c.restore();
  }

  function applyPlaybackTime(t, dt = 0) {
    if (!traj.length) return;
    const clamped = Math.max(0, Math.min(totalDur, t));
    // Find surrounding samples for smooth interpolation
    let idx = 0;
    for (let i = 0; i < traj.length; i++) {
      const st = (traj[i].sim_time ?? traj[i].elapsed ?? tStart) - tStart;
      if (st <= clamped) idx = i;
      else break;
    }
    const s0 = traj[idx];
    const s1 = traj[Math.min(traj.length - 1, idx + 1)];
    const t0 = (s0.sim_time ?? s0.elapsed ?? tStart) - tStart;
    const t1 = (s1.sim_time ?? s1.elapsed ?? tStart) - tStart;
    const u = t1 > t0 ? Math.max(0, Math.min(1, (clamped - t0) / (t1 - t0))) : 0;

    const nx = s0.position.x + (s1.position.x - s0.position.x) * u;
    const ny = s0.position.y + (s1.position.y - s0.position.y) * u;
    const nz = s0.position.z + (s1.position.z - s0.position.z) * u;
    const alt = Math.max(0, -nz);

    drone.position.set(ny, nx, alt + 0.12);
    // Estimate horizontal velocity for subtle natural bank tilt
    const dts = Math.max(0.15, t1 - t0);
    const vx = (s1.position.x - s0.position.x) / dts;
    const vy = (s1.position.y - s0.position.y) / dts;
    const spd = Math.hypot(vx, vy);
    const pitchTilt = Math.max(-0.2, Math.min(0.2, -vx * 0.12));
    const rollTilt = Math.max(-0.2, Math.min(0.2, vy * 0.12));
    drone.rotation.set(pitchTilt, rollTilt, 0, 'ZYX');

    shadow.position.set(ny, nx, 0.005);
    shadow.scale.setScalar(1 + alt * 0.25);
    shadow.material.opacity = Math.max(0.12, 0.85 - alt * 0.16);

    if (Array.isArray(s0.target)) {
      waypoint.visible = true;
      waypoint.position.set(s0.target[1], s0.target[0], -s0.target[2] + 0.1);
    } else {
      waypoint.visible = false;
    }

    if (s0.armed && dt > 0) {
      quad.setRotorSpeeds([1.0, 1.0, 1.0, 1.0], dt, false);
    }

    // Update trail geometry up to current time
    const pts = [];
    for (let i = 0; i <= idx; i++) {
      const p = traj[i].position;
      pts.push(new THREE.Vector3(p.y, p.x, Math.max(0, -p.z) + 0.12));
    }
    pts.push(drone.position.clone());
    if (trailLine) {
      scene.remove(trailLine);
      trailLine.geometry.dispose();
      trailLine.material.dispose();
    }
    trailLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: 0x0071e3 })
    );
    scene.add(trailLine);

    statusBadge.textContent = `${s0.armed ? '已解锁' : '已降落'} · 北 ${nx.toFixed(1)} / 东 ${ny.toFixed(1)} m · ${clamped.toFixed(1)}s`;
    hVal.textContent = alt.toFixed(2);
    vVal.textContent = spd.toFixed(2);
    mVal.textContent = !s0.armed && s0.landed === 1 ? '已降落' : (s0.mode || 'OFFBOARD');

    // Progressively reveal logs proportional to flight progress
    const logCount = Math.max(1, Math.round((clamped / totalDur) * allLogs.length));
    logsPre.textContent = allLogs.slice(0, logCount).join('\n');
    logsPre.scrollTop = logsPre.scrollHeight;

    drawPlot(clamped);
    render3D();
  }

  const ro = new ResizeObserver(() => {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (w && h) {
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      applyPlaybackTime(playT, 0);
    }
  });
  ro.observe(stage);

  let raf = 0;
  let lastNow = performance.now();
  function loop(now) {
    if (!shell.isConnected) {
      ro.disconnect();
      renderer.dispose();
      return;
    }
    const dt = Math.min(0.05, (now - lastNow) / 1000);
    lastNow = now;
    if (playing) {
      playT += dt * speed;
      if (playT >= totalDur) {
        playT = totalDur;
        playing = false;
        btnPlay.textContent = '重播 PX4 实飞回放';
      }
      applyPlaybackTime(playT, dt);
    }
    raf = requestAnimationFrame(loop);
  }
  raf = requestAnimationFrame(loop);

  btnPlay.onclick = () => {
    if (playT >= totalDur) playT = 0;
    playing = !playing;
    btnPlay.textContent = playing ? '暂停回放' : '继续回放';
  };
  btnReset.onclick = () => {
    playT = 0;
    playing = true;
    btnPlay.textContent = '暂停回放';
    applyPlaybackTime(0, 0);
  };

  applyPlaybackTime(playT, 0);
  return () => {
    cancelAnimationFrame(raf);
    ro.disconnect();
    renderer.dispose();
  };
}
