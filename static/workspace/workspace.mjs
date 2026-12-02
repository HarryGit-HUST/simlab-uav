/**
 * SIM LAB Cloud Container Workbench & Remote Space Governance Frontend.
 * Connects to real isolated Linux/ROS/PX4 containers via WebSocket PTY + REST File I/O,
 * renders a live Three.js PBR Digital Twin, and provides full SIM LAB space management.
 */
import * as THREE from '../three.module.min.js';
import { buildQuadrotor, createStudioEnvironment } from '../flight/quadrotor-model.mjs';

const $ = (id) => document.getElementById(id);

const IS_STATIC_SHOWCASE =
  location.hostname.endsWith('github.io') || location.protocol === 'file:';

const LOCAL_COMPOSE_TEMPLATES = {
  'ros-noetic': `# SIM LAB 离线容器实训包 (Ubuntu + ROS 1 Catkin / GDB / C++17)
# 启动命令: docker compose up -d && docker exec -it simlab-local-ros bash -l
services:
  ros_catkin_lab:
    image: simlab/ws-ros-noetic:v1
    container_name: simlab-local-ros
    hostname: ros-noetic
    extra_hosts:
      - "ros-noetic:127.0.0.1"
    read_only: true
    network_mode: "none"
    init: true
    pids_limit: 256
    cpus: 1.5
    mem_limit: 1024m
    security_opt:
      - no-new-privileges:true
    cap_drop:
      - ALL
    tmpfs:
      - /home/airhust:rw,exec,nosuid,nodev,size=256m,uid=10001,gid=10001
      - /tmp:rw,exec,nosuid,nodev,size=96m,uid=10001,gid=10001
`,
  'px4-sitl': `# SIM LAB 离线容器实训包 (Ubuntu 22.04 + PX4 v1.17 SITL + MAVLink)
# 启动命令: docker compose up -d && docker exec -it simlab-local-px4 bash -l
services:
  px4_sitl_lab:
    image: simlab/ws-px4-sitl:v1
    container_name: simlab-local-px4
    hostname: px4-sitl
    extra_hosts:
      - "px4-sitl:127.0.0.1"
    read_only: true
    network_mode: "none"
    init: true
    pids_limit: 256
    cpus: 1.5
    mem_limit: 1024m
    security_opt:
      - no-new-privileges:true
    cap_drop:
      - ALL
    tmpfs:
      - /home/airhust:rw,exec,nosuid,nodev,size=256m,uid=10001,gid=10001
      - /tmp:rw,exec,nosuid,nodev,size=96m,uid=10001,gid=10001
`,
};

const FIXED_CMAKELISTS = `cmake_minimum_required(VERSION 3.0.2)
project(stage1_flight)

find_package(catkin REQUIRED COMPONENTS
  roscpp
  std_msgs
  geometry_msgs
  drone_backend
)

catkin_package(
  CATKIN_DEPENDS roscpp std_msgs geometry_msgs drone_backend
)

include_directories(
  \${catkin_INCLUDE_DIRS}
)

add_executable(flight_node src/flight_node.cpp)
target_link_libraries(flight_node \${catkin_LIBRARIES})
`;

const STATIC_DEMO_FILES = {
  'airhust_ws/src/stage1_flight/CMakeLists.txt': `cmake_minimum_required(VERSION 3.0.2)
project(stage1_flight)

# [第一关排错点 1] 下面 find_package 漏掉了自定义消息包 drone_backend
find_package(catkin REQUIRED COMPONENTS
  roscpp
  std_msgs
  geometry_msgs
)

catkin_package(CATKIN_DEPENDS roscpp std_msgs geometry_msgs drone_backend)
include_directories(\${catkin_INCLUDE_DIRS})
add_executable(flight_node src/flight_node.cpp)

# [第一关排错点 2] 取消下行注释以修复 undefined reference 链接错误：
# target_link_libraries(flight_node \${catkin_LIBRARIES})
`,
  'airhust_ws/src/stage1_flight/src/flight_node.cpp': `#include <ros/ros.h>
#include <std_msgs/Float32.h>
#include <geometry_msgs/PoseStamped.h>
#include <drone_backend/DroneState.h>
// 20Hz Offboard 心跳发布 + <0.50m 前向障碍自动降落闭环节点`,
  'px4_ws/offboard_circle.py': `#!/usr/bin/env python3
# 20Hz MAVLink Offboard 圆周轨迹控制脚本 (UDP 14540)
from pymavlink import mavutil
`,
};

let currentUser = null;
let canManageGlobal = false;
let currentSession = null;
let currentFile = '';
let editorDirty = false;
let latestInventory = null;
let statusTimer = 0;

// Multi-tab PTY state
let termTabs = [];
let activeTabId = '';
let tabSeq = 0;

// Digital Twin live target state
const twinTarget = {
  profile: 'ros-noetic',
  armed: false,
  mode: 'STANDBY',
  x: 0,
  y: 0,
  z: 0,
  roll: 0,
  pitch: 0,
  yaw: 0,
  obsDist: 2.6,
  wallX: 2.6,
};

let toastTimer = 0;
function showToast(msg, isError = false) {
  const el = $('ws-toast');
  el.textContent = msg;
  el.classList.toggle('error', isError);
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    el.hidden = true;
  }, 4200);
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
  let data = null;
  try {
    data = await r.json();
  } catch {}
  if (!r.ok) {
    const msg = (data && (data.error || data.detail || data.message)) || `请求失败 (${r.status})`;
    const err = new Error(msg);
    err.status = r.status;
    throw err;
  }
  return data;
}

