import * as THREE from '../three.module.min.js';
import { createContactShadow, createStudioEnvironment } from '../flight/quadrotor-model.mjs';
import { buildUavVariant } from '../flight/uav-variants.mjs';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const isEmbedded = params.get('embed') === '1';
const isStaticPages = location.hostname.endsWith('github.io') || location.protocol === 'file:';

if (isEmbedded) document.body.classList.add('embedded');
if (isStaticPages) $('back-sim').href = './index.html';

let worlds = [];
let robots = [];
let activeWorld = null;
let activeRobot = null;
let currentUser = null;
let currentSession = null;
let currentFile = '';
let fileList = [];
let telemetryWs = null;
let lastTelemetry = null;
let imuMode = 'accel';
const imuHistory = [];

// Terminal tabs
let termTabs = [];
let activeTabId = '';
let tabSeq = 0;

// TF visibility & selection
const visibleTfSet = new Set();
let selectedTfChild = '';

// Static preview sample files (for GitHub Pages static fallback)
const STATIC_CODE_SAMPLES = {
  'catkin_ws/src/uav_offboard_demos/CMakeLists.txt': `cmake_minimum_required(VERSION 3.0.2)\nproject(uav_offboard_demos)\nadd_compile_options(-std=c++17 -O2)\nfind_package(catkin REQUIRED COMPONENTS roscpp rospy std_msgs geometry_msgs sensor_msgs nav_msgs mavros_msgs)\ncatkin_package()\ninclude_directories(\${catkin_INCLUDE_DIRS})\nadd_executable(offboard_hover_node src/offboard_hover_node.cpp)\ntarget_link_libraries(offboard_hover_node \${catkin_LIBRARIES})\nadd_executable(lidar_avoid_node src/lidar_avoid_node.cpp)\ntarget_link_libraries(lidar_avoid_node \${catkin_LIBRARIES})\n`,
  'catkin_ws/src/uav_offboard_demos/src/offboard_hover_node.cpp': `#include <ros/ros.h>\n#include <geometry_msgs/PoseStamped.h>\n#include <mavros_msgs/State.h>\n#include <mavros_msgs/CommandBool.h>\n#include <mavros_msgs/SetMode.h>\n\n// Subscribes /mavros/state & publishes /mavros/setpoint_position/local at 20 Hz\n`,
  'catkin_ws/src/uav_offboard_demos/src/lidar_avoid_node.cpp': `#include <ros/ros.h>\n#include <sensor_msgs/LaserScan.h>\n#include <geometry_msgs/Twist.h>\n\n// Subscribes /scan & /mavros/local_position/odom, publishes /mavros/setpoint_velocity/cmd_vel_unstamped\n`,
  'catkin_ws/src/uav_offboard_demos/scripts/circle_offboard.py': `#!/usr/bin/env python3\nimport math, rospy\nfrom geometry_msgs.msg import PoseStamped\n# Native rospy Offboard circular trajectory on /mavros/setpoint_position/local\n`,
};

function showError(msg) {
  $('error-bar').textContent = msg || '';
  $('error-bar').hidden = !msg;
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
    const e = new Error(b.detail || b.error || `请求失败 (${r.status})`);
    e.status = r.status;
    throw e;
  }
  return b;
}

// =============================================================================
// 1. Main 3D Simulation Stage + Live Onboard First-Person Camera PIP
// =============================================================================
const scene = new THREE.Scene();
scene.background = new THREE.Color('#f5f5f7');
const camera = new THREE.PerspectiveCamera(42, 1, 0.08, 120);
camera.up.set(0, 0, 1);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.outputColorSpace = THREE.SRGBColorSpace;
$('stage').append(renderer.domElement);

scene.environment = createStudioEnvironment(renderer);
scene.add(new THREE.HemisphereLight(0xffffff, 0xd0d7e2, 1.48));
const sun = new THREE.DirectionalLight(0xffffff, 1.5);
sun.position.set(6, -8, 14);
scene.add(sun);

const worldGroup = new THREE.Group();
scene.add(worldGroup);

const droneGroup = new THREE.Group();
droneGroup.visible = false;
scene.add(droneGroup);
const shadow = createContactShadow(0.65);
shadow.visible = false;
scene.add(shadow);

// Live 3D LiDAR point cloud in world coordinates
const lidarGeom = new THREE.BufferGeometry();
const lidarMat = new THREE.PointsMaterial({ color: 0x0071e3, size: 0.09, sizeAttenuation: true });
const lidarCloud = new THREE.Points(lidarGeom, lidarMat);
lidarCloud.visible = false;
scene.add(lidarCloud);

// Onboard virtual camera (rendered into sidebar #cam-pip-canvas)
const onboardCam = new THREE.PerspectiveCamera(78, 320 / 150, 0.12, 45);
onboardCam.up.set(0, 0, 1);
let pipRenderer = null;

let droneModel = null;
let droneArmed = false;
const trail = [];
let trailLine = null;
let camMode = 'orbit', drag = null, yaw = -0.9, pitch = 0.55, distance = 11.5;
let worldCenter = [0, 0];

function applyCamera() {
  if (camMode === 'top') {
    const cx = droneGroup.visible ? droneGroup.position.x : worldCenter[0];
    const cy = droneGroup.visible ? droneGroup.position.y : worldCenter[1];
    camera.position.set(cx, cy - 0.01, Math.max(10, distance * 1.15));
    camera.lookAt(cx, cy, 0);
  } else if (camMode === 'follow' && droneGroup.visible) {
    const p = droneGroup.position;
    camera.position.set(p.x + 3.8 * Math.cos(yaw), p.y + 3.8 * Math.sin(yaw), Math.max(1.2, p.z + 2.0));
    camera.lookAt(p.x, p.y, p.z + 0.1);
  } else {
    const cx = worldCenter[0] * 0.65;
    const cy = worldCenter[1] * 0.65;
    camera.position.set(
      cx + distance * Math.cos(pitch) * Math.cos(yaw),
      cy + distance * Math.cos(pitch) * Math.sin(yaw),
      distance * Math.sin(pitch)
    );
    camera.lookAt(cx, cy, 0.8);
  }
}

