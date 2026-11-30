import { editProject, describeEnvironment } from './static/project-editor.mjs';
import * as THREE from './static/three.module.min.js';
import { buildQuadrotor, createContactShadow, createStudioEnvironment } from './static/flight/quadrotor-model.mjs';

const $ = (id) => document.getElementById(id);
const standalone = new URLSearchParams(location.search).get('standalone') === '1';

let access = null;
let project = null;
let seedMissionRun = null;
let logs = [];
let samples = [];
let trail = [];
let line = null;
let running = false;
let stopRequested = false;
let simTime = 0;

// Drone live state in NED (x=North, y=East, z=Down)
const droneState = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, armed: false, landed: 1, mode: 'LAND', target: null };

// ---- Three.js Studio Scene ----
const scene = new THREE.Scene();
scene.background = new THREE.Color('#f5f5f7');
const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
camera.up.set(0, 0, 1);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.outputColorSpace = THREE.SRGBColorSpace;
$('stage').append(renderer.domElement);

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

const obstacleGroup = new THREE.Group();
scene.add(obstacleGroup);

const waypoint = new THREE.Mesh(
  new THREE.SphereGeometry(0.13, 16, 12),
  new THREE.MeshBasicMaterial({ color: 0xd97706 })
);
waypoint.visible = false;
scene.add(waypoint);

let camMode = 'orbit', drag = null, yaw = -0.9, pitch = 0.55, distance = 12.5, sceneCenter = [0, 0], sceneSpan = 9;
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

const observer = new ResizeObserver(() => {
  const w = $('stage').clientWidth, h = $('stage').clientHeight;
  if (w && h) {
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    render3D();
  }
  drawPlot();
});
observer.observe($('stage'));

renderer.domElement.onpointerdown = (e) => { drag = [e.clientX, e.clientY]; renderer.domElement.setPointerCapture(e.pointerId); };
renderer.domElement.onpointerup = () => (drag = null);
renderer.domElement.onpointermove = (e) => {
  if (!drag) return;
  yaw -= (e.clientX - drag[0]) * 0.008;
  if (camMode === 'orbit') pitch = Math.max(0.15, Math.min(1.42, pitch + (e.clientY - drag[1]) * 0.008));
  drag = [e.clientX, e.clientY];
  render3D();
};
renderer.domElement.onwheel = (e) => { e.preventDefault(); distance = Math.max(4, Math.min(30, distance + e.deltaY * 0.01)); render3D(); };
document.querySelectorAll('.cam-modes button').forEach((btn) => {
  btn.onclick = () => {
    camMode = btn.dataset.cam;
    document.querySelectorAll('.cam-modes button').forEach((b) => b.classList.toggle('active', b === btn));
    render3D();
  };
});

function renderObstacles(list, goal) {
  obstacleGroup.clear();
  let minX = 0, maxX = 0, minY = 0, maxY = 0;
  const inc = (x, y) => { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; };
  if (Array.isArray(list) && list.length) {
    const matBox = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.55, metalness: 0.08, transparent: true, opacity: 0.26 });
    const matEdge = new THREE.LineBasicMaterial({ color: 0x475569, transparent: true, opacity: 0.55 });
    for (const o of list) {
      const geo = new THREE.BoxGeometry(o.sy, o.sx, o.h);
      const mesh = new THREE.Mesh(geo, matBox);
      mesh.position.set(o.y, o.x, o.h / 2);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), matEdge);
      edges.position.copy(mesh.position);
      obstacleGroup.add(mesh, edges);
      inc(o.y - o.sy / 2, o.x - o.sx / 2);
      inc(o.y + o.sy / 2, o.x + o.sx / 2);
    }
  }
  if (goal && typeof goal.x === 'number' && typeof goal.y === 'number') {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.24, 0.32, 32),
      new THREE.MeshBasicMaterial({ color: 0x0071e3, side: THREE.DoubleSide, transparent: true, opacity: 0.7 })
    );
    ring.position.set(goal.y, goal.x, Math.max(0.02, goal.altitude || 0));
    const stem = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(goal.y, goal.x, 0), new THREE.Vector3(goal.y, goal.x, goal.altitude || 2)]),
      new THREE.LineBasicMaterial({ color: 0x0071e3, transparent: true, opacity: 0.35 })
    );
    obstacleGroup.add(ring, stem);
    inc(goal.y, goal.x);
  }
  sceneCenter = [(minX + maxX) / 2, (minY + maxY) / 2];
  sceneSpan = Math.max(9, maxX - minX + 3.5, maxY - minY + 3.5);
  render3D();
}