// =============================================================================
// 1. Three.js 3D Digital Twin Stage
// =============================================================================
function initDigitalTwin() {
  const wrap = $('twin-canvas-wrap');
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  wrap.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf3f6fb);
  scene.environment = createStudioEnvironment(renderer);

  const camera = new THREE.PerspectiveCamera(42, 1.4, 0.1, 80);
  camera.position.set(-2.2, 2.25, 3.6);
  camera.lookAt(0.9, 0.75, 0);

  const amb = new THREE.AmbientLight(0xffffff, 0.75);
  const dir = new THREE.DirectionalLight(0xffffff, 1.35);
  dir.position.set(4, 7, 5);
  scene.add(amb, dir);

  const grid = new THREE.GridHelper(10, 20, 0x94a3b8, 0xdbe3ef);
  scene.add(grid);

  // Takeoff H-pad
  const pad = new THREE.Mesh(
    new THREE.CylinderGeometry(0.42, 0.42, 0.015, 32),
    new THREE.MeshStandardMaterial({ color: 0x0f62fe, roughness: 0.45 })
  );
  pad.position.set(0, 0.008, 0);
  scene.add(pad);

  // Stage 1 Obstacle Wall at x = 2.6m
  const wallGroup = new THREE.Group();
  const wallMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 2.1, 2.4),
    new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.55, transparent: true, opacity: 0.86 })
  );
  wallMesh.position.set(2.6, 1.05, 0);
  wallGroup.add(wallMesh);

  // Stop threshold line at 2.1m (0.50m in front of wall)
  const stopLine = new THREE.Mesh(
    new THREE.BoxGeometry(0.04, 0.012, 2.4),
    new THREE.MeshBasicMaterial({ color: 0xdc2626 })
  );
  stopLine.position.set(2.1, 0.01, 0);
  wallGroup.add(stopLine);
  scene.add(wallGroup);

  // PX4 Circle reference ring (r = 1.8m at y=2.0m height)
  const px4Ring = new THREE.Mesh(
    new THREE.TorusGeometry(1.8, 0.022, 12, 64),
    new THREE.MeshBasicMaterial({ color: 0x0284c7, transparent: true, opacity: 0.65 })
  );
  px4Ring.rotation.x = Math.PI / 2;
  px4Ring.position.set(0, 2.0, 0);
  px4Ring.visible = false;
  scene.add(px4Ring);

  // Rangefinder laser beam (Stage 1)
  const beamGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(1, 0, 0),
  ]);
  const beamMat = new THREE.LineBasicMaterial({ color: 0x06b6d4 });
  const laserLine = new THREE.Line(beamGeo, beamMat);
  scene.add(laserLine);

  // PBR Quadrotor (quadrotor-model is Z-up, +Y forward -> rotate to Three.js Y-up, +X forward)
  const droneCarrier = new THREE.Group();
  const droneAlign = new THREE.Group();
  droneAlign.rotation.x = -Math.PI / 2;
  droneAlign.rotation.z = -Math.PI / 2;
  const quad = buildQuadrotor({ scale: 0.42 });
  droneAlign.add(quad.root);
  droneCarrier.add(droneAlign);
  scene.add(droneCarrier);

  const smooth = { x: 0, y: 0, z: 0 };
  const resize = () => {
    const w = Math.max(200, wrap.clientWidth);
    const h = Math.max(180, wrap.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(wrap);
  resize();

  let lastT = performance.now();
  function animate(now) {
    requestAnimationFrame(animate);
    const dt = Math.min(0.05, Math.max(0.0, (now - lastT) / 1000));
    lastT = now;

    const isPx4 = twinTarget.profile === 'px4-sitl';
    wallGroup.visible = !isPx4;
    px4Ring.visible = isPx4;

    if (IS_STATIC_SHOWCASE && !currentSession) {
      // Gentle showcase demo animation
      const t = now * 0.001;
      twinTarget.armed = true;
      twinTarget.z = 1.35 + 0.15 * Math.sin(t * 1.6);
      twinTarget.x = isPx4 ? 1.5 * Math.cos(t * 0.7) : 1.05 + 0.85 * Math.sin(t * 0.55);
      twinTarget.y = isPx4 ? 1.5 * Math.sin(t * 0.7) : 0;
      twinTarget.obsDist = Math.max(0.2, 2.6 - twinTarget.x);
      twinTarget.mode = isPx4 ? 'DEMO_OFFBOARD_CIRCLE' : 'DEMO_STAGE1_RANGE';
    }

    const alpha = 1 - Math.exp(-8 * dt);
    smooth.x += (twinTarget.x - smooth.x) * alpha;
    smooth.y += (twinTarget.y - smooth.y) * alpha;
    smooth.z += (twinTarget.z - smooth.z) * alpha;

    // Map world (x forward, y lateral, z altitude) -> Three.js (x, z_alt->y, y_lat->z)
    droneCarrier.position.set(smooth.x, Math.max(0.03, smooth.z), smooth.y);
    droneCarrier.rotation.set(twinTarget.roll * 0.6, -twinTarget.yaw, -twinTarget.pitch * 0.6);

    const spin = twinTarget.armed || smooth.z > 0.08 ? 1.0 : 0.0;
    quad.setRotorSpeeds([spin, spin, spin, spin], dt, false);

    if (!isPx4 && smooth.z > 0.08) {
      laserLine.visible = true;
      const posArr = laserLine.geometry.attributes.position.array;
      posArr[0] = smooth.x + 0.12;
      posArr[1] = smooth.z;
      posArr[2] = smooth.y;
      posArr[3] = twinTarget.wallX;
      posArr[4] = smooth.z;
      posArr[5] = smooth.y;
      laserLine.geometry.attributes.position.needsUpdate = true;
      beamMat.color.setHex(twinTarget.obsDist < 0.52 ? 0xdc2626 : 0x06b6d4);
    } else {
      laserLine.visible = false;
    }

    if (isPx4) {
      camera.position.lerp(new THREE.Vector3(-3.2, 3.1, 3.6), 0.05);
      camera.lookAt(0, 1.4, 0);
    } else {
      camera.position.lerp(new THREE.Vector3(-1.8, 2.05, 3.35), 0.05);
      camera.lookAt(1.2, 0.85, 0);
    }

    renderer.render(scene, camera);
  }
  requestAnimationFrame(animate);
}

// =============================================================================
// 2. Multi-Tab Real xterm.js PTY Manager
// =============================================================================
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
  for (const t of termTabs) {
    const btn = document.createElement('button');
    btn.className = 'ws-term-tab' + (t.id === activeTabId ? ' active' : '');
    const label = document.createElement('span');
    label.textContent = t.title;
    btn.append(label);
    if (termTabs.length > 1) {
      const closeX = document.createElement('i');
      closeX.textContent = '×';
      closeX.title = '关闭此终端标签';
      closeX.onclick = (ev) => {
        ev.stopPropagation();
        closeTerminalTab(t.id);
      };
      btn.append(closeX);
    }
    btn.onclick = () => activateTerminalTab(t.id);
    bar.append(btn);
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
    }, 30);
  }
}