function renderOnboardCamera(camCfg) {
  if (!camCfg?.enabled || $('camera-panel').hidden || $('htab-sensors').hidden || document.body.dataset.layout !== 'monitor') return;
  if (!pipRenderer) {
    pipRenderer = new THREE.WebGLRenderer({ canvas: $('cam-pip-canvas'), antialias: true });
    pipRenderer.setPixelRatio(1);
    pipRenderer.setSize(320, 150, false);
    pipRenderer.toneMapping = THREE.ACESFilmicToneMapping;
    pipRenderer.toneMappingExposure = 1.1;
    pipRenderer.outputColorSpace = THREE.SRGBColorSpace;
  }
  const p = droneGroup.position;
  const q = droneGroup.quaternion;
  // In ROS ENU world (X=East, Y=North, Z=Up), droneGroup's forward nose is local +X
  const forward = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
  const up = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
  const down = up.clone().negate();

  if (camCfg.mount === 'down') {
    onboardCam.position.copy(p).addScaledVector(down, 0.08);
    onboardCam.up.copy(forward);
    onboardCam.lookAt(p.clone().addScaledVector(down, 3.0));
  } else {
    onboardCam.position.copy(p).addScaledVector(forward, 0.18).addScaledVector(up, 0.02);
    onboardCam.up.copy(up);
    onboardCam.lookAt(p.clone().addScaledVector(forward, 4.0));
  }

  const prevVis = droneGroup.visible;
  droneGroup.visible = false;
  pipRenderer.render(scene, onboardCam);
  droneGroup.visible = prevVis;
}

function renderStage() {
  applyCamera();
  renderer.render(scene, camera);
}

function resizeStage() {
  const w = $('stage').clientWidth;
  const h = $('stage').clientHeight;
  if (w && h) {
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderStage();
  }
}

new ResizeObserver(resizeStage).observe($('stage'));

renderer.domElement.onpointerdown = (e) => {
  drag = [e.clientX, e.clientY];
  renderer.domElement.setPointerCapture(e.pointerId);
};
renderer.domElement.onpointerup = () => (drag = null);
renderer.domElement.onpointermove = (e) => {
  if (!drag) return;
  yaw -= (e.clientX - drag[0]) * 0.008;
  if (camMode === 'orbit') pitch = Math.max(0.12, Math.min(1.44, pitch + (e.clientY - drag[1]) * 0.008));
  drag = [e.clientX, e.clientY];
  renderStage();
};
renderer.domElement.onwheel = (e) => {
  e.preventDefault();
  distance = Math.max(3.2, Math.min(34, distance + e.deltaY * 0.012));
  renderStage();
};

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
let lastFrame = performance.now();
(function animate(now) {
  const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  if (!reducedMotion && droneModel && droneGroup.visible && droneArmed) {
    droneModel.setRotorSpeeds([1.0, 1.0, 1.0, 1.0], dt, false);
    renderStage();
  }
  requestAnimationFrame(animate);
})(lastFrame);

function buildWorldScene(w) {
  activeWorld = w;
  $('world-title').textContent = w.name;
  worldGroup.clear();

  const span = Math.max(w.size_m[0], w.size_m[1], 18);
  const cx = w.id === 'vision-arena' ? 5.5 : w.id === 'indoor-pillars' ? 4.0 : 0.0;
  worldCenter = [cx, 0];
  distance = w.id === 'vision-arena' ? 14.5 : 11.5;

  const grid = new THREE.GridHelper(span + 6, Math.round(span + 6), 0xcbd2dc, 0xe4e8ef);
  grid.rotation.x = Math.PI / 2;
  grid.position.set(cx, 0, 0);
  worldGroup.add(grid);

  // Subtle world origin ENU axes
  const axLen = 1.2;
  const addAxis = (to, col) => {
    worldGroup.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0.01), to]),
        new THREE.LineBasicMaterial({ color: col })
      )
    );
  };
  addAxis(new THREE.Vector3(axLen, 0, 0.01), 0xe11d48);
  addAxis(new THREE.Vector3(0, axLen, 0.01), 0x16a34a);
  addAxis(new THREE.Vector3(0, 0, axLen), 0x0071e3);

  const matObs = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.52, metalness: 0.1, transparent: true, opacity: 0.55 });
  const matEdge = new THREE.LineBasicMaterial({ color: 0x475569, transparent: true, opacity: 0.65 });

  for (const o of w.obstacles || []) {
    if (o.kind === 'cylinder') {
      const geo = new THREE.CylinderGeometry(o.radius, o.radius, o.height, 24);
      const m = new THREE.Mesh(geo, matObs);
      m.rotation.x = Math.PI / 2;
      m.position.set(o.x, o.y, o.height * 0.5);
      worldGroup.add(m);
    } else {
      const geo = new THREE.BoxGeometry(o.sx, o.sy, o.height);
      const m = new THREE.Mesh(geo, matObs);
      m.position.set(o.x, o.y, o.height * 0.5);
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo), matEdge);
      e.position.copy(m.position);
      worldGroup.add(m, e);
    }
  }

  for (const rg of w.rings || []) {
    const g = new THREE.Group();
    const torus = new THREE.Mesh(
      new THREE.TorusGeometry(rg.radius, 0.055, 14, 36),
      new THREE.MeshStandardMaterial({ color: rg.color || '#0071e3', roughness: 0.35 })
    );
    torus.rotation.y = Math.PI / 2;
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.5 });
    for (const sgn of [-1, 1]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, rg.z, 12), poleMat);
      pole.rotation.x = Math.PI / 2;
      pole.position.set(0, sgn * rg.radius, -rg.z * 0.5);
      g.add(pole);
    }
    g.add(torus);
    g.rotation.z = rg.yaw || 0;
    g.position.set(rg.x, rg.y, rg.z);
    worldGroup.add(g);
  }

  for (const pad of w.landing_pads || []) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(pad.radius * 0.72, pad.radius, 32),
      new THREE.MeshBasicMaterial({ color: pad.id === 'home' ? 0x1d1d1f : 0x0071e3, side: THREE.DoubleSide })
    );
    ring.position.set(pad.x, pad.y, 0.015);
    worldGroup.add(ring);
  }

  renderStage();
}