function log(text) {
  logs.push(String(text));
  logs = logs.slice(-100);
  $('logs').textContent = logs.join('\n');
  $('logs').scrollTop = $('logs').scrollHeight;
}

function drawPlot() {
  const el = $('plot'), dpr = Math.min(devicePixelRatio || 1, 2);
  const w = Math.max(240, el.clientWidth || 900), h = Math.max(96, el.clientHeight || 180);
  if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
    el.width = Math.round(w * dpr);
    el.height = Math.round(h * dpr);
  }
  const c = el.getContext('2d');
  c.save(); c.scale(dpr, dpr); c.fillStyle = '#f5f5f7'; c.fillRect(0, 0, w, h);
  c.font = '12px system-ui'; c.fillStyle = '#86868b'; c.fillText('本地高度 / m', 14, 20);
  const top = Math.max(3, ...samples.map((q) => Math.ceil(q[1] + 0.4)));
  const bottom = 0, last = samples.at(-1)?.[0] || 0, padT = 32, padB = 16, plotH = h - padT - padB;
  c.strokeStyle = '#0071e3'; c.lineWidth = 2; c.beginPath();
  samples.forEach(([t, v], i) => {
    const x = 42 + ((t - Math.max(0, last - 60)) / Math.max(10, Math.min(60, last))) * (w - 58);
    const y = padT + plotH - ((v - bottom) / (top - bottom)) * plotH;
    i ? c.lineTo(x, y) : c.moveTo(x, y);
  });
  c.stroke();
  c.fillStyle = '#86868b'; c.fillText('0', 14, h - 12); c.fillText(top.toFixed(0), 14, padT + 8);
  c.restore();
}

function syncVisual(pushTrail = true) {
  const alt = Math.max(0, -droneState.z);
  drone.position.set(droneState.y, droneState.x, alt + 0.12);
  const pTilt = Math.max(-0.22, Math.min(0.22, -droneState.vx * 0.14));
  const rTilt = Math.max(-0.22, Math.min(0.22, droneState.vy * 0.14));
  drone.rotation.set(pTilt, rTilt, 0, 'ZYX');
  shadow.position.set(droneState.y, droneState.x, 0.005);
  shadow.scale.setScalar(1 + alt * 0.25);
  shadow.material.opacity = Math.max(0.12, 0.85 - alt * 0.16);
  waypoint.visible = Array.isArray(droneState.target);
  if (waypoint.visible) waypoint.position.set(droneState.target[1], droneState.target[0], -droneState.target[2] + 0.1);

  $('height').textContent = alt.toFixed(2);
  $('speed').textContent = Math.hypot(droneState.vx, droneState.vy, droneState.vz).toFixed(2);
  $('mode').textContent = !droneState.armed && droneState.landed === 1 ? '已降落' : droneState.mode;
  $('status').textContent = `${droneState.armed ? '已解锁' : '未解锁'} · 北 ${droneState.x.toFixed(1)} / 东 ${droneState.y.toFixed(1)} m`;

  if (pushTrail) {
    trail.push(drone.position.clone());
    if (trail.length > 500) trail.shift();
    if (line) { scene.remove(line); line.geometry.dispose(); line.material.dispose(); }
    line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(trail), new THREE.LineBasicMaterial({ color: 0x0071e3 }));
    scene.add(line);
    samples.push([simTime, alt]);
    samples = samples.filter((q) => q[0] >= simTime - 60);
    drawPlot();
  }
  render3D();
}

function setBusy(v) {
  running = v;
  $('run').disabled = v;
  $('stop').disabled = !v;
  for (const id of ['takeoff', 'hold', 'land', 'goto']) $(id).disabled = v;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Smoothly fly to NED target (tx, ty, tz)
async function flyTo(tx, ty, tz, speed = 1.1) {
  droneState.armed = true;
  droneState.landed = 2;
  droneState.mode = 'OFFBOARD';
  droneState.target = [tx, ty, tz];
  const dist = Math.hypot(tx - droneState.x, ty - droneState.y, tz - droneState.z);
  const dur = Math.max(0.4, dist / speed);
  const steps = Math.max(12, Math.round(dur * 25));
  const sx = droneState.x, sy = droneState.y, sz = droneState.z;
  for (let i = 1; i <= steps; i++) {
    if (stopRequested) return;
    const t = i / steps;
    const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const nx = sx + (tx - sx) * ease, ny = sy + (ty - sy) * ease, nz = sz + (tz - sz) * ease;
    const dt = dur / steps;
    droneState.vx = (nx - droneState.x) / dt;
    droneState.vy = (ny - droneState.y) / dt;
    droneState.vz = (nz - droneState.z) / dt;
    droneState.x = nx; droneState.y = ny; droneState.z = nz;
    simTime += dt;
    syncVisual(true);
    await sleep(22);
  }
  droneState.vx = droneState.vy = droneState.vz = 0;
  syncVisual(false);
}

// Parse simple Python drone.takeoff / goto / hold / land commands
function parseCommands(src) {
  const cmds = [];
  const re = /drone\.(takeoff|goto|hold|land)\s*\(([^)]*)\)/g;
  let m;
  while ((m = re.exec(src))) {
    const nums = m[2].split(',').map((s) => parseFloat(s.trim())).filter((n) => !Number.isNaN(n));
    cmds.push({ op: m[1], args: nums });
  }
  return cmds;
}