function closeTerminalTab(id) {
  const idx = termTabs.findIndex((x) => x.id === id);
  if (idx < 0) return;
  const [victim] = termTabs.splice(idx, 1);
  clearInterval(victim.pingTimer);
  try { victim.ws?.close(); } catch {}
  try { victim.term?.dispose(); } catch {}
  victim.el?.remove();
  if (activeTabId === id && termTabs.length) {
    activateTerminalTab(termTabs[Math.max(0, idx - 1)].id);
  } else {
    renderTermTabs();
  }
}

function openNewTerminalTab() {
  if (!currentSession) return;
  if (termTabs.length >= 4) {
    showToast('单个容器最多同时开启 4 个终端标签', true);
    return;
  }
  const TermCtor = window.Terminal;
  const FitCtor = window.FitAddon?.FitAddon || window.FitAddon;
  if (!TermCtor || !FitCtor) {
    showToast('xterm.js 终端组件未能加载', true);
    return;
  }

  $('term-placeholder').hidden = true;
  const id = 'tab-' + (++tabSeq);
  const title = `Terminal ${tabSeq}`;
  const el = document.createElement('div');
  el.className = 'ws-term-instance';
  $('term-mount-wrap').append(el);

  const term = new TermCtor({
    cursorBlink: true,
    fontSize: 13,
    lineHeight: 1.28,
    scrollback: 3000,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
    theme: {
      background: '#0d1117',
      foreground: '#e6edf3',
      cursor: '#58a6ff',
      selectionBackground: 'rgba(56,139,253,0.35)',
    },
  });
  const fitAddon = new FitCtor();
  term.loadAddon(fitAddon);
  term.open(el);
  try { fitAddon.fit(); } catch {}

  const cols = term.cols || 96;
  const rows = term.rows || 24;
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${proto}//${location.host}/ws/workspaces/${currentSession.session_id}/pty?cols=${cols}&rows=${rows}`;
  const ws = new WebSocket(wsUrl);

  ws.onopen = () => {
    try {
      fitAddon.fit();
      ws.send(JSON.stringify({ type: 'resize', cols: term.cols, rows: term.rows }));
    } catch {}
  };
  ws.onmessage = (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'output' && msg.data) {
        term.write(msg.data);
      }
    } catch {}
  };
  ws.onclose = () => {
    term.writeln('\r\n\x1b[33m[终端连接已关闭]\x1b[0m');
  };

  term.onData((data) => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'input', data }));
    }
  });
  term.onResize(({ cols: c, rows: r }) => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'resize', cols: c, rows: r }));
    }
  });

  const pingTimer = window.setInterval(() => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'ping' }));
    }
  }, 20000);

  const tabObj = { id, title, el, term, fitAddon, ws, pingTimer };
  termTabs.push(tabObj);
  activateTerminalTab(id);
}

function sendToActiveTerminal(text) {
  const active = termTabs.find((x) => x.id === activeTabId);
  if (!active || active.ws?.readyState !== WebSocket.OPEN) {
    showToast('请先部署容器并等待终端连接就绪', true);
    return;
  }
  active.ws.send(JSON.stringify({ type: 'input', data: text }));
  active.term.focus();
}

// =============================================================================
// 3. Container File Explorer & Editor
// =============================================================================
function renderQuickCmds(cmds = []) {
  const box = $('quick-cmds');
  box.replaceChildren();
  for (const item of cmds) {
    const chip = document.createElement('button');
    chip.className = 'ws-cmd-chip';
    chip.textContent = item.label;
    chip.title = item.cmd.trim();
    chip.onclick = () => sendToActiveTerminal(item.cmd);
    box.append(chip);
  }
}