function mountRobotInStage(robotId, x = 0, y = 0) {
  activeRobot = robots.find((r) => r.id === robotId) || robots[0];
  droneGroup.clear();
  droneModel = buildUavVariant(activeRobot.id, { baseScale: 0.78 });
  // Rotate model -90 deg around Z so quadrotor local +Y (nose) points along ROS ENU +X when yaw = 0
  droneModel.root.rotation.z = -Math.PI * 0.5;
  droneGroup.add(droneModel.root);
  droneGroup.position.set(x, y, 0.12);
  droneGroup.rotation.set(0, 0, 0);
  droneGroup.visible = true;
  shadow.position.set(x, y, 0.008);
  shadow.visible = true;
  clearTrail();
  syncTfVisibility();
  renderStage();
}

function clearTrail() {
  trail.length = 0;
  if (trailLine) {
    scene.remove(trailLine);
    trailLine.geometry.dispose();
    trailLine.material.dispose();
    trailLine = null;
  }
  renderStage();
}

function syncTfVisibility() {
  if (droneModel) {
    droneModel.setVisibleFrames(visibleTfSet);
    renderStage();
  }
}

// =============================================================================
// 2. Live Telemetry, Health, IMU Plot, LiDAR 2D/3D & Dynamic TF Tree
// =============================================================================
function drawImuPlot() {
  const el = $('imu-canvas');
  const c = el.getContext('2d');
  const w = el.width, h = el.height;
  c.clearRect(0, 0, w, h);
  c.fillStyle = '#f5f5f7';
  c.fillRect(0, 0, w, h);

  // Midline
  c.strokeStyle = '#e5e5eb';
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(0, h * 0.5);
  c.lineTo(w, h * 0.5);
  c.stroke();

  if (imuHistory.length < 2) return;
  const colors = ['#e11d48', '#16a34a', '#0071e3'];
  const span = imuMode === 'accel' ? 16 : 3.2;
  const center = imuMode === 'accel' ? 4 : 0;

  for (let axis = 0; axis < 3; axis++) {
    c.strokeStyle = colors[axis];
    c.lineWidth = 1.6;
    c.beginPath();
    imuHistory.forEach((sample, i) => {
      const vals = imuMode === 'accel' ? sample.accel : sample.gyro;
      const x = (i / Math.max(1, imuHistory.length - 1)) * w;
      const y = h * 0.5 - ((vals[axis] - center) / span) * (h * 0.84);
      if (i) c.lineTo(x, Math.max(3, Math.min(h - 3, y)));
      else c.moveTo(x, Math.max(3, Math.min(h - 3, y)));
    });
    c.stroke();
  }
}

function drawLidar2d(points, minDist) {
  const el = $('lidar-canvas');
  const c = el.getContext('2d');
  const w = el.width, h = el.height;
  const cx = w * 0.5, cy = h * 0.5;
  const scale = Math.min(w, h) * 0.056; // 8m radius

  c.clearRect(0, 0, w, h);
  c.fillStyle = '#f5f5f7';
  c.fillRect(0, 0, w, h);

  c.strokeStyle = '#dfe3ea';
  c.lineWidth = 1;
  for (const r of [2, 4, 6]) {
    c.beginPath();
    c.arc(cx, cy, r * scale, 0, Math.PI * 2);
    c.stroke();
  }
  c.fillStyle = '#1d1d1f';
  c.beginPath();
  c.arc(cx, cy, 3.2, 0, Math.PI * 2);
  c.fill();

  c.fillStyle = '#0071e3';
  for (const p of points || []) {
    const px = cx + p[0] * scale;
    const py = cy - p[1] * scale;
    c.fillRect(px - 1.5, py - 1.5, 3, 3);
  }
  $('lidar-min-dist').textContent = `最近 ${Number(minDist || 10).toFixed(2)} m`;
}

function renderTfTree(tfList) {
  const box = $('tf-tree');
  if (!tfList || !tfList.length) return;
  const existingRows = box.querySelectorAll('.tf-row');
  if (existingRows.length !== tfList.length) {
    box.replaceChildren();
    for (const f of tfList) {
      const depth = f.child === 'odom' ? 0 : f.child === 'base_link' ? 1 : f.parent === 'camera_link' ? 3 : 2;
      const row = document.createElement('div');
      row.className = 'tf-row';
      row.dataset.child = f.child;
      row.style.paddingLeft = `${7 + depth * 12}px`;

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = visibleTfSet.has(f.child);
      cb.onclick = (e) => {
        e.stopPropagation();
        if (cb.checked) visibleTfSet.add(f.child);
        else visibleTfSet.delete(f.child);
        syncTfVisibility();
      };

      const name = document.createElement('span');
      name.textContent = `${f.parent} → ${f.child}`;
      const hz = document.createElement('span');
      hz.className = 'hz';
      hz.textContent = f.static ? 'static' : `${f.hz} Hz`;

      row.append(cb, name, hz);
      row.onclick = () => {
        selectedTfChild = f.child;
        box.querySelectorAll('.tf-row').forEach((r) => r.classList.toggle('selected', r.dataset.child === selectedTfChild));
        updateTfDetail(tfList);
      };
      box.append(row);
    }
  }
  updateTfDetail(tfList);
}

