import * as THREE from '../three.module.min.js';
import { buildQuadrotor, createContactShadow, createStudioEnvironment } from '../flight/quadrotor-model.mjs';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const isEmbedded = params.get('embed') === '1';
const isStaticPages = location.hostname.endsWith('github.io') || location.protocol === 'file:';

if (isEmbedded) document.body.classList.add('embedded');
if (isStaticPages) $('exit').href = '../../index.html';

const COMPOSE_FALLBACK = {
  'ros-noetic': `services:
  ros_lab:
    image: simlab/ws-ros-noetic:v1
    hostname: ros-noetic
    extra_hosts:
      - "ros-noetic:127.0.0.1"
    read_only: true
    network_mode: "none"
    init: true
    pids_limit: 256
    cpus: 1.5
    mem_limit: 1024m
    cap_drop: [ALL]
    tmpfs:
      - /home/airhust:rw,exec,nosuid,nodev,size=256m,uid=10001,gid=10001
      - /tmp:rw,exec,nosuid,nodev,size=96m,uid=10001,gid=10001
`,
  'px4-sitl': `services:
  px4_lab:
    image: simlab/ws-px4-sitl:v1
    hostname: px4-sitl
    extra_hosts:
      - "px4-sitl:127.0.0.1"
    read_only: true
    network_mode: "none"
    init: true
    pids_limit: 256
    cpus: 1.5
    mem_limit: 1024m
    cap_drop: [ALL]
    tmpfs:
      - /home/airhust:rw,exec,nosuid,nodev,size=256m,uid=10001,gid=10001
      - /tmp:rw,exec,nosuid,nodev,size=96m,uid=10001,gid=10001
`,
};

const STATIC_FILES = {
  'airhust_ws/src/stage1_flight/CMakeLists.txt': `cmake_minimum_required(VERSION 3.0.2)
project(stage1_flight)

find_package(catkin REQUIRED COMPONENTS
  roscpp
  std_msgs
  geometry_msgs
)

catkin_package(CATKIN_DEPENDS roscpp std_msgs geometry_msgs drone_backend)
include_directories(\${catkin_INCLUDE_DIRS})
add_executable(flight_node src/flight_node.cpp)
# target_link_libraries(flight_node \${catkin_LIBRARIES})
`,
  'px4_ws/offboard_circle.py': `#!/usr/bin/env python3
from pymavlink import mavutil
# 20 Hz Offboard position target loop on UDP 14540
`,
  'airhust_ws/src/stage3_pointcloud_cpp/src/room_cluster_node.cpp': `#include <iostream>
#include <vector>
// 3D Euclidean Clustering + Centroid Extraction
int main() {
  std::cout << "Point cloud clustering node ready" << std::endl;
  return 0;
}
`,
};

let currentUser = null;
let currentSession = null;
let currentFile = '';
let statusTimer = 0;
let termTabs = [];
let activeTabId = '';
let tabSeq = 0;
let samples = [];
let startedAt = performance.now();

function showError(text) {
  $('error').textContent = text || '';
  $('error').hidden = !text;
}

function setJob(text) {
  $('job').textContent = text;
}

async function api(path, opts = {}) {
  const r = await fetch(path, {
    credentials: 'same-origin',
    ...opts,
    headers: {
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
      ...(opts.headers || {}),
    },
  });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(b.detail || b.error || `操作失败 (${r.status})`);
    e.status = r.status;
    throw e;
  }
  return b;
}

// =============================================================================
// Three.js Z-up Studio Stage + Height Plot (identical to static/flight/lab.mjs)
// =============================================================================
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
drone.position.set(0, 0, 0.12);
scene.add(drone);
const shadow = createContactShadow(0.62);
shadow.position.set(0, 0, 0.005);
scene.add(shadow);

let trailLine = null;
const trail = [];
let camMode = 'orbit', drag = null, yaw = -0.9, pitch = 0.55, distance = 9.5;
let droneArmed = false;