async function refreshFileTree(autoOpenPath = '') {
  if (!currentSession) return;
  const data = await api(`/api/workspaces/sessions/${currentSession.session_id}/tree`);
  const box = $('file-tree');
  box.replaceChildren();
  const files = data.files || [];
  if (!files.length) {
    box.innerHTML = '<div class="ws-tree-empty">工作区为空</div>';
    return;
  }
  for (const f of files) {
    const btn = document.createElement('button');
    btn.className = 'ws-file-item' + (f.path === currentFile ? ' active' : '');
    btn.dataset.fullpath = f.path;
    btn.title = f.path;
    const nameSpan = document.createElement('span');
    nameSpan.style.overflow = 'hidden';
    nameSpan.style.textOverflow = 'ellipsis';
    nameSpan.style.whiteSpace = 'nowrap';
    nameSpan.textContent = f.path.replace(/^(airhust_ws\/src\/|px4_ws\/)/, '');
    const sizeSmall = document.createElement('small');
    sizeSmall.textContent = f.size > 1024 ? `${(f.size / 1024).toFixed(1)}K` : `${f.size}B`;
    btn.append(nameSpan, sizeSmall);
    btn.onclick = () => openContainerFile(f.path);
    box.append(btn);
  }
  const target = autoOpenPath || currentFile || currentSession.default_file || files[0].path;
  if (target && files.some((x) => x.path === target)) {
    await openContainerFile(target);
  }
}

async function openContainerFile(path) {
  if (IS_STATIC_SHOWCASE && !currentSession) {
    currentFile = path;
    $('predeploy-hero').hidden = true;
    const ed = $('code-editor');
    ed.hidden = false;
    ed.readOnly = true;
    ed.value = STATIC_DEMO_FILES[path] || '';
    $('editor-filepath').textContent = `~/ (静态预览) / ${path}`;
    return;
  }
  if (!currentSession) return;
  const data = await api(`/api/workspaces/sessions/${currentSession.session_id}/file?path=${encodeURIComponent(path)}`);
  currentFile = data.path;
  editorDirty = false;
  $('editor-dirty').hidden = true;
  $('predeploy-hero').hidden = true;
  const ed = $('code-editor');
  ed.hidden = false;
  ed.readOnly = false;
  ed.value = data.content;
  $('editor-filepath').textContent = `/home/airhust/${data.path}`;
  $('btn-save-file').disabled = false;
  document.querySelectorAll('.ws-file-item').forEach((el) => {
    el.classList.toggle('active', (el.dataset.fullpath || el.firstChild?.textContent) === currentFile);
  });
}

async function saveCurrentFile() {
  if (!currentSession || !currentFile) return;
  const content = $('code-editor').value;
  await api(`/api/workspaces/sessions/${currentSession.session_id}/file`, {
    method: 'PUT',
    body: JSON.stringify({ path: currentFile, content }),
  });
  editorDirty = false;
  $('editor-dirty').hidden = true;
  showToast(`已写入容器文件: ${currentFile}`);
}

// =============================================================================
// 4. Live Status Polling & Auto-Grader
// =============================================================================
async function pollContainerStatus() {
  if (!currentSession) return;
  const targetSid = currentSession.session_id;
  try {
    const st = await api(`/api/workspaces/sessions/${targetSid}/status`);
    if (!currentSession || currentSession.session_id !== targetSid) return;
    if (st.alive === false) {
      onContainerStopped('容器会话已结束或被回收');
      return;
    }
    if (st.busy) return;
    $('stat-cpu').textContent = st.stats?.cpu || '0%';
    $('stat-mem').textContent = (st.stats?.memory || '—').split('/')[0].trim();
    $('stat-pids').textContent = st.stats?.pids || '—';
    const ttlMin = Math.ceil((st.session?.ttl_remaining_sec || 0) / 60);
    $('stat-ttl').textContent = `${ttlMin} 分钟`;

    const rt = st.runtime || {};
    const nodes = rt.nodes || [];
    const topics = rt.topics || [];
    $('graph-count').textContent = `${nodes.length} 节点 · ${topics.length} 话题`;
    const gbox = $('ros-graph-box');
    gbox.replaceChildren();
    if (!nodes.length && !topics.length) {
      gbox.innerHTML = '<span class="ws-muted">等待启动节点（如 roslaunch 或 ./start_px4_sitl.sh）…</span>';
    } else {
      for (const n of nodes) {
        const tag = document.createElement('span');
        tag.className = 'ws-topic-tag node';
        tag.textContent = `● ${n}`;
        gbox.append(tag);
      }
      for (const tp of topics) {
        const tag = document.createElement('span');
        tag.className = 'ws-topic-tag';
        tag.textContent = tp;
        gbox.append(tag);
      }
    }

    const tel = rt.telemetry || {};
    twinTarget.profile = currentSession.profile;
    if (tel.position) {
      twinTarget.armed = !!tel.armed;
      twinTarget.mode = tel.mode || 'READY';
      twinTarget.x = Number(tel.position.x || 0);
      twinTarget.y = Number(tel.position.y || 0);
      twinTarget.z = Number(tel.position.z || 0);
      if (Array.isArray(tel.attitude)) {
        [twinTarget.roll, twinTarget.pitch, twinTarget.yaw] = tel.attitude;
      }
      if (typeof tel.obstacle_distance === 'number') {
        twinTarget.obsDist = tel.obstacle_distance;
      }
      if (typeof tel.wall_x === 'number') {
        twinTarget.wallX = tel.wall_x;
      }
      $('hud-mode').textContent = `MODE: ${twinTarget.mode}`;
      $('hud-pos').textContent =
        currentSession.profile === 'px4-sitl'
          ? `X:${twinTarget.x.toFixed(2)} Y:${twinTarget.y.toFixed(2)} Z:${twinTarget.z.toFixed(2)}m`
          : `Z: ${twinTarget.z.toFixed(2)}m · 距墙: ${twinTarget.obsDist.toFixed(2)}m`;
    }
  } catch (err) {
    if (err.status === 404 && currentSession && currentSession.session_id === targetSid) {
      onContainerStopped('容器会话已结束或被回收');
    }
  }
}