function updateTfDetail(tfList) {
  const f = tfList.find((x) => x.child === selectedTfChild) || tfList.find((x) => x.child === 'base_link') || tfList[0];
  if (!f) return;
  $('tf-detail').textContent =
    `${f.parent} → ${f.child} (${f.static ? 'static' : `${f.hz} Hz`})\n` +
    `xyz:  [${f.xyz.map((v) => Number(v).toFixed(3)).join(', ')}] m\n` +
    `rpy:  [${f.rpy.map((v) => Number(v).toFixed(3)).join(', ')}] rad\n` +
    `quat: [${(f.quat || [0, 0, 0, 1]).map((v) => Number(v).toFixed(4)).join(', ')}]`;
}

function renderRosTopics(rosData) {
  if (!rosData) return;
  const nodes = rosData.nodes || [];
  const topics = rosData.topics || [];
  $('ros-nodes').textContent = `节点 (${nodes.length})：${nodes.join(', ') || '启动中'}`;
  const box = $('ros-topics');
  box.replaceChildren();
  for (const t of topics) {
    const row = document.createElement('div');
    row.className = 'topic-row';
    const name = document.createElement('span');
    name.textContent = t.name;
    const cnt = document.createElement('small');
    cnt.textContent = `pub ${t.pubs} / sub ${t.subs}`;
    row.append(name, cnt);
    box.append(row);
  }
}

function applyTelemetry(t) {
  lastTelemetry = t;
  const h = t.health || {};
  const p = t.pose || { x: 0, y: 0, z: 0 };
  const v = t.velocity || { x: 0, y: 0, z: 0 };
  const att = t.attitude || { roll: 0, pitch: 0, yaw: 0 };

  droneArmed = !!h.armed;
  if (droneGroup.visible) {
    droneGroup.position.set(p.x, p.y, Math.max(0.12, p.z + 0.12));
    droneGroup.rotation.set(att.roll, att.pitch, att.yaw, 'ZYX');
    shadow.position.set(p.x, p.y, 0.008);
    shadow.scale.setScalar(1 + Math.max(0, p.z) * 0.22);
    shadow.material.opacity = Math.max(0.14, 0.82 - Math.max(0, p.z) * 0.15);

    if (trail.length === 0 || trail[trail.length - 1].distanceTo(droneGroup.position) > 0.04) {
      trail.push(droneGroup.position.clone());
      if (trail.length > 450) trail.shift();
      if (trailLine) {
        scene.remove(trailLine);
        trailLine.geometry.dispose();
        trailLine.material.dispose();
      }
      trailLine = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(trail),
        new THREE.LineBasicMaterial({ color: 0x0071e3 })
      );
      scene.add(trailLine);
    }
  }

  // HUD
  $('hud-bottom').hidden = false;
  $('hud-pos').textContent = `${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}`;
  $('hud-vel').textContent = Math.hypot(v.x, v.y, v.z).toFixed(2);
  $('hud-mode').textContent = h.mode || '—';
  $('hud-time').textContent = Number(t.sim_time || 0).toFixed(1);
  $('hud-left').textContent = `${activeRobot?.name || t.robot_id} · ${h.armed ? '已解锁' : '待命'} · ${h.mode || 'INIT'}`;

  // Health Panel
  $('h-conn').textContent = h.connected ? '在线' : '等待飞控';
  $('h-conn').className = h.connected ? 'ok' : 'warn';
  $('h-ekf').textContent = h.ekf_ok ? '已收敛' : '初始化中';
  $('h-ekf').className = h.ekf_ok ? 'ok' : 'warn';
  $('h-hb').textContent = `${Number(h.hb_hz || 0).toFixed(1)} Hz`;
  $('h-arm').textContent = h.armed ? '已解锁' : '未解锁';
  $('h-mode').textContent = h.mode || '—';
  $('h-batt').textContent = `${Number(h.battery_v || 0).toFixed(2)} V (${h.battery_pct ?? 100}%)`;

  const motors = h.motors || [0, 0, 0, 0];
  document.querySelectorAll('#motor-bars .m-bar').forEach((bar, i) => {
    const pct = Math.round(Math.max(0, Math.min(1, motors[i] || 0)) * 100);
    bar.querySelector('i').style.width = `${pct}%`;
    bar.querySelector('small').textContent = `${pct}%`;
  });

  // IMU
  if (t.imu) {
    imuHistory.push(t.imu);
    if (imuHistory.length > 80) imuHistory.shift();
    drawImuPlot();
    const a = t.imu.accel || [0, 0, 9.81];
    const g = t.imu.gyro || [0, 0, 0];
    $('imu-readout').textContent =
      imuMode === 'accel'
        ? `ax=${a[0].toFixed(2)}  ay=${a[1].toFixed(2)}  az=${a[2].toFixed(2)} m/s²`
        : `gx=${g[0].toFixed(3)}  gy=${g[1].toFixed(3)}  gz=${g[2].toFixed(3)} rad/s`;
  }

  // LiDAR 3D & 2D
  if (t.lidar?.enabled) {
    $('lidar-panel').hidden = false;
    $('lidar-topic-label').textContent = t.lidar.mode === '3d' ? '/livox/lidar (3D 点云)' : '/scan (2D 激光)';
    drawLidar2d(t.lidar.points, t.lidar.min_dist);
    const pts = t.lidar.points || [];
    if (pts.length) {
      const cy = Math.cos(att.yaw), sy = Math.sin(att.yaw);
      const arr = new Float32Array(pts.length * 3);
      for (let i = 0; i < pts.length; i++) {
        const lx = pts[i][0], ly = pts[i][1], lz = pts[i][2];
        arr[i * 3] = p.x + cy * lx - sy * ly;
        arr[i * 3 + 1] = p.y + sy * lx + cy * ly;
        arr[i * 3 + 2] = Math.max(0.15, p.z + 0.16 + lz);
      }
      lidarGeom.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      lidarGeom.computeBoundingSphere();
      lidarCloud.visible = true;
    }
  } else {
    $('lidar-panel').hidden = true;
    lidarCloud.visible = false;
  }

  // Onboard Camera PIP
  if (t.camera?.enabled) {
    $('camera-panel').hidden = false;
    $('cam-topic-label').textContent = t.camera.mount === 'down' ? '下视定位相机' : '前视机载相机 (/camera/target_pose)';
    $('cam-target-readout').textContent = t.camera.target
      ? `${t.camera.target.label} · ${t.camera.target.dist} m`
      : '视场内无目标';
    renderOnboardCamera(t.camera);
  } else {
    $('camera-panel').hidden = true;
  }

  renderTfTree(t.tf);
  renderRosTopics(t.ros);
  renderStage();
}