function applyCamera() {
  if (camMode === 'top') {
    camera.position.set(0, -0.01, Math.max(10, distance * 1.15));
    camera.lookAt(0, 0, 0);
  } else if (camMode === 'follow') {
    const t = drone.position;
    camera.position.set(t.x + 4.0 * Math.cos(yaw), t.y + 4.0 * Math.sin(yaw), Math.max(1.2, t.z + 2.0));
    camera.lookAt(t.x, t.y, t.z + 0.1);
  } else {
    camera.position.set(distance * Math.cos(pitch) * Math.cos(yaw), distance * Math.cos(pitch) * Math.sin(yaw), distance * Math.sin(pitch));
    camera.lookAt(0, 0, 0.8);
  }
}

function renderStage() {
  applyCamera();
  renderer.render(scene, camera);
}

function drawPlot() {
  const el = $('plot');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(240, el.clientWidth || 900);
  const h = Math.max(88, el.clientHeight || 115);
  if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
    el.width = Math.round(w * dpr);
    el.height = Math.round(h * dpr);
  }
  const c = el.getContext('2d');
  c.save();
  c.scale(dpr, dpr);
  c.clearRect(0, 0, w, h);
  c.fillStyle = '#f5f5f7';
  c.fillRect(0, 0, w, h);
  c.font = '11px -apple-system, system-ui, sans-serif';
  c.fillStyle = '#86868b';
  c.fillText('本地高度 / m', 14, 18);
  const top = Math.max(3, ...samples.map((q) => Math.ceil(q[1] + 0.4)));
  const bottom = 0;
  const last = samples.at(-1)?.[0] || 0;
  const padT = 28, padB = 14, plotH = h - padT - padB;
  if (samples.length > 1) {
    c.strokeStyle = '#0071e3';
    c.lineWidth = 2;
    c.beginPath();
    samples.forEach(([t, v], i) => {
      const x = 40 + ((t - Math.max(0, last - 60)) / Math.max(10, Math.min(60, last))) * (w - 56);
      const y = padT + plotH - ((v - bottom) / (top - bottom)) * plotH;
      if (i) c.lineTo(x, y);
      else c.moveTo(x, y);
    });
    c.stroke();
  }
  c.fillStyle = '#86868b';
  c.fillText('0', 14, h - 10);
  c.fillText(top.toFixed(0), 14, padT + 6);
  c.restore();
}

new ResizeObserver(() => {
  const w = $('stage').clientWidth, h = $('stage').clientHeight;
  if (w && h) {
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderStage();
  }
  drawPlot();
}).observe($('stage'));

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
  renderStage();
};
renderer.domElement.onwheel = (e) => {
  e.preventDefault();
  distance = Math.max(4, Math.min(26, distance + e.deltaY * 0.01));
  renderStage();
};
document.querySelectorAll('.cam-modes button').forEach((btn) => {
  btn.onclick = () => {
    camMode = btn.dataset.cam;
    document.querySelectorAll('.cam-modes button').forEach((b) => b.classList.toggle('active', b === btn));
    renderStage();
  };
});

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
let lastFrame = performance.now();
(function animate(now) {
  const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  if (!reducedMotion && droneArmed) {
    quad.setRotorSpeeds([1.0, 1.0, 1.0, 1.0], dt, false);
    renderStage();
  }
  requestAnimationFrame(animate);
})(lastFrame);