function onContainerAttached(sess, requestedFile = '') {
  if (!currentSession || currentSession.session_id !== sess.session_id) {
    currentFile = '';
    editorDirty = false;
  }
  currentSession = sess;
  twinTarget.profile = sess.profile;
  twinTarget.x = 0;
  twinTarget.y = 0;
  twinTarget.z = 0;
  twinTarget.armed = false;
  $('profile-select').value = sess.profile;
  $('explorer-host-tag').textContent = `airhust@${sess.profile}:${sess.workdir}`;
  $('btn-deploy').textContent = '🟢 容器运行中 · 重连终端';
  $('btn-save-snap').disabled = false;
  $('btn-reset').disabled = false;
  $('btn-grade').disabled = false;
  $('btn-destroy').disabled = false;
  $('btn-new-file').disabled = false;
  $('btn-refresh-tree').disabled = false;
  $('btn-new-tab').disabled = false;
  $('btn-ctrl-c').disabled = false;
  $('btn-clear-term').disabled = false;

  const pill = $('container-live-pill');
  pill.textContent = `${sess.container.slice(0, 16)} · 运行中`;
  pill.classList.add('live');

  renderQuickCmds(sess.quick_cmds || []);
  closeAllTerminals();
  openNewTerminalTab();
  void refreshFileTree(requestedFile);

  clearInterval(statusTimer);
  void pollContainerStatus();
  statusTimer = window.setInterval(pollContainerStatus, 1200);
}

function onContainerStopped(reason = '') {
  clearInterval(statusTimer);
  currentSession = null;
  currentFile = '';
  editorDirty = false;
  closeAllTerminals();
  $('btn-deploy').textContent = '🚀 部署真实容器';
  $('btn-save-snap').disabled = true;
  $('btn-reset').disabled = true;
  $('btn-grade').disabled = true;
  $('btn-destroy').disabled = true;
  $('btn-new-file').disabled = true;
  $('btn-refresh-tree').disabled = true;
  $('btn-new-tab').disabled = true;
  $('btn-ctrl-c').disabled = true;
  $('btn-clear-term').disabled = true;
  $('btn-save-file').disabled = true;
  $('code-editor').hidden = true;
  $('predeploy-hero').hidden = false;
  $('file-tree').innerHTML = '<div class="ws-tree-empty">容器已销毁，0 字节残留已确认释放。</div>';
  const pill = $('container-live-pill');
  pill.textContent = '未部署';
  pill.classList.remove('live');
  $('stat-cpu').textContent = '—';
  $('stat-mem').textContent = '—';
  $('stat-pids').textContent = '—';
  $('stat-ttl').textContent = '—';
  if (reason) showToast(reason);
}