function connectTelemetry(sid) {
  if (telemetryWs) {
    try { telemetryWs.close(); } catch {}
    telemetryWs = null;
  }
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  telemetryWs = new WebSocket(`${proto}//${location.host}/ws/workspaces/${sid}/telemetry`);
  telemetryWs.onmessage = (e) => {
    try {
      applyTelemetry(JSON.parse(e.data));
    } catch {}
  };
}

// =============================================================================
// 3. Container File Tree, Code Editor & Light xterm.js PTY Terminal
// =============================================================================
function setSessionControlsEnabled(en) {
  ['save-file-btn', 'new-file-btn', 'reset-ws-btn', 'new-tab-btn', 'ctrl-c-btn', 'clear-term-btn', 'wp-go-btn'].forEach(
    (id) => ($(id).disabled = !en)
  );
  $('code-editor').disabled = !en;
  $('destroy-btn').hidden = !en;
  document.querySelectorAll('[data-manual]').forEach((b) => (b.disabled = !en));
}

function renderFileTree(files) {
  fileList = files || [];
  const tree = $('file-tree');
  tree.replaceChildren();

  // Focus on catkin_ws/ when available so legacy base files don't clutter the UAV workspace
  const hasCatkin = fileList.some((f) => f.path.startsWith('catkin_ws/'));
  const visibleFiles = hasCatkin ? fileList.filter((f) => f.path.startsWith('catkin_ws/')) : fileList;
  const groups = new Map();
  for (const f of visibleFiles) {
    const p = f.path;
    if (p === '.bashrc' || p === '.profile') continue;
    const idx = p.lastIndexOf('/');
    const dir = idx >= 0 ? p.slice(0, idx) : '.';
    if (!groups.has(dir)) groups.set(dir, []);
    groups.get(dir).push(f);
  }

  for (const [dir, list] of groups.entries()) {
    const dh = document.createElement('div');
    dh.className = 'ft-dir';
    dh.textContent = dir.replace(/^catkin_ws\/src\//, '');
    tree.append(dh);

    for (const f of list) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ft-file' + (f.path === currentFile ? ' active' : '');
      btn.dataset.path = f.path;
      btn.textContent = f.path.split('/').pop();
      btn.title = f.path;
      btn.onclick = () => openContainerFile(f.path).catch((e) => showError(e.message));
      tree.append(btn);
    }
  }
}

async function loadFileTree(preferredFile = '') {
  if (!currentSession) return;
  const res = await api(`/api/workspaces/sessions/${currentSession.session_id}/tree`);
  renderFileTree(res.files || []);
  const target =
    (preferredFile && fileList.some((f) => f.path === preferredFile) && preferredFile) ||
    (activeRobot?.default_code_file && fileList.some((f) => f.path === activeRobot.default_code_file) && activeRobot.default_code_file) ||
    fileList.find((f) => f.path.endsWith('.cpp') || f.path.endsWith('.py'))?.path ||
    fileList[0]?.path ||
    '';
  if (target) await openContainerFile(target);
}

async function openContainerFile(path) {
  if (!currentSession || !path) return;
  const res = await api(`/api/workspaces/sessions/${currentSession.session_id}/file?path=${encodeURIComponent(path)}`);
  currentFile = res.path;
  $('active-file-label').textContent = res.path;
  $('code-editor').value = res.content;
  document.querySelectorAll('.ft-file').forEach((b) => b.classList.toggle('active', b.dataset.path === currentFile));
}

async function saveContainerFile() {
  if (!currentSession || !currentFile) return;
  $('save-file-btn').disabled = true;
  try {
    await api(`/api/workspaces/sessions/${currentSession.session_id}/file`, {
      method: 'PUT',
      body: JSON.stringify({ path: currentFile, content: $('code-editor').value }),
    });
    $('env-status').textContent = `已保存 ${currentFile.split('/').pop()}`;
  } finally {
    $('save-file-btn').disabled = false;
  }
}

function renderQuickCmds(cmds) {
  const bar = $('quick-cmds');
  bar.replaceChildren();
  for (const item of cmds || []) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = item.label;
    b.onclick = () => {
      sendToTerminal(item.cmd);
    };
    bar.append(b);
  }
}

function closeAllTerminals() {
  for (const t of termTabs) {
    try { t.ws?.close(); } catch {}
    try { t.term?.dispose(); } catch {}
    t.el?.remove();
  }
  termTabs = [];
  activeTabId = '';
  $('term-tabs').replaceChildren();
  $('term-placeholder').hidden = false;
}

function renderTermTabs() {
  const box = $('term-tabs');
  box.replaceChildren();
  for (const t of termTabs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'term-tab' + (t.id === activeTabId ? ' active' : '');
    btn.textContent = t.label;
    if (termTabs.length > 1) {
      const x = document.createElement('i');
      x.textContent = '×';
      x.onclick = (e) => {
        e.stopPropagation();
        closeTerminalTab(t.id);
      };
      btn.append(x);
    }
    btn.onclick = () => activateTerminalTab(t.id);
    box.append(btn);
  }
}