function updateTelemetryView(tel, nodes = [], topics = []) {
  $('graph-count').textContent = `${nodes.length} / ${topics.length}`;
  $('topics-list').textContent =
    nodes.length || topics.length
      ? `节点: ${nodes.join(', ') || '无'}\n话题: ${topics.join(', ') || '无'}`
      : '暂无活跃节点';

  if (!tel || !tel.position) return;
  droneArmed = !!tel.armed;
  const x = Number(tel.position.x || 0);
  const y = Number(tel.position.y || 0);
  const z = Math.max(0, Number(tel.position.z || 0));
  drone.position.set(y, x, z + 0.12);
  if (Array.isArray(tel.attitude)) {
    drone.rotation.set(-tel.attitude[1], tel.attitude[0], -tel.attitude[2], 'ZYX');
  }
  shadow.position.set(y, x, 0.005);
  shadow.scale.setScalar(1 + z * 0.25);
  shadow.material.opacity = Math.max(0.12, 0.85 - z * 0.16);

  $('height').textContent = z.toFixed(2);
  $('mode').textContent = tel.mode || (droneArmed ? '运行中' : '待命');
  const extra = typeof tel.obstacle_distance === 'number' ? ` · 障碍距离 ${tel.obstacle_distance.toFixed(2)} m` : '';
  $('status').textContent = `${droneArmed ? '已解锁' : '未解锁'} · X ${x.toFixed(1)} / Y ${y.toFixed(1)} m${extra}`;

  trail.push(drone.position.clone());
  if (trail.length > 300) trail.shift();
  if (trailLine) {
    scene.remove(trailLine);
    trailLine.geometry.dispose();
    trailLine.material.dispose();
  }
  if (trail.length > 1) {
    trailLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(trail),
      new THREE.LineBasicMaterial({ color: 0x78addc })
    );
    scene.add(trailLine);
  }

  const elapsed = (performance.now() - startedAt) / 1000;
  samples.push([elapsed, z]);
  samples = samples.filter((q) => q[0] >= elapsed - 60);
  drawPlot();
  renderStage();
}

// =============================================================================
// Light-Theme Multi-Tab xterm.js PTY Terminal
// =============================================================================
const LIGHT_TERM_THEME = {
  background: '#f5f5f7',
  foreground: '#1d1d1f',
  cursor: '#0071e3',
  cursorAccent: '#ffffff',
  selectionBackground: 'rgba(0, 113, 227, 0.18)',
  black: '#1d1d1f',
  red: '#b5382a',
  green: '#1c7c44',
  yellow: '#9a6700',
  blue: '#0066cc',
  magenta: '#8250df',
  cyan: '#0e7490',
  white: '#6e6e73',
  brightBlack: '#6e6e73',
  brightRed: '#cf222e',
  brightGreen: '#1a7f37',
  brightYellow: '#9a6700',
  brightBlue: '#0071e3',
  brightMagenta: '#8250df',
  brightCyan: '#0891b2',
  brightWhite: '#1d1d1f',
};

function closeAllTerminals() {
  for (const t of termTabs) {
    clearInterval(t.pingTimer);
    try { t.ws?.close(); } catch {}
    try { t.term?.dispose(); } catch {}
    t.el?.remove();
  }
  termTabs = [];
  activeTabId = '';
  tabSeq = 0;
  renderTermTabs();
  $('term-placeholder').hidden = false;
}

function renderTermTabs() {
  const bar = $('term-tabs');
  bar.replaceChildren();
  bar.hidden = termTabs.length === 0;
  for (const t of termTabs) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'term-tab' + (t.id === activeTabId ? ' active' : '');
    const s = document.createElement('span');
    s.textContent = t.title;
    b.append(s);
    if (termTabs.length > 1) {
      const x = document.createElement('i');
      x.textContent = '×';
      x.onclick = (ev) => {
        ev.stopPropagation();
        closeTerminalTab(t.id);
      };
      b.append(x);
    }
    b.onclick = () => activateTerminalTab(t.id);
    bar.append(b);
  }
}

function activateTerminalTab(id) {
  activeTabId = id;
  for (const t of termTabs) {
    t.el.style.display = t.id === id ? 'block' : 'none';
  }
  renderTermTabs();
  const active = termTabs.find((x) => x.id === id);
  if (active) {
    setTimeout(() => {
      try {
        active.fitAddon.fit();
        active.term.focus();
      } catch {}
    }, 25);
  }
}

function closeTerminalTab(id) {
  const idx = termTabs.findIndex((x) => x.id === id);
  if (idx < 0) return;
  const [v] = termTabs.splice(idx, 1);
  clearInterval(v.pingTimer);
  try { v.ws?.close(); } catch {}
  try { v.term?.dispose(); } catch {}
  v.el?.remove();
  if (activeTabId === id && termTabs.length) {
    activateTerminalTab(termTabs[Math.max(0, idx - 1)].id);
  } else {
    renderTermTabs();
  }
}