// =============================================================================
// 5. Space Governance & Version Isolation Center
// =============================================================================
function renderSpaceInventory(inv) {
  latestInventory = inv;
  if (!inv) {
    $('space-badge-pill').textContent = IS_STATIC_SHOWCASE ? '静态预览' : '离线';
    return;
  }
  const q = inv.quotas;
  const rec = inv.reclaimable;
  const reclaimTotalGiB = ((rec.legacy_images_mb + rec.v1_caches_mb + rec.snapshots_mb) / 1024).toFixed(2);
  $('space-badge-pill').textContent = `${q.simlab_used_gib} / ${q.simlab_budget_gib} GiB`;

  $('space-shield-banner').textContent =
    `🛡️ 共享服务器隔离保护生效中：当前同机其他用户的 ${inv.host.protected_other_containers} 个运行容器与 ${inv.host.protected_other_images} 个镜像处于只读忽略名单，SIM LAB 清理指令仅作用于 simlab/* 资产（当前可安全清理旧缓存约 ${reclaimTotalGiB} GiB）。`;

  $('q-simlab-text').textContent = `${q.simlab_used_gib} / ${q.simlab_budget_gib} GiB`;
  $('q-simlab-bar').style.width = `${Math.min(100, (q.simlab_used_gib / q.simlab_budget_gib) * 100)}%`;
  $('q-host-free').textContent = `宿主机剩余可用磁盘：${inv.host.free_gib} GiB / 总计 ${inv.host.total_gib} GiB`;

  $('q-ws-text').textContent = `${q.workspace_used_mb} MiB / ${q.workspace_budget_gib} GiB`;
  $('q-ws-bar').style.width = `${Math.min(100, (q.workspace_used_gib / q.workspace_budget_gib) * 100)}%`;
  $('q-snap-text').textContent = `学生源码快照缓存：${q.snapshot_used_mb} / ${q.snapshot_quota_mb} MiB · 并发实训容器 ${q.active_workspaces}/${q.max_workspaces}`;

  // 1. Containers
  const cbox = $('inv-containers');
  cbox.replaceChildren();
  if (!inv.containers.length) {
    cbox.innerHTML = '<div class="ws-muted">当前无运行中的 SIM LAB 容器（0 占用）</div>';
  } else {
    for (const c of inv.containers) {
      const row = document.createElement('div');
      row.className = 'ws-inv-row';
      row.innerHTML = `<span><code>${c.name}</code> · <small>${c.image}</small></span><strong>${c.status}</strong>`;
      cbox.append(row);
    }
  }

  // 2. Directories
  const dbox = $('inv-dirs');
  dbox.replaceChildren();
  for (const d of inv.directories) {
    const row = document.createElement('div');
    row.className = 'ws-inv-row';
    row.innerHTML = `<span>${d.name}</span><strong>${d.mb} MiB</strong>`;
    dbox.append(row);
  }

  // 3. Images
  const ibox = $('inv-images');
  const catLabel = {
    workspace: ['容器实训镜像', 'ws-cat-workspace'],
    'flight-active': ['现役飞控镜像', 'ws-cat-flight-active'],
    legacy: ['历史旧版 (可清理)', 'ws-cat-legacy'],
  };
  const rowsHtml = inv.images
    .map((im) => {
      const [lbl, cls] = catLabel[im.category] || ['SIM LAB', 'ws-cat-workspace'];
      return `<tr>
        <td><code>${im.ref}</code></td>
        <td><span class="ws-cat-pill ${cls}">${lbl}</span></td>
        <td>${im.virtual_mb} MiB</td>
        <td><strong>${im.unique_est_mb} MiB</strong></td>
        <td>${im.created_since}</td>
      </tr>`;
    })
    .join('');
  ibox.innerHTML = `<table class="ws-inv-table">
    <thead><tr><th>镜像标签 (命名空间隔离)</th><th>用途分类</th><th>虚拟体积</th><th>独占磁盘增量</th><th>创建时间</th></tr></thead>
    <tbody>${rowsHtml || '<tr><td colspan="5">暂无镜像</td></tr>'}</tbody>
  </table>`;

  document.querySelectorAll('[data-cleanup]').forEach((btn) => {
    btn.disabled = !canManageGlobal;
    if (!canManageGlobal) {
      btn.title = '请先使用管理员或教师账号登录以执行全局清理';
    } else {
      btn.title = '';
    }
  });
}

async function refreshOverview(force = false, requestedFile = '') {
  if (IS_STATIC_SHOWCASE) {
    $('static-showcase-banner').hidden = false;
    document.body.classList.add('has-banner');
    $('nav-home').href = '../../index.html';
    $('nav-courses').href = '../courses.html?course=uav-zero-to-mission';
    $('user-pill').textContent = '公开预览模式';
    $('space-badge-pill').textContent = '架构预览';
    const box = $('file-tree');
    box.replaceChildren();
    for (const p of Object.keys(STATIC_DEMO_FILES)) {
      const b = document.createElement('button');
      b.className = 'ws-file-item';
      b.textContent = p;
      b.onclick = () => openContainerFile(p);
      box.append(b);
    }
    return;
  }

  const [auth, ov] = await Promise.all([
    api('/api/auth/me'),
    api(`/api/workspaces/overview${force ? '?refresh=true' : ''}`),
  ]);
  currentUser = auth.user;
  canManageGlobal = !!ov.can_manage_global;

  if (currentUser) {
    $('user-pill').textContent = `${currentUser.display_name || currentUser.username || currentUser.name} (${currentUser.role})`;
    $('quick-login-bar').hidden = true;
  } else {
    $('user-pill').textContent = '未登录';
    if (auth.quick_login && auth.quick_login_roles?.length) {
      $('quick-login-bar').hidden = false;
      document.querySelectorAll('[data-qrole]').forEach((btn) => {
        btn.hidden = !auth.quick_login_roles.includes(btn.dataset.qrole);
      });
    }
  }

  renderSpaceInventory(ov.inventory);

  if (ov.active_sessions?.length && !currentSession) {
    onContainerAttached(ov.active_sessions[0], requestedFile);
  }
}

// =============================================================================
// 6. UI Event Wiring
// =============================================================================
function updateGuideDrawer() {
  const prof = $('profile-select').value;
  const box = $('guide-drawer');
  if (prof === 'px4-sitl') {
    box.innerHTML = `
      <strong>✈️ PX4 v1.17 真实飞控双终端实操指南：</strong><br>
      1️⃣ 点击下方终端快捷按钮 <code>✈️ 启动 PX4 SITL (进入 pxh>)</code>，在原生 <code>pxh&gt;</code> 提示符输入 <code>commander takeoff</code> 或 <code>listener sensor_combined -n 2</code>；<br>
      2️⃣ 点击 <code>＋ 新建终端</code> 打开 <strong>Terminal 2</strong>，点击 <code>🔄 运行 Python Offboard 绕圈</code>，观察右侧三维四旋翼沿蓝色圆环自主飞行！
    `;
  } else {
    box.innerHTML = `
      <strong>🛠️ 第一关「被狗啃的 stage1_flight」真实排错指南：</strong><br>
      1️⃣ 先点下方快捷按钮 <code>🔨 编译 Catkin 工作区</code>，观察真实 GCC 报错 <code>drone_backend/DroneState.h: No such file or directory</code>；<br>
      2️⃣ 在上方编辑器修改 <code>CMakeLists.txt</code>：在 <code>find_package</code> 补上 <code>drone_backend</code>，并取消最后一行 <code>target_link_libraries</code> 注释，按 <code>Ctrl/⌘+S</code> 保存后重新编译！
      <button id="btn-autofix-cmake" class="ws-btn ws-btn-sm" style="margin-left:8px">✨ 一键填入修复版 CMakeLists.txt</button>
    `;
    const fixBtn = $('btn-autofix-cmake');
    if (fixBtn) {
      fixBtn.onclick = async () => {
        if (!currentSession) {
          showToast('请先点击「🚀 部署真实容器」', true);
          return;
        }
        await openContainerFile('airhust_ws/src/stage1_flight/CMakeLists.txt');
        $('code-editor').value = FIXED_CMAKELISTS;
        await saveCurrentFile();
      };
    }
  }
}