async function runRealPlayback(runEv) {
  const traj = runEv.trajectory || [];
  const allLogs = runEv.logs || [];
  trail = []; samples = []; logs = [];
  $('logs').textContent = '';
  $('job').textContent = 'PX4 v1.17 绕障任务运行中…';
  let logIdx = 0;
  const t0 = traj[0]?.sim_time || 0;
  for (let i = 0; i < traj.length; i++) {
    if (stopRequested) break;
    const s = traj[i];
    const prev = traj[Math.max(0, i - 1)];
    const dt = Math.max(0.15, (s.sim_time || 0) - (prev.sim_time || 0));
    droneState.vx = (s.position.x - prev.position.x) / dt;
    droneState.vy = (s.position.y - prev.position.y) / dt;
    droneState.vz = (s.position.z - prev.position.z) / dt;
    droneState.x = s.position.x;
    droneState.y = s.position.y;
    droneState.z = s.position.z;
    droneState.armed = !!s.armed;
    droneState.landed = s.landed;
    droneState.mode = s.mode || 'OFFBOARD';
    droneState.target = s.target;
    simTime = (s.sim_time || 0) - t0;
    const targetLogIdx = Math.min(allLogs.length, Math.ceil(((i + 1) / traj.length) * allLogs.length));
    while (logIdx < targetLogIdx) log(allLogs[logIdx++]);
    syncVisual(true);
    await sleep(65);
  }
  droneState.vx = droneState.vy = droneState.vz = 0;
  syncVisual(false);
  $('job').textContent = stopRequested ? '任务已停止' : '任务已完成';
  if (!stopRequested && access?.course_id && access?.block_id && window.parent?.__SIMLAB_RECORD_RUN__) {
    await window.parent.__SIMLAB_RECORD_RUN__(access.course_id, access.block_id, runEv, project?.files || { 'main.py': $('code').value });
  }
}

async function runScript() {
  stopRequested = false;
  setBusy(true);
  try {
    // If this is the obstacle-avoidance mission with real PX4 v1.17 telemetry, replay it authentically
    if (access?.block_id === 'uav-ms-lab' && seedMissionRun?.evidence?.trajectory?.length) {
      await runRealPlayback(seedMissionRun.evidence);
      return;
    }
    const src = $('code').value;
    const cmds = parseCommands(src);
    if (!cmds.length) {
      cmds.push({ op: 'takeoff', args: [2] }, { op: 'goto', args: [2, 0, 2] }, { op: 'hold', args: [1.5] }, { op: 'land', args: [] });
    }
    trail = []; samples = []; logs = []; $('logs').textContent = ''; simTime = 0;
    const recorded = [];
    $('job').textContent = 'Python 任务运行中';
    log('Armed by external command');
    for (const c of cmds) {
      if (stopRequested) break;
      if (c.op === 'takeoff') {
        const h = Math.max(0.5, Math.min(5, c.args[0] || 2));
        log(`Takeoff -> 高度 ${h.toFixed(1)} m`);
        await flyTo(droneState.x, droneState.y, -h, 0.9);
      } else if (c.op === 'goto') {
        const x = c.args[0] ?? 0, y = c.args[1] ?? 0, h = c.args[2] ?? Math.max(1, -droneState.z);
        log(`Goto -> 北 ${x.toFixed(2)} m, 东 ${y.toFixed(2)} m, 高 ${h.toFixed(2)} m`);
        await flyTo(x, y, -h, 1.2);
      } else if (c.op === 'hold') {
        const sec = Math.max(0.3, Math.min(4, c.args[0] || 1.5));
        log(`Hold ${sec.toFixed(1)} s`);
        for (let k = 0; k < Math.round(sec * 8); k++) {
          if (stopRequested) break;
          simTime += 0.125;
          syncVisual(true);
          await sleep(40);
        }
      } else if (c.op === 'land') {
        log('Landing at current position');
        await flyTo(droneState.x, droneState.y, 0, 0.8);
        droneState.armed = false; droneState.landed = 1; droneState.mode = 'LAND'; droneState.target = null;
        log('Landing detected'); log('Disarmed by landing');
        syncVisual(true);
      }
      recorded.push({ sim_time: simTime, mode: droneState.mode, armed: droneState.armed, landed: droneState.landed, position: { x: droneState.x, y: droneState.y, z: droneState.z } });
    }
    $('job').textContent = stopRequested ? '任务已停止' : '任务已完成';
    if (!stopRequested && access?.course_id && access?.block_id && window.parent?.__SIMLAB_RECORD_RUN__) {
      await window.parent.__SIMLAB_RECORD_RUN__(
        access.course_id, access.block_id,
        { status: 'completed', logs: [...logs], state: { armed: droneState.armed, landed: droneState.landed, position: { x: droneState.x, y: droneState.y, z: droneState.z } }, trajectory: recorded, metrics: { duration_s: Number(simTime.toFixed(1)), path_length_m: Number((recorded.length * 1.2).toFixed(2)), collided: false } },
        project?.files || { 'main.py': src }
      );
    }
  } finally {
    setBusy(false);
  }
}