function openTerminalTab() {
  if (!currentSession || termTabs.length >= 4) return;
  const TermCtor = window.Terminal;
  const FitCtor = window.FitAddon?.FitAddon || window.FitAddon;
  if (!TermCtor || !FitCtor) return;

  $('term-placeholder').hidden = true;
  const id = 't-' + (++tabSeq);
  const title = `终端 ${tabSeq}`;
  const el = document.createElement('div');
  el.className = 'ws-term-instance';
  $('term-mount-wrap').append(el);

  const term = new TermCtor({
    cursorBlink: true,
    fontSize: 12,
    lineHeight: 1.35,
    scrollback: 3000,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    theme: LIGHT_TERM_THEME,
  });
  const fitAddon = new FitCtor();
  term.loadAddon(fitAddon);
  term.open(el);
  try { fitAddon.fit(); } catch {}

  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const cols = term.cols || 92;
  const rows = term.rows || 14;
  const ws = new WebSocket(`${proto}//${location.host}/ws/workspaces/${currentSession.session_id}/pty?cols=${cols}&rows=${rows}`);

  ws.onopen = () => {
    try {
      fitAddon.fit();
      ws.send(JSON.stringify({ type: 'resize', cols: term.cols, rows: term.rows }));
    } catch {}
  };
  ws.onmessage = (ev) => {
    try {
      const m = JSON.parse(ev.data);
      if (m.type === 'output' && m.data) term.write(m.data);
    } catch {}
  };
  term.onData((data) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'input', data }));
  });
  term.onResize(({ cols: c, rows: r }) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'resize', cols: c, rows: r }));
  });
  const pingTimer = setInterval(() => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping' }));
  }, 20000);

  termTabs.push({ id, title, el, term, fitAddon, ws, pingTimer });
  activateTerminalTab(id);
}

function sendToTerminal(cmd) {
  const active = termTabs.find((x) => x.id === activeTabId);
  if (!active || active.ws?.readyState !== WebSocket.OPEN) return;
  active.ws.send(JSON.stringify({ type: 'input', data: cmd }));
  active.term.focus();
}

new ResizeObserver(() => {
  const active = termTabs.find((x) => x.id === activeTabId);
  if (active) {
    try { active.fitAddon.fit(); } catch {}
  }
}).observe($('term-mount-wrap'));

// =============================================================================
// Container Files & Lifecycle
// =============================================================================
async function loadTree(preferredFile = '') {
  if (!currentSession) return;
  const data = await api(`/api/workspaces/sessions/${currentSession.session_id}/tree`);
  const files = data.files || [];
  const sel = $('file-select');
  sel.replaceChildren();
  for (const f of files) {
    const o = document.createElement('option');
    o.value = f.path;
    o.textContent = f.path;
    sel.append(o);
  }
  sel.disabled = !files.length;
  const target = preferredFile || currentFile || currentSession.default_file || files[0]?.path || '';
  if (target && files.some((x) => x.path === target)) {
    sel.value = target;
    await openFile(target);
  }
}

async function openFile(path) {
  if (!currentSession || !path) return;
  const d = await api(`/api/workspaces/sessions/${currentSession.session_id}/file?path=${encodeURIComponent(path)}`);
  currentFile = d.path;
  $('file-select').value = currentFile;
  $('code').disabled = false;
  $('code').value = d.content;
  $('save-file').disabled = false;
  setJob(`当前文件: ${currentFile}`);
}

async function saveFile() {
  if (!currentSession || !currentFile) return;
  await api(`/api/workspaces/sessions/${currentSession.session_id}/file`, {
    method: 'PUT',
    body: JSON.stringify({ path: currentFile, content: $('code').value }),
  });
  setJob(`已保存 ${currentFile}`);
}

async function pollStatus() {
  if (!currentSession) return;
  const sid = currentSession.session_id;
  try {
    const st = await api(`/api/workspaces/sessions/${sid}/status`);
    if (!currentSession || currentSession.session_id !== sid) return;
    if (st.alive === false) {
      detachSession('容器已结束');
      return;
    }
    if (st.busy) return;
    const rt = st.runtime || {};
    updateTelemetryView(rt.telemetry, rt.nodes || [], rt.topics || []);
  } catch {}
}