async function deploySelectedContainer(requestedFile = '') {
  if (IS_STATIC_SHOWCASE) {
    await openComposeDialog();
    return;
  }
  if (!currentUser) {
    const qbar = $('quick-login-bar');
    if (!qbar.hidden) {
      showToast('请先点击下方一键体验身份登录，再部署专属隔离容器', true);
      return;
    }
    location.href = '/home?' + new URLSearchParams({ role: 'student', return: location.pathname + location.search });
    return;
  }
  const prof = $('profile-select').value;
  const [cpusStr, memStr] = $('quota-select').value.split('|');
  const btn = $('btn-deploy');
  btn.disabled = true;
  btn.textContent = '⏳ 正在拉起隔离容器…';
  const recreate = !!(currentSession && currentSession.profile !== prof);
  const prevSession = currentSession;
  clearInterval(statusTimer);
  if (recreate) currentSession = null;
  try {
    const res = await api('/api/workspaces/sessions', {
      method: 'POST',
      body: JSON.stringify({
        profile: prof,
        cpus: Number(cpusStr),
        memory_mb: Number(memStr),
        recreate,
      }),
    });
    onContainerAttached(res.session, requestedFile);
    showToast(
      res.reused
        ? '已无缝重连您正在运行的实训容器'
        : res.session.restored_snapshot
        ? '隔离容器已就绪，并自动恢复了您上次保存的源码快照！'
        : '隔离容器已启动（--read-only 根分区 + 256MiB 内存工作区）！'
    );
    void refreshOverview(true);
  } catch (err) {
    if (recreate && prevSession) currentSession = prevSession;
    btn.textContent = '🚀 部署真实容器';
    showToast(err.message, true);
  } finally {
    btn.disabled = false;
  }
}