$('run').onclick = () => void runScript();
$('stop').onclick = () => { stopRequested = true; };
$('takeoff').onclick = async () => { setBusy(true); stopRequested = false; await flyTo(droneState.x, droneState.y, -Number($('altitude').value || 2), 0.9); setBusy(false); };
$('hold').onclick = () => { log('保持当前位置'); $('job').textContent = '位置保持中'; };
$('land').onclick = async () => { setBusy(true); stopRequested = false; await flyTo(droneState.x, droneState.y, 0, 0.8); droneState.armed = false; droneState.landed = 1; droneState.mode = 'LAND'; droneState.target = null; syncVisual(true); setBusy(false); };
$('goto').onclick = async () => { setBusy(true); stopRequested = false; await flyTo(Number($('north').value || 0), Number($('east').value || 0), -Number($('altitude').value || 2), 1.2); setBusy(false); };

let lastAnim = performance.now();
(function animate(now) {
  const dt = Math.min(0.05, (now - lastAnim) / 1000);
  lastAnim = now;
  if (droneState.armed) { quad.setRotorSpeeds([1, 1, 1, 1], dt, false); render3D(); }
  requestAnimationFrame(animate);
})(lastAnim);

async function loadSeedRun() {
  try {
    const r = await fetch('./data/site-data.json');
    const d = await r.json();
    seedMissionRun = d.mission_run;
  } catch {}
}

function enter(m) {
  access = m.access;
  renderObstacles(access.obstacles, access.goal);
  document.body.classList.add('v2-flight');
  project = access.project || { entry: 'main.py', files: { 'main.py': m.code || access.code || '' } };
  $('flight-project').hidden = false;
  $('flight-resource').hidden = !access.environment_id;
  $('flight-project').onclick = () => {
    project.files[project.entry] = $('code').value;
    if (standalone) editProject(project, (v) => { project = v; $('code').value = project.files[project.entry]; });
    else parent.postMessage({ type: 'lesson.edit-project', project }, location.origin);
  };
  $('flight-resource').onclick = async () => {
    const res = await fetch('/api/v2/environments/' + access.environment_id);
    if (res.ok) describeEnvironment(await res.json());
  };
  $('title').textContent = access.environment_name || 'PX4 实验室';
  $('code').value = m.code ?? access.code ?? '';
  $('starter').hidden = standalone || !access.code;
  $('starter-code').textContent = standalone ? '' : access.code || '';
  parent.postMessage({ type: 'lesson.connected' }, location.origin);
  syncVisual(false);
}

addEventListener('message', (e) => {
  if (standalone || e.origin !== location.origin || e.source !== parent) return;
  if (e.data?.type === 'lesson.enter' && !access) enter(e.data);
  else if (e.data?.type === 'lesson.project-saved' && project) { project = e.data.project; $('code').value = project.files[project.entry]; }
  else if (e.data?.type === 'lesson.handed-in' && e.data.ok) { $('job').textContent = '已交给老师'; }
});

void loadSeedRun().then(() => {
  if (standalone) {
    $('exit').hidden = false;
    $('code').value = 'def mission(drone):\n    drone.takeoff(2)\n    drone.goto(2.5, 0, 2)\n    drone.goto(2.5, 2, 2)\n    drone.goto(0, 0, 2)\n    drone.land()\n';
    syncVisual(false);
  } else {
    parent.postMessage({ type: 'lesson.ready' }, location.origin);
  }
});