function activateTerminalTab(id) {
  activeTabId = id;
  for (const t of termTabs) {
    t.el.hidden = t.id !== id;
  }
  renderTermTabs();
  const active = termTabs.find((x) => x.id === id);
  if (active) {
    requestAnimationFrame(() => {
      try { active.fitAddon.fit(); } catch {}
      active.term.focus();
    });
  }
}

function closeTerminalTab(id) {
  const idx = termTabs.findIndex((x) => x.id === id);
  if (idx < 0) return;
  const [t] = termTabs.splice(idx, 1);
  try { t.ws?.close(); } catch {}
  try { t.term?.dispose(); } catch {}
  t.el?.remove();
  if (activeTabId === id) {
    activeTabId = termTabs[0]?.id || '';
    if (activeTabId) activateTerminalTab(activeTabId);
  }
  renderTermTabs();
}

function openTerminalTab() {
  if (!currentSession || !window.Terminal || !window.FitAddon) return;
  $('term-placeholder').hidden = true;
  const id = `tab-${++tabSeq}`;
  const el = document.createElement('div');
  el.className = 'ws-term-instance';
  $('term-mount-wrap').append(el);

  const term = new window.Terminal({
    cursorBlink: true,
    fontSize: 12,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
    theme: {
      background: '#f5f5f7',
      foreground: '#1d1d1f',
      cursor: '#0071e3',
      selectionBackground: '#0071e330',
      black: '#1d1d1f',
      red: '#dc2626',
      green: '#15803d',
      yellow: '#b45309',
      blue: '#0071e3',
      magenta: '#9333ea',
      cyan: '#0e7490',
      white: '#6e6e73',
    },
  });
  const fitAddon = new window.FitAddon.FitAddon();
  term.loadAddon(fitAddon);
  term.open(el);
  try { fitAddon.fit(); } catch {}

  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(
    `${proto}//${location.host}/ws/workspaces/${currentSession.session_id}/pty?cols=${term.cols || 100}&rows=${term.rows || 14}`
  );
  ws.onmessage = (e) => {
    try {
      const m = JSON.parse(e.data);
      if (m.type === 'output' && m.data) term.write(m.data);
    } catch {}
  };
  term.onData((data) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'input', data }));
  });
  term.onResize(({ cols, rows }) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'resize', cols, rows }));
  });

  const entry = { id, label: `终端 ${tabSeq}`, el, term, fitAddon, ws };
  termTabs.push(entry);
  activateTerminalTab(id);
}

function sendToTerminal(cmd) {
  const t = termTabs.find((x) => x.id === activeTabId);
  if (!t || t.ws.readyState !== WebSocket.OPEN) return;
  t.ws.send(JSON.stringify({ type: 'input', data: cmd }));
  t.term.focus();
}

new ResizeObserver(() => {
  const t = termTabs.find((x) => x.id === activeTabId);
  if (t && document.body.dataset.layout === 'code') {
    try { t.fitAddon.fit(); } catch {}
  }
}).observe($('term-mount-wrap'));

// =============================================================================
// 4. Session Lifecycle: Load Robot -> Sync URL -> Ready
// =============================================================================
async function attachSession(sess, preferredFile = '') {
  currentSession = sess;
  const worldId = sess.world_id || $('world-select').value;
  const robotId = sess.robot_id || $('robot-select').value;
  const w = worlds.find((x) => x.id === worldId) || worlds[0];
  if (w && w.id !== activeWorld?.id) buildWorldScene(w);
  $('world-select').value = w.id;
  $('robot-select').value = robotId;

  const initParts = String(sess.init_pose || '0,0,0').split(',').map(Number);
  mountRobotInStage(robotId, initParts[0] || 0, initParts[1] || 0);

  $('env-status').textContent = `环境就绪 · ${activeRobot?.name || robotId}`;
  $('env-status').className = 'ready';
  $('load-robot-btn').textContent = '重新加载机型';
  $('load-hint').textContent = '容器已运行真实 PX4 v1.17 SITL 与原生 ROS 1，支持页面刷新保持会话。';
  setSessionControlsEnabled(true);
  renderQuickCmds(sess.quick_cmds || []);

  if (!isEmbedded && !isStaticPages) {
    const q = new URLSearchParams({ world: w.id, robot: robotId, session: sess.session_id });
    history.replaceState(null, '', `/sim/workbench?${q.toString()}`);
  }

  connectTelemetry(sess.session_id);
  closeAllTerminals();
  openTerminalTab();
  await loadFileTree(preferredFile);

  if (isEmbedded) {
    parent.postMessage({ type: 'lesson.connected' }, location.origin);
  }
}