function attachSession(sess, requestedFile = '') {
  currentSession = sess;
  currentFile = '';
  startedAt = performance.now();
  samples = [];
  trail.length = 0;
  drawPlot();
  renderStage();

  $('profile-select').value = sess.profile;
  $('title').textContent = sess.profile === 'px4-sitl' ? 'PX4 容器实验室' : 'ROS 系统实验室';
  $('connection').textContent = '容器已连接';
  $('begin').hidden = true;
  $('end-session').hidden = isEmbedded;
  $('new-file').disabled = false;
  $('reset-ws').disabled = false;
  $('new-tab').disabled = false;
  $('ctrl-c').disabled = false;
  $('clear-term').disabled = false;

  const qbox = $('quick-cmds');
  qbox.replaceChildren();
  for (const item of sess.quick_cmds || []) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = item.label;
    b.onclick = () => sendToTerminal(item.cmd);
    qbox.append(b);
  }

  closeAllTerminals();
  openTerminalTab();
  void loadTree(requestedFile);

  clearInterval(statusTimer);
  void pollStatus();
  statusTimer = setInterval(pollStatus, 1200);
}

function detachSession(msg = '尚未连接容器') {
  clearInterval(statusTimer);
  currentSession = null;
  currentFile = '';
  droneArmed = false;
  closeAllTerminals();
  $('connection').textContent = msg;
  $('begin').hidden = isEmbedded;
  $('end-session').hidden = true;
  $('file-select').disabled = true;
  $('code').disabled = true;
  $('code').value = '';
  $('save-file').disabled = true;
  $('new-file').disabled = true;
  $('reset-ws').disabled = true;
  $('new-tab').disabled = true;
  $('ctrl-c').disabled = true;
  $('clear-term').disabled = true;
  setJob(msg);
}

async function startSession(recreate = false) {
  showError('');
  if (isStaticPages) {
    openComposeModal();
    return;
  }
  if (!currentUser) {
    location.href = '/home?' + new URLSearchParams({ role: 'student', return: location.pathname + location.search });
    return;
  }
  const prof = $('profile-select').value;
  $('begin').disabled = true;
  $('connection').textContent = '正在启动容器…';
  clearInterval(statusTimer);
  if (recreate) currentSession = null;
  try {
    const res = await api('/api/workspaces/sessions', {
      method: 'POST',
      body: JSON.stringify({ profile: prof, recreate }),
    });
    attachSession(res.session, params.get('file') || '');
    if (isEmbedded) {
      parent.postMessage({ type: 'lesson.connected' }, location.origin);
    }
  } catch (e) {
    $('connection').textContent = '未连接';
    showError(e.message);
  } finally {
    $('begin').disabled = false;
  }
}

async function openComposeModal() {
  const prof = $('profile-select').value;
  let yml = COMPOSE_FALLBACK[prof] || COMPOSE_FALLBACK['ros-noetic'];
  let filename = `docker-compose.${prof}.yml`;
  if (!isStaticPages) {
    try {
      const pack = await api(`/api/workspaces/compose-pack?profile=${encodeURIComponent(prof)}`);
      yml = pack.compose;
      filename = pack.filename;
    } catch {}
  }
  $('compose-preview').textContent = yml;
  $('copy-compose').onclick = async () => {
    await navigator.clipboard.writeText(yml);
    setJob('环境配置已复制');
  };
  $('dl-compose').onclick = () => {
    const blob = new Blob([yml], { type: 'text/yaml;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('compose-dialog').showModal();
}

// Wire controls
const initProfile = params.get('profile');
if (initProfile && ['ros-noetic', 'px4-sitl'].includes(initProfile)) {
  $('profile-select').value = initProfile;
  $('title').textContent = initProfile === 'px4-sitl' ? 'PX4 容器实验室' : 'ROS 系统实验室';
}

$('profile-select').onchange = () => {
  const p = $('profile-select').value;
  $('title').textContent = p === 'px4-sitl' ? 'PX4 容器实验室' : 'ROS 系统实验室';
  if (currentSession && currentSession.profile !== p) {
    void startSession(true);
  }
};

$('begin').onclick = () => startSession(false);
$('end-session').onclick = async () => {
  if (!currentSession) return;
  const sid = currentSession.session_id;
  clearInterval(statusTimer);
  currentSession = null;
  await api(`/api/workspaces/sessions/${sid}`, { method: 'DELETE' });
  detachSession('已结束并回收容器');
};

$('file-select').onchange = () => openFile($('file-select').value).catch((e) => showError(e.message));
$('save-file').onclick = () => saveFile().catch((e) => showError(e.message));
$('code').addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    void saveFile().catch((err) => showError(err.message));
  } else if (e.key === 'Tab') {
    e.preventDefault();
    const ta = e.target, s = ta.selectionStart, end = ta.selectionEnd;
    ta.value = ta.value.slice(0, s) + '  ' + ta.value.slice(end);
    ta.selectionStart = ta.selectionEnd = s + 2;
  }
});