async function openComposeDialog() {
  const prof = $('profile-select').value;
  let yml = LOCAL_COMPOSE_TEMPLATES[prof] || LOCAL_COMPOSE_TEMPLATES['ros-noetic'];
  let filename = `docker-compose.${prof}.yml`;
  if (!IS_STATIC_SHOWCASE) {
    try {
      const pack = await api(`/api/workspaces/compose-pack?profile=${encodeURIComponent(prof)}`);
      yml = pack.compose;
      filename = pack.filename;
    } catch {}
  }
  $('compose-preview').textContent = yml;
  $('btn-copy-compose').onclick = async () => {
    await navigator.clipboard.writeText(yml);
    showToast('docker-compose 配置已复制到剪贴板');
  };
  $('btn-dl-compose').onclick = () => {
    const blob = new Blob([yml], { type: 'text/yaml;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('compose-dialog').showModal();
}

function bindEvents() {
  const params = new URLSearchParams(location.search);
  const initProfile = params.get('profile');
  const initFile = params.get('file') || '';
  if (initProfile && ['ros-noetic', 'px4-sitl'].includes(initProfile)) {
    $('profile-select').value = initProfile;
    twinTarget.profile = initProfile;
  }

  $('profile-select').onchange = () => {
    updateGuideDrawer();
    twinTarget.profile = $('profile-select').value;
  };
  updateGuideDrawer();

  $('btn-deploy').onclick = () => deploySelectedContainer(initFile);
  $('btn-hero-deploy').onclick = () => deploySelectedContainer(initFile);

  $('btn-guide-tip').onclick = () => {
    const g = $('guide-drawer');
    g.hidden = !g.hidden;
  };

  $('code-editor').addEventListener('input', () => {
    editorDirty = true;
    $('editor-dirty').hidden = false;
  });
  $('code-editor').addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      void saveCurrentFile().catch((err) => showToast(err.message, true));
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const ta = e.target;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      ta.value = ta.value.slice(0, start) + '  ' + ta.value.slice(end);
      ta.selectionStart = ta.selectionEnd = start + 2;
    }
  });
  $('btn-save-file').onclick = () => saveCurrentFile().catch((err) => showToast(err.message, true));

  $('btn-refresh-tree').onclick = () => refreshFileTree().catch((err) => showToast(err.message, true));
  $('btn-new-file').onclick = async () => {
    if (!currentSession) return;
    const base = currentSession.profile === 'px4-sitl' ? 'px4_ws/my_script.py' : 'airhust_ws/src/stage1_flight/notes.txt';
    const path = prompt('输入在 /home/airhust 下新建的文件相对路径：', base);
    if (!path) return;
    await api(`/api/workspaces/sessions/${currentSession.session_id}/file`, {
      method: 'PUT',
      body: JSON.stringify({ path, content: '' }),
    });
    await refreshFileTree(path);
  };

  $('btn-new-tab').onclick = () => openNewTerminalTab();
  $('btn-ctrl-c').onclick = () => sendToActiveTerminal('\x03');
  $('btn-clear-term').onclick = () => {
    const active = termTabs.find((x) => x.id === activeTabId);
    active?.term?.clear();
  };

  $('btn-save-snap').onclick = async () => {
    if (!currentSession) return;
    if (editorDirty) await saveCurrentFile();
    const res = await api(`/api/workspaces/sessions/${currentSession.session_id}/snapshot`, { method: 'POST' });
    showToast(`源码快照已保存 (${(res.bytes / 1024).toFixed(1)} KiB)`);
    void refreshOverview(true);
  };

  $('btn-reset').onclick = async () => {
    if (!currentSession) return;
    if (!confirm('确定将当前容器工作区重置为初始模板代码（并清除旧快照）吗？')) return;
    await api(`/api/workspaces/sessions/${currentSession.session_id}/reset`, { method: 'POST' });
    await refreshFileTree(currentSession.default_file);
    showToast('已恢复初始实训工程代码');
  };

  $('btn-grade').onclick = async () => {
    if (!currentSession) return;
    if (editorDirty) await saveCurrentFile();
    const btn = $('btn-grade');
    btn.disabled = true;
    btn.textContent = '⏳ 正在容器内验收…';
    $('grade-score-badge').textContent = '编译与闭环测试中…';
    try {
      const res = await api(`/api/workspaces/sessions/${currentSession.session_id}/grade`, { method: 'POST' });
      $('grade-score-badge').textContent = `${res.score} / 100 分 ${res.passed ? '✅ 通过' : '⚠️ 待完善'}`;
      const cbox = $('grade-checks');
      cbox.replaceChildren();
      for (const ch of res.checks || []) {
        const row = document.createElement('div');
        row.className = 'ws-check-row ' + (ch.passed ? 'pass' : 'fail');
        row.innerHTML = `<strong>${ch.passed ? '✅' : '❌'} ${ch.name}</strong><small>${ch.detail || ''}</small>`;
        cbox.append(row);
      }
      showToast(res.passed ? `恭喜！容器内真实编译与闭环验收满分通过 (${res.score}分)！` : `验收得分 ${res.score}/100，请查看右侧详情排错`, !res.passed);
    } catch (err) {
      $('grade-score-badge').textContent = '验收异常';
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = '✅ 自动验收';
    }
  };

  $('btn-destroy').onclick = async () => {
    if (!currentSession) return;
    const sid = currentSession.session_id;
    clearInterval(statusTimer);
    currentSession = null;
    await api(`/api/workspaces/sessions/${sid}`, { method: 'DELETE' });
    onContainerStopped('已保存源码快照并彻底销毁容器，宿主机残留 0 字节！');
    void refreshOverview(true);
  };

  $('btn-compose').onclick = () => openComposeDialog();
  $('btn-close-compose').onclick = () => $('compose-dialog').close();

  const openSpace = async () => {
    if (!IS_STATIC_SHOWCASE) {
      await refreshOverview(true);
    }
    $('space-dialog').showModal();
  };
  $('btn-space-mgr').onclick = openSpace;
  $('btn-hero-space').onclick = openSpace;
  $('btn-close-space').onclick = () => $('space-dialog').close();
  $('btn-refresh-inv').onclick = () => refreshOverview(true).then(() => showToast('远端空间盘点已刷新'));

  document.querySelectorAll('[data-cleanup]').forEach((btn) => {
    btn.onclick = async () => {
      const action = btn.dataset.cleanup;
      if (action === 'uninstall-workspace-images' && !confirm('确定卸载远端实训容器镜像以释放空间吗？（后续可随时点「重新构建实训镜像」恢复）')) {
        return;
      }
      const fb = $('ops-feedback');
      fb.hidden = false;
      fb.textContent = `⏳ 正在执行远端治理动作: ${action} …`;
      btn.disabled = true;
      try {
        const res = await api('/api/workspaces/ops/cleanup', {
          method: 'POST',
          body: JSON.stringify({ action }),
        });
        fb.textContent = `✅ ${res.detail}`;
        renderSpaceInventory(res.inventory);
        if (['reclaim-workspace-containers', 'reclaim-all-simlab-containers', 'uninstall-workspace-images'].includes(action) && currentSession) {
          onContainerStopped();
        }
      } catch (err) {
        fb.textContent = `❌ ${err.message}`;
      } finally {
        btn.disabled = !canManageGlobal;
      }
    };
  });

  document.querySelectorAll('[data-qrole]').forEach((btn) => {
    btn.onclick = async () => {
      try {
        await api('/api/auth/quick-login', {
          method: 'POST',
          body: JSON.stringify({ role: btn.dataset.qrole }),
        });
        await refreshOverview(true, initFile);
        showToast(`已切换为演示身份: ${btn.dataset.qrole}`);
      } catch (err) {
        showToast(err.message, true);
      }
    };
  });

  new ResizeObserver(() => {
    const active = termTabs.find((x) => x.id === activeTabId);
    if (active) {
      try { active.fitAddon.fit(); } catch {}
    }
  }).observe($('term-mount-wrap'));

  if (params.get('compose') === '1') {
    void openComposeDialog();
  }
}

initDigitalTwin();
bindEvents();
void refreshOverview(false, new URLSearchParams(location.search).get('file') || '').catch((err) =>
  showToast(err.message, true)
);