async function loadRobotAction(recreate = true) {
  showError('');
  const worldId = $('world-select').value;
  const robotId = $('robot-select').value;
  const sx = Number($('spawn-x').value) || 0;
  const sy = Number($('spawn-y').value) || 0;

  if (isStaticPages) {
    const w = worlds.find((x) => x.id === worldId) || worlds[0];
    buildWorldScene(w);
    mountRobotInStage(robotId, sx, sy);
    $('env-status').textContent = `静态预览 · ${activeRobot?.name || robotId}`;
    $('env-status').className = 'ready';
    $('load-robot-btn').textContent = '切换预览机型';
    // Populate static TF tree & sample files
    renderTfTree(activeRobot.tf_frames.map((f) => ({ ...f, quat: [0, 0, 0, 1] })));
    renderFileTree(Object.keys(STATIC_CODE_SAMPLES).map((p) => ({ path: p, size: STATIC_CODE_SAMPLES[p].length })));
    currentFile = activeRobot.default_code_file && STATIC_CODE_SAMPLES[activeRobot.default_code_file]
      ? activeRobot.default_code_file
      : Object.keys(STATIC_CODE_SAMPLES)[0];
    $('active-file-label').textContent = currentFile;
    $('code-editor').value = STATIC_CODE_SAMPLES[currentFile] || '';
    $('term-placeholder').textContent = '静态站点提供三维环境加载、TF 外参预览、原生源码查看与本地 docker-compose 导出';
    if (isEmbedded) parent.postMessage({ type: 'lesson.connected' }, location.origin);
    return;
  }

  if (!currentUser) {
    const ret = `/sim/workbench?world=${encodeURIComponent(worldId)}&robot=${encodeURIComponent(robotId)}&autoload=1`;
    location.href = `/home?role=student&return=${encodeURIComponent(ret)}`;
    return;
  }

  $('load-robot-btn').disabled = true;
  $('env-status').textContent = '正在启动 PX4 + ROS 1 容器…';
  $('env-status').className = '';
  try {
    const res = await api('/api/workspaces/sessions', {
      method: 'POST',
      body: JSON.stringify({
        profile: 'uav-sim',
        world_id: worldId,
        robot_id: robotId,
        init_pose: `${sx},${sy},0`,
        recreate,
      }),
    });
    await attachSession(res.session, params.get('file') || '');
  } catch (e) {
    $('env-status').textContent = '启动失败';
    showError(e.message);
  } finally {
    $('load-robot-btn').disabled = false;
  }
}

async function destroySession() {
  if (!currentSession) return;
  const sid = currentSession.session_id;
  currentSession = null;
  if (telemetryWs) { try { telemetryWs.close(); } catch {} telemetryWs = null; }
  closeAllTerminals();
  setSessionControlsEnabled(false);
  droneGroup.visible = false;
  shadow.visible = false;
  lidarCloud.visible = false;
  clearTrail();
  $('hud-bottom').hidden = true;
  $('hud-left').textContent = '待加载机器人 · 空场地预览';
  $('env-status').textContent = '已回收容器';
  $('env-status').className = '';
  $('load-robot-btn').textContent = '加载机器人';
  await api(`/api/workspaces/sessions/${sid}`, { method: 'DELETE' }).catch(() => {});
  if (!isEmbedded && !isStaticPages && activeWorld) {
    history.replaceState(null, '', `/sim/workbench?world=${encodeURIComponent(activeWorld.id)}`);
  }
}

// =============================================================================
// 5. Event Wiring & Adaptive Layout Controls
// =============================================================================
function setLayout(mode) {
  document.body.dataset.layout = mode;
  document.querySelectorAll('[data-layout-btn]').forEach((b) => b.classList.toggle('active', b.dataset.layoutBtn === mode));
  requestAnimationFrame(() => {
    resizeStage();
    if (mode === 'code') {
      const t = termTabs.find((x) => x.id === activeTabId);
      if (t) { try { t.fitAddon.fit(); } catch {} }
    }
  });
}

document.querySelectorAll('[data-layout-btn]').forEach((b) => (b.onclick = () => setLayout(b.dataset.layoutBtn)));

document.querySelectorAll('[data-cam]').forEach((b) => {
  b.onclick = () => {
    camMode = b.dataset.cam;
    document.querySelectorAll('[data-cam]').forEach((x) => x.classList.toggle('active', x === b));
    renderStage();
  };
});
$('clear-trail').onclick = clearTrail;

document.querySelectorAll('[data-htab]').forEach((b) => {
  b.onclick = () => {
    const t = b.dataset.htab;
    document.querySelectorAll('[data-htab]').forEach((x) => x.classList.toggle('active', x === b));
    ['health', 'sensors', 'tf', 'topics'].forEach((k) => ($(`htab-${k}`).hidden = k !== t));
  };
});

document.querySelectorAll('[data-imu]').forEach((b) => {
  b.onclick = () => {
    imuMode = b.dataset.imu;
    document.querySelectorAll('[data-imu]').forEach((x) => x.classList.toggle('active', x === b));
    drawImuPlot();
  };
});

$('tf-toggle-all').onclick = () => {
  const frames = (lastTelemetry?.tf || activeRobot?.tf_frames || []).map((x) => x.child);
  const allOn = frames.length > 0 && frames.every((f) => visibleTfSet.has(f));
  visibleTfSet.clear();
  if (!allOn) frames.forEach((f) => visibleTfSet.add(f));
  $('tf-toggle-all').textContent = allOn ? '全显' : '全隐';
  $('tf-tree').querySelectorAll('input[type=checkbox]').forEach((cb) => (cb.checked = !allOn));
  syncTfVisibility();
};

$('world-select').onchange = () => {
  const w = worlds.find((x) => x.id === $('world-select').value);
  if (w) buildWorldScene(w);
};

$('load-robot-btn').onclick = () => loadRobotAction(true);
$('destroy-btn').onclick = () => destroySession();

// Manual QGC/RC buttons
document.querySelectorAll('[data-manual]').forEach((b) => {
  b.onclick = async () => {
    if (!currentSession) return;
    showError('');
    try {
      const action = b.dataset.manual;
      const body = action === 'takeoff' ? { action, altitude: 2.0 } : { action };
      await api(`/api/workspaces/sessions/${currentSession.session_id}/manual`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
    } catch (e) {
      showError(e.message);
    }
  };
});

$('wp-go-btn').onclick = async () => {
  if (!currentSession) return;
  showError('');
  try {
    await api(`/api/workspaces/sessions/${currentSession.session_id}/manual`, {
      method: 'POST',
      body: JSON.stringify({
        action: 'goto',
        x: Number($('wp-x').value) || 0,
        y: Number($('wp-y').value) || 0,
        z: Number($('wp-z').value) || 2.0,
      }),
    });
  } catch (e) {
    showError(e.message);
  }
};

// Code editor events
$('save-file-btn').onclick = () => saveContainerFile().catch((e) => showError(e.message));
$('code-editor').addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    void saveContainerFile().catch((err) => showError(err.message));
  } else if (e.key === 'Tab') {
    e.preventDefault();
    const ta = e.target, s = ta.selectionStart, end = ta.selectionEnd;
    ta.value = ta.value.slice(0, s) + '  ' + ta.value.slice(end);
    ta.selectionStart = ta.selectionEnd = s + 2;
  }
});