$('new-file').onclick = async () => {
  if (!currentSession) return;
  const def = currentSession.profile === 'px4-sitl' ? 'px4_ws/task.py' : 'airhust_ws/src/stage1_flight/note.txt';
  const p = prompt('文件路径', def);
  if (!p) return;
  await api(`/api/workspaces/sessions/${currentSession.session_id}/file`, {
    method: 'PUT',
    body: JSON.stringify({ path: p, content: '' }),
  });
  await loadTree(p);
};

$('reset-ws').onclick = async () => {
  if (!currentSession || !confirm('恢复初始文件？')) return;
  await api(`/api/workspaces/sessions/${currentSession.session_id}/reset`, { method: 'POST' });
  await loadTree(currentSession.default_file);
  setJob('已恢复初始文件');
};

$('new-tab').onclick = () => openTerminalTab();
$('ctrl-c').onclick = () => sendToTerminal('\x03');
$('clear-term').onclick = () => termTabs.find((x) => x.id === activeTabId)?.term?.clear();
$('export-compose').onclick = () => openComposeModal();
$('close-compose').onclick = () => $('compose-dialog').close();

addEventListener('message', (e) => {
  if (e.origin === location.origin && e.data?.type === 'lesson.dispose') {
    clearInterval(statusTimer);
    currentSession = null;
    closeAllTerminals();
  }
});

(async () => {
  drawPlot();
  renderStage();
  if (isStaticPages) {
    $('connection').textContent = '静态预览';
    $('begin').textContent = '导出本地环境';
    $('begin').onclick = () => openComposeModal();
    const sel = $('file-select');
    sel.replaceChildren();
    for (const k of Object.keys(STATIC_FILES)) {
      const o = document.createElement('option');
      o.value = k;
      o.textContent = k;
      sel.append(o);
    }
    sel.disabled = false;
    const wanted = params.get('file');
    const firstKey = wanted && STATIC_FILES[wanted] ? wanted : Object.keys(STATIC_FILES)[0];
    sel.value = firstKey;
    $('code').value = STATIC_FILES[firstKey];
    sel.onchange = () => ($('code').value = STATIC_FILES[sel.value] || '');
    $('term-placeholder').textContent = '静态站点提供源码预览与本地 docker-compose 导出';
    if (isEmbedded) {
      parent.postMessage({ type: 'lesson.connected' }, location.origin);
    }
    return;
  }

  const [me, ov] = await Promise.all([api('/api/auth/me'), api('/api/workspaces/overview')]);
  currentUser = me.user;
  const passedSid = params.get('sid');
  const existing = passedSid
    ? ov.active_sessions?.find((s) => s.session_id === passedSid) || ov.active_sessions?.[0]
    : ov.active_sessions?.[0];
  if (existing) {
    attachSession(existing, params.get('file') || '');
  } else if (isEmbedded && currentUser) {
    await startSession(false);
  }
})().catch((e) => showError(e.message));