$('new-file-btn').onclick = async () => {
  if (!currentSession) return;
  const p = prompt('容器内新文件路径', 'catkin_ws/src/uav_offboard_demos/src/my_node.cpp');
  if (!p) return;
  await api(`/api/workspaces/sessions/${currentSession.session_id}/file`, {
    method: 'PUT',
    body: JSON.stringify({ path: p, content: '' }),
  });
  await loadFileTree(p);
};

$('reset-ws-btn').onclick = async () => {
  if (!currentSession || !confirm('确认恢复 catkin_ws 初始工程源码？')) return;
  await api(`/api/workspaces/sessions/${currentSession.session_id}/reset`, { method: 'POST' });
  await loadFileTree(activeRobot?.default_code_file || '');
};

$('new-tab-btn').onclick = () => openTerminalTab();
$('ctrl-c-btn').onclick = () => sendToTerminal('\x03');
$('clear-term-btn').onclick = () => termTabs.find((x) => x.id === activeTabId)?.term?.clear();

// Draggable splitter in code mode
let resizing = false;
$('col-resizer').onpointerdown = (e) => {
  resizing = true;
  $('col-resizer').setPointerCapture(e.pointerId);
};
$('col-resizer').onpointerup = () => (resizing = false);
$('col-resizer').onpointermove = (e) => {
  if (!resizing) return;
  const pct = Math.max(28, Math.min(72, (e.clientX / window.innerWidth) * 100));
  $('wb-grid').style.setProperty('--code-w', `${pct.toFixed(1)}%`);
  resizeStage();
};

// Export docker-compose modal
$('export-compose').onclick = async () => {
  const wId = $('world-select').value || 'open-field';
  const rId = $('robot-select').value || 'x500';
  let yml = `services:\n  uav_sim:\n    image: simlab/ws-uav-sim:v1\n    environment:\n      - SIMLAB_WORLD_ID=${wId}\n      - SIMLAB_ROBOT_ID=${rId}\n    read_only: true\n    network_mode: "none"\n    cap_drop: [ALL]\n    tmpfs:\n      - /home/airhust:rw,exec,size=256m,uid=10001,gid=10001\n      - /tmp:rw,exec,size=96m,uid=10001,gid=10001\n`;
  let filename = `docker-compose.${rId}.${wId}.yml`;
  if (!isStaticPages) {
    try {
      const pack = await api(`/api/workspaces/compose-pack?profile=uav-sim&world_id=${encodeURIComponent(wId)}&robot_id=${encodeURIComponent(rId)}`);
      yml = pack.compose;
      filename = pack.filename;
    } catch {}
  }
  $('compose-preview').textContent = yml;
  $('copy-compose').onclick = async () => {
    await navigator.clipboard.writeText(yml);
    $('env-status').textContent = '环境配置已复制';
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
};
$('close-compose').onclick = () => $('compose-dialog').close();

// Course iframe teardown hook
addEventListener('message', (e) => {
  if (e.origin === location.origin && e.data?.type === 'lesson.dispose') {
    if (telemetryWs) { try { telemetryWs.close(); } catch {} telemetryWs = null; }
    closeAllTerminals();
    currentSession = null;
  }
});

// =============================================================================
// 6. Boot Sequence
// =============================================================================
(async () => {
  if (isStaticPages) {
    const data = await fetch('../../data/uav-catalog.json').then((r) => r.json());
    worlds = data.worlds || [];
    robots = data.robots || [];
  } else {
    const [wRes, rRes, me, ov] = await Promise.all([
      api('/api/uav/worlds'),
      api('/api/uav/robots'),
      api('/api/auth/me'),
      api('/api/workspaces/overview'),
    ]);
    worlds = wRes.worlds || [];
    robots = rRes.robots || [];
    currentUser = me.user;
    window.__INIT_SESSIONS__ = ov.active_sessions || [];
  }

  for (const w of worlds) {
    const o = document.createElement('option');
    o.value = w.id;
    o.textContent = w.name;
    $('world-select').append(o);
  }
  for (const r of robots) {
    const o = document.createElement('option');
    o.value = r.id;
    o.textContent = `${r.name} (${r.wheelbase_mm}mm)`;
    $('robot-select').append(o);
  }

  const reqWorld = params.get('world') || 'open-field';
  const initWorld = worlds.find((w) => w.id === reqWorld) || worlds[0];
  $('world-select').value = initWorld.id;
  buildWorldScene(initWorld);

  const reqRobot = params.get('robot') || initWorld.default_robot || 'x500';
  $('robot-select').value = robots.some((r) => r.id === reqRobot) ? reqRobot : robots[0].id;

  if (params.get('layout') === 'code') {
    setLayout('code');
  }

  if (isStaticPages) {
    if (isEmbedded || params.get('autoload') === '1') {
      await loadRobotAction(false);
    }
    return;
  }

  // Re-attach existing container session if URL has ?session=<sid> (survives F5 refresh!)
  const reqSid = params.get('session') || params.get('sid');
  const sessions = window.__INIT_SESSIONS__ || [];
  const match = reqSid ? sessions.find((s) => s.session_id === reqSid) : null;
  if (match) {
    await attachSession(match, params.get('file') || '');
  } else if ((isEmbedded || params.get('autoload') === '1') && currentUser) {
    await loadRobotAction(false);
  }
})().catch((e) => showError(e.message));
