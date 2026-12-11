/**
 * Interactive 3D & Vision Teaching Labs for the UR5 Visual Grasping Core Course:
 *   1. mountUr5KinematicsTf      — Ch1: UR5 6-DOF kinematics, joint jogging & TF frame explorer
 *   2. mountUr5CameraCalibration — Ch2: 4-step physical optical modeling (re-exported from ur5-optics-lab.mjs)
 *   3. mountUr5HandEyeTf         — Ch3: 4-step TF2 tree & AX=XB hand-eye lab (re-exported from ur5-handeye-lab.mjs)
 *   4. mountUr5MoveitPlanning    — Ch4: 3-step MoveIt2 Cartesian vs PTP & TCP offset lab (re-exported from ur5-optics-lab.mjs)
 *   5. mountUr5VisualGrasp       — Ch5: Multi-object (3 ArUco IDs) sorting workbench with live CV overlay PIP,
 *                                       tunable MoveIt2/TF2/calibration parameters & real-time q1..q6 joint waveform.
 *
 * Strictly follows SIM LAB's restrained light style (#fff / #f5f5f7 / #0071e3, zero emojis).
 */
import * as THREE from '../three.module.min.js';
import { el, makeSlider, prepCanvas2D, roundRect, createMiniStudio } from './interactive-studio.mjs';
import {
  UR5_DIMS,
  buildUr5Robot,
  solveUr5IK,
  makeTfTriad,
  createArucoTexture,
} from './ur5-model.mjs';

export { mountUr5CameraCalibration, mountUr5MoveitPlanning } from './ur5-optics-lab.mjs';
export { mountUr5HandEyeTf } from './ur5-handeye-lab.mjs';

const DEG = 180 / Math.PI;
const RAD = Math.PI / 180;

function buildWorkbenchTable(scene) {
  const g = new THREE.Group();
  const topMat = new THREE.MeshStandardMaterial({ color: 0xe9ecf2, roughness: 0.72, metalness: 0.05 });
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.52, 1.20, 0.04), topMat);
  top.position.set(0.32, 0, -0.02);
  g.add(top);

  const grid = new THREE.GridHelper(1.4, 14, 0xcbd2dc, 0xdfe4ec);
  grid.rotation.x = Math.PI * 0.5;
  grid.position.set(0.32, 0, 0.001);
  g.add(grid);

  const ped = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.12, 0.014, 32),
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.4 })
  );
  ped.rotation.x = Math.PI * 0.5;
  ped.position.set(0, 0, 0.007);
  g.add(ped);

  scene.add(g);
  return g;
}

function buildArucoBlock(markerId = 582, sideColor = 0x0071e3, size = 0.052) {
  const g = new THREE.Group();
  const sideMat = new THREE.MeshStandardMaterial({ color: sideColor, roughness: 0.36, metalness: 0.14 });
  const topMat = new THREE.MeshStandardMaterial({ map: createArucoTexture(markerId), roughness: 0.45, metalness: 0.02 });
  const mats = [sideMat, sideMat, sideMat, sideMat, topMat, sideMat];
  const cube = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), mats);
  cube.userData.markerId = markerId;
  g.add(cube);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(size * 0.64, size * 0.76, 28),
    new THREE.MeshBasicMaterial({ color: sideColor, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
  );
  ring.position.set(0, 0, -size * 0.5 + 0.003);
  ring.visible = false;
  g.add(ring);

  const triad = makeTfTriad(0.082, 0.0028);
  triad.position.set(0, 0, size * 0.5 + 0.002);
  triad.visible = false;
  g.add(triad);

  return { group: g, cube, ring, triad, size, markerId };
}

function makeButtonRow(items) {
  const row = el('div', 'ib-actions');
  const map = {};
  for (const it of items) {
    const b = el('button', it.primary ? 'ib-pill active' : 'ib-pill', it.label);
    b.type = 'button';
    b.onclick = it.onClick;
    row.append(b);
    if (it.key) map[it.key] = b;
  }
  return { row, map };
}

// =============================================================================
// 1. Chapter 1: UR5 6-DOF Kinematics, Joint Jogging & TF Explorer
// =============================================================================
export function mountUr5KinematicsTf(container) {
  const wrap = el('div', 'ib-root');
  const stageBox = el('div', 'ib-stage');
  stageBox.style.height = '380px';
  const hud = el('div', 'ib-hud', '拖拽旋转视角 · 滚轮缩放 · 调节 6 个关节角观察正运动学与 TF 链');
  stageBox.append(hud);

  const studio = createMiniStudio(stageBox, { yaw: -0.78, pitch: 0.46, distance: 1.85, tx: 0.22, ty: 0.0, tz: 0.28 });
  studio.renderer.domElement.style.cssText = 'width:100%;height:100%;display:block';
  studio.orbit.distance = 1.85;
  buildWorkbenchTable(studio.scene);

  const arm = buildUr5Robot({ withEyeInHandCam: true });
  studio.scene.add(arm.root);

  const visibleTf = new Set(['base_link', 'tool0', 'camera_optical_frame']);
  arm.setVisibleFrames(visibleTf);
  arm.setShowCameraFov(true);

  const readout = el('div', 'ib-metrics');
  const mTcp = el('span', '', '');
  const mReach = el('span', '', '');
  const mChain = el('span', '', 'TF 链：base_link → shoulder → elbow → tool0 → camera_optical_frame');
  readout.append(mTcp, mReach, mChain);

  const presets = {
    home: solveUr5IK(0.42, 0.0, 0.34, 0).joints,
    grasp: solveUr5IK(0.48, 0.14, 0.05, 0.4).joints,
    place: solveUr5IK(0.30, -0.34, 0.14, -0.5).joints,
  };

  let joints = [...presets.home];
  const sliders = [];
  const jointSpecs = [
    ['J1 基座回转 (shoulder_pan)', -170, 170],
    ['J2 肩部俯仰 (shoulder_lift)', -15, 165],
    ['J3 肘部弯曲 (elbow)', -155, -10],
    ['J4 腕部俯仰 (wrist_1)', -180, 30],
    ['J5 腕部摆动 (wrist_2)', -90, 90],
    ['J6 末端偏航 (wrist_3 / tool0)', -180, 180],
  ];

  const sliderGrid = el('div', 'ib-controls');
  sliderGrid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;padding:12px 14px';

  function syncUiFromJoints() {
    arm.setJoints(joints);
    const p = arm.getTcpWorldPosition();
    const reach = Math.hypot(p.x, p.y, p.z - UR5_DIMS.d1);
    mTcp.textContent = `TCP (base_link)：x=${p.x.toFixed(3)} m, y=${p.y.toFixed(3)} m, z=${p.z.toFixed(3)} m`;
    mReach.textContent = `工作半径：${reach.toFixed(3)} m（上限 0.85 m）`;
    sliders.forEach((s, i) => {
      const deg = Math.round(joints[i] * DEG);
      s.input.value = String(deg);
      s.val.textContent = `${deg}°`;
    });
  }

  jointSpecs.forEach(([label, mn, mx], i) => {
    const s = makeSlider(label, mn, mx, 1, Math.round(joints[i] * DEG), (v) => `${v}°`);
    s.input.oninput = () => {
      joints[i] = Number(s.input.value) * RAD;
      syncUiFromJoints();
    };
    sliders.push(s);
    sliderGrid.append(s.row);
  });

  const gripSlider = makeSlider('Robotiq 2F-85 夹爪张开度', 0, 100, 1, 100, (v) => `${v}%`);
  gripSlider.input.oninput = () => {
    const v = Number(gripSlider.input.value);
    gripSlider.val.textContent = `${v}%`;
    arm.setGripper(v / 100);
  };
  sliderGrid.append(gripSlider.row);

  let showFov = true;
  const topBar = makeButtonRow([
    { key: 'home', label: 'Home 观测位', primary: true, onClick: () => { joints = [...presets.home]; setActive('home'); syncUiFromJoints(); } },
    { key: 'grasp', label: '桌面抓取位', onClick: () => { joints = [...presets.grasp]; setActive('grasp'); syncUiFromJoints(); } },
    { key: 'place', label: '侧向放置位', onClick: () => { joints = [...presets.place]; setActive('place'); syncUiFromJoints(); } },
    {
      key: 'tf',
      label: '显示全部 TF 轴',
      onClick: () => {
        const all = ['base_link', 'shoulder_link', 'elbow_link', 'tool0', 'camera_link', 'camera_optical_frame'];
        const isAll = visibleTf.size === all.length;
        visibleTf.clear();
        if (!isAll) all.forEach((k) => visibleTf.add(k));
        else ['base_link', 'tool0', 'camera_optical_frame'].forEach((k) => visibleTf.add(k));
        arm.setVisibleFrames(visibleTf);
        topBar.map.tf.textContent = visibleTf.size === all.length ? '仅显示关键 TF' : '显示全部 TF 轴';
      },
    },
    {
      key: 'fov',
      label: '隐藏相机视锥',
      onClick: () => {
        showFov = !showFov;
        arm.setShowCameraFov(showFov);
        topBar.map.fov.textContent = showFov ? '隐藏相机视锥' : '显示相机视锥';
      },
    },
  ]);
  function setActive(k) {
    ['home', 'grasp', 'place'].forEach((id) => topBar.map[id]?.classList.toggle('active', id === k));
  }

  wrap.append(topBar.row, stageBox, readout, sliderGrid);
  container.append(wrap);
  syncUiFromJoints();

  let raf = 0;
  const loop = () => {
    studio.renderer.render(studio.scene, studio.camera);
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  return () => {
    cancelAnimationFrame(raf);
    studio.dispose();
  };
}

// =============================================================================
// 5. Chapter 5: Multi-Object UR5 Visual Grasping & Diagnostics Workbench
// =============================================================================
const BLOCK_DEFS = [
  { id: 582, name: 'ID 582', zoneName: 'A 区', color: 0x0071e3, hex: '#0071e3', start: [0.49, 0.21, 0.026], yawDeg: 26, place: [0.27, -0.34, 0.026] },
  { id: 583, name: 'ID 583', zoneName: 'B 区', color: 0x16a34a, hex: '#16a34a', start: [0.43, 0.04, 0.026], yawDeg: -38, place: [0.41, -0.34, 0.026] },
  { id: 584, name: 'ID 584', zoneName: 'C 区', color: 0xd97706, hex: '#d97706', start: [0.54, -0.08, 0.026], yawDeg: 48, place: [0.55, -0.34, 0.026] },
];

const PIPELINE_STEPS = [
  '1. Home 观测',
  '2. ArUco PnP',
  '3. TF2 变换',
  '4. 预抓取位',
  '5. 直线下探',
  '6. 夹爪闭合',
  '7. 搬运放置',
];

const JOINT_COLORS = ['#0071e3', '#16a34a', '#d97706', '#7c3aed', '#0891b2', '#dc2626'];

export function mountUr5VisualGrasp(container) {
  const wrap = el('div', 'ib-root');

  // ---- Top action & target selection bar ----
  const topWrap = el('div', '');
  topWrap.style.cssText = 'display:flex;flex-direction:column;background:#fbfbfd;border-bottom:1px solid #ececf0';

  const stageBox = el('div', 'ib-stage');
  stageBox.style.height = '448px';
  const hud = el('div', 'ib-hud', '点击物块切换目标，或点击桌面重新摆放 · 调节下方工程参数可复现抓空与碰撞故障');
  stageBox.append(hud);

  // ---- Live Eye-in-Hand Camera PIP + Real 2D CV Detection Overlay ----
  const pipWrap = el('div', '');
  pipWrap.style.cssText =
    'position:absolute;top:12px;right:12px;width:244px;background:#ffffffef;border:1px solid #e2e5ec;border-radius:12px;padding:7px;backdrop-filter:blur(10px);box-shadow:0 6px 20px #00000012;z-index:4';
  const pipHead = el('div', '');
  pipHead.style.cssText = 'font-size:10.5px;color:#353539;font-weight:600;margin-bottom:5px;display:flex;justify-content:space-between;align-items:center';
  const pipTitle = el('span', '', '末端相机 + ArUco CV 叠层');
  const pipBadge = el('span', '', '畸变已矫正');
  pipBadge.style.cssText = 'font-size:9.5px;font-weight:600;padding:1px 6px;border-radius:999px;background:#dcfce7;color:#15803d';
  pipHead.append(pipTitle, pipBadge);

  const pipViewport = el('div', '');
  pipViewport.style.cssText = 'position:relative;width:230px;height:148px;border-radius:7px;overflow:hidden;background:#e5e7eb';
  const pipCanvas = document.createElement('canvas');
  pipCanvas.width = 230;
  pipCanvas.height = 148;
  pipCanvas.style.cssText = 'width:230px;height:148px;display:block';
  const cvCanvas = document.createElement('canvas');
  cvCanvas.width = 460;
  cvCanvas.height = 296;
  cvCanvas.style.cssText = 'position:absolute;inset:0;width:230px;height:148px;pointer-events:none';
  const cvCtx = cvCanvas.getContext('2d');
  pipViewport.append(pipCanvas, cvCanvas);

  const pipFoot = el('div', '', '等待检测目标…');
  pipFoot.style.cssText = 'margin-top:4px;font:10px/1.4 ui-monospace,SFMono-Regular,monospace;color:#515154';
  pipWrap.append(pipHead, pipViewport, pipFoot);
  stageBox.append(pipWrap);

  // ---- 3D Studio setup ----
  const studio = createMiniStudio(stageBox, { yaw: -0.78, pitch: 0.49, distance: 1.82, tx: 0.30, ty: -0.02, tz: 0.21 });
  studio.renderer.domElement.style.cssText = 'width:100%;height:100%;display:block';
  buildWorkbenchTable(studio.scene);

  const arm = buildUr5Robot({ withEyeInHandCam: true });
  studio.scene.add(arm.root);

  // Create 3 ArUco blocks + 3 color-coded placement pads (Zones A, B, C)
  const items = BLOCK_DEFS.map((def) => {
    const blk = buildArucoBlock(def.id, def.color, 0.052);
    blk.group.position.set(def.start[0], def.start[1], def.start[2]);
    blk.group.rotation.z = def.yawDeg * RAD;
    studio.scene.add(blk.group);

    // Placement ring pad on tabletop
    const pad = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.044, 0.056, 32),
      new THREE.MeshBasicMaterial({ color: def.color, side: THREE.DoubleSide })
    );
    const fill = new THREE.Mesh(
      new THREE.CircleGeometry(0.044, 32),
      new THREE.MeshBasicMaterial({ color: def.color, transparent: true, opacity: 0.12, side: THREE.DoubleSide })
    );
    pad.add(fill, ring);
    pad.position.set(def.place[0], def.place[1], 0.003);
    studio.scene.add(pad);

    return {
      ...def,
      blk,
      pos: new THREE.Vector3(...def.start),
      yaw: def.yawDeg * RAD,
      placePos: new THREE.Vector3(...def.place),
      placed: false,
    };
  });

  // Virtual estimated marker box (shows perceived TF2 target)
  const estGeo = new THREE.BoxGeometry(0.058, 0.058, 0.058);
  const estMarker = new THREE.LineSegments(
    new THREE.EdgesGeometry(estGeo),
    new THREE.LineBasicMaterial({ color: 0xdc2626 })
  );
  estMarker.visible = false;
  studio.scene.add(estMarker);

  // 3D error arrow from estimated grasp center to true block center on failure
  const errArrow = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(), 0.05, 0xdc2626, 0.022, 0.012);
  errArrow.visible = false;
  studio.scene.add(errArrow);

  // Cartesian trajectory trace line
  const tracePts = [];
  let traceLine = null;

  // Eye-in-hand Three.js sub-camera
  const pipCam = new THREE.PerspectiveCamera(58, 230 / 148, 0.03, 5.0);
  const pipRenderer = new THREE.WebGLRenderer({ canvas: pipCanvas, antialias: true });
  pipRenderer.setPixelRatio(1);
  pipRenderer.setSize(230, 148, false);
  pipRenderer.toneMapping = THREE.ACESFilmicToneMapping;
  pipRenderer.toneMappingExposure = 1.1;
  pipRenderer.outputColorSpace = THREE.SRGBColorSpace;

  // ---- Engineering State ----
  const cfg = {
    selectedId: 582,
    tcpZOffset: 0.20, // AGIROS target_pose.position.z += 0.20
    preGraspZ: 0.12,  // AGIROS pre_grasp.position.z += 0.12
    handEyeErrMm: 0,  // Injected ^E T_C residual (mm)
    undistort: true,
    yawAlign: true,
    showTf: true,
    showFov: false,
  };

  const homePose = { x: 0.41, y: 0.04, z: 0.36, yaw: 0.0 };
  let tcpPose = { ...homePose };
  let gripperVal = 1.0;
  let attachedItem = null;
  let activePipelineIdx = 0;

  // Live 6-joint waveform history (last 180 frames)
  const MAX_HIST = 180;
  const jointHistory = [];
  let currentJoints = solveUr5IK(homePose.x, homePose.y, homePose.z, homePose.yaw).joints;

  arm.setJoints(currentJoints);
  arm.setVisibleFrames(['base_link', 'tool0', 'camera_optical_frame']);
  arm.setShowCameraFov(false);

  const getSelectedItem = () => items.find((it) => it.id === cfg.selectedId) || items[0];

  function updateSelectionVisuals() {
    items.forEach((it) => {
      const sel = it.id === cfg.selectedId;
      it.blk.ring.visible = sel && attachedItem !== it;
      it.blk.triad.visible = sel && cfg.showTf;
    });
    const cur = getSelectedItem();
    sYaw.input.value = String(Math.round(cur.yaw * DEG));
    sYaw.val.textContent = `${Math.round(cur.yaw * DEG)}°`;
  }

  // ---- Pipeline Stepper Bar ----
  const stepper = el('div', '');
  stepper.style.cssText =
    'display:flex;flex-wrap:wrap;gap:6px;padding:8px 14px;background:#ffffff;border-top:1px solid #ececf0;border-bottom:1px solid #ececf0;align-items:center';
  const stepNodes = PIPELINE_STEPS.map((txt, idx) => {
    const sp = el('span', '', txt);
    sp.style.cssText =
      'font-size:11px;padding:3px 9px;border-radius:999px;background:#f5f5f7;color:#6e6e73;border:1px solid #e5e5eb;transition:all 150ms ease';
    if (idx === 0) {
      sp.style.background = '#e8f2ff';
      sp.style.color = '#0071e3';
      sp.style.borderColor = '#93c5fd';
      sp.style.fontWeight = '600';
    }
    stepper.append(sp);
    return sp;
  });

  function setPipelineStep(idx, status = 'active') {
    activePipelineIdx = idx;
    stepNodes.forEach((node, i) => {
      if (i < idx) {
        node.style.background = '#dcfce7';
        node.style.color = '#15803d';
        node.style.borderColor = '#bbf7d0';
        node.style.fontWeight = '500';
      } else if (i === idx) {
        if (status === 'error') {
          node.style.background = '#fee2e2';
          node.style.color = '#b91c1c';
          node.style.borderColor = '#fca5a5';
          node.style.fontWeight = '600';
        } else {
          node.style.background = '#e8f2ff';
          node.style.color = '#0071e3';
          node.style.borderColor = '#93c5fd';
          node.style.fontWeight = '600';
        }
      } else {
        node.style.background = '#f5f5f7';
        node.style.color = '#6e6e73';
        node.style.borderColor = '#e5e5eb';
        node.style.fontWeight = '400';
      }
    });
  }

  // ---- Middle Split: Left = Live q1..q6 Waveform Canvas, Right = Diagnostic Console ----
  const telemetrySplit = el('div', '');
  telemetrySplit.style.cssText =
    'display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:1px;background:#ececf0;border-bottom:1px solid #ececf0';

  const waveCard = el('div', '');
  waveCard.style.cssText = 'background:#ffffff;padding:10px 12px';
  const waveTitle = el('div', '', '实时六轴关节角波形 q1..q6 (UR5 解析逆解输出 / °)');
  waveTitle.style.cssText = 'font-size:11px;font-weight:600;color:#1d1d1f;margin-bottom:6px';
  const waveWrap = el('div', '');
  const waveCanvas = document.createElement('canvas');
  waveWrap.append(waveCanvas);
  waveCard.append(waveTitle, waveWrap);

  const logCard = el('div', '');
  logCard.style.cssText = 'background:#f9fafb;padding:10px 12px;display:flex;flex-direction:column';
  const logHead = el('div', '', 'TF2 变换、MoveIt2 规划与抓取诊断日志');
  logHead.style.cssText = 'font-size:11px;font-weight:600;color:#1d1d1f;margin-bottom:6px';
  const logBox = el('pre', '');
  logBox.style.cssText =
    'margin:0;flex:1;min-height:132px;max-height:148px;overflow:auto;font:10.5px/1.55 ui-monospace,SFMono-Regular,monospace;color:#353539;white-space:pre-wrap';
  logCard.append(logHead, logBox);

  telemetrySplit.append(waveCard, logCard);

  const logs = [];
  function logLine(txt) {
    const ts = new Date().toTimeString().slice(0, 8);
    logs.push(`[${ts}] ${txt}`);
    if (logs.length > 16) logs.shift();
    logBox.textContent = logs.join('\n');
    logBox.scrollTop = logBox.scrollHeight;
  }

  // ---- Attach / Detach Helpers ----
  function detachItem(dropToTable = true, cleanYaw = null) {
    if (!attachedItem) return;
    const it = attachedItem;
    attachedItem = null;
    const wp = new THREE.Vector3();
    it.blk.group.getWorldPosition(wp);
    arm.tcpAnchor.remove(it.blk.group);
    studio.scene.add(it.blk.group);
    it.pos.set(wp.x, wp.y, dropToTable ? 0.026 : wp.z);
    it.yaw = cleanYaw !== null ? cleanYaw : 0;
    it.blk.group.position.copy(it.pos);
    it.blk.group.rotation.set(0, 0, it.yaw);
  }

  // Compute where vision + TF2 perceives a given item under current calibration parameters
  function computePerceivedPose(it) {
    // Lens distortion offset when undistort == false (larger near periphery!)
    let distDx = 0, distDy = 0;
    if (!cfg.undistort) {
      const rx = it.pos.x - homePose.x;
      const ry = it.pos.y - homePose.y;
      const r2 = Math.min(0.18, rx * rx + ry * ry + 0.035);
      // Barrel distortion pulls corners inward -> back-projection shifts by ~28-44 mm
      distDx = (rx >= 0 ? 1 : -1) * (0.024 + r2 * 0.16);
      distDy = (ry >= 0 ? -1 : 1) * (0.020 + r2 * 0.14);
    }
    // Hand-eye extrinsic residual (^E T_C translation bias)
    const heM = cfg.handEyeErrMm / 1000;
    const heDx = heM * 0.82;
    const heDy = -heM * 0.57;

    // TCP Z offset delta vs ideal 0.20 m:
    // If student sets tcpZOffset = 0.24 m (+0.04 m too high), robot stops 40 mm above block!
    // If student sets tcpZOffset = 0.16 m (-0.04 m too low), gripper rams 40 mm into table/block!
    const zDelta = cfg.tcpZOffset - 0.20;
    const estZ = 0.026 + zDelta;
    const estYaw = cfg.yawAlign ? it.yaw : 0.0;

    return {
      x: it.pos.x + distDx + heDx,
      y: it.pos.y + distDy + heDy,
      z: estZ,
      yaw: estYaw,
      distMm: Math.hypot(distDx, distDy) * 1000,
      heMm: cfg.handEyeErrMm,
      zDeltaMm: zDelta * 1000,
    };
  }

  function evaluateGrasp(it, est) {
    const tcpPos = arm.getTcpWorldPosition();
    const xyErrMm = Math.hypot(tcpPos.x - it.pos.x, tcpPos.y - it.pos.y) * 1000;
    const zErrMm = est.zDeltaMm;
    const yawDiffDeg = Math.abs((((est.yaw - it.yaw + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) - Math.PI) * DEG;

    if (zErrMm < -22) {
      return {
        ok: false,
        code: 'COLLISION',
        msg: `碰撞报警：TCP Z 偏置仅 ${cfg.tcpZOffset.toFixed(2)} m（比标准 0.20 m 低 ${Math.abs(zErrMm).toFixed(0)} mm），夹爪撞击物块/桌面！`,
        xyErrMm,
        zErrMm,
        yawDiffDeg,
      };
    }
    if (zErrMm > 26) {
      return {
        ok: false,
        code: 'AIR_GRASP',
        msg: `高位空抓：TCP Z 偏置设高至 ${cfg.tcpZOffset.toFixed(2)} m（偏高 +${zErrMm.toFixed(0)} mm），指尖在物块上方空合！`,
        xyErrMm,
        zErrMm,
        yawDiffDeg,
      };
    }
    if (xyErrMm > 22) {
      const reason = !cfg.undistort && cfg.handEyeErrMm > 0
        ? '未去畸变 + 手眼外参残差叠加'
        : !cfg.undistort
          ? '未开启相机畸变矫正'
          : `手眼外参残差 ${cfg.handEyeErrMm} mm 超限`;
      return {
        ok: false,
        code: 'XY_MISS',
        msg: `水平抓偏 (${xyErrMm.toFixed(1)} mm > 22 mm 容差)：${reason}，导致 TF 估计框偏离真实物块！`,
        xyErrMm,
        zErrMm,
        yawDiffDeg,
      };
    }
    if (yawDiffDeg > 22) {
      return {
        ok: false,
        code: 'YAW_CLIP',
        msg: `姿态撞边：未开启偏航对齐，夹爪与物块夹角 ${yawDiffDeg.toFixed(0)}° 过大，指尖顶撞物块棱角！`,
        xyErrMm,
        zErrMm,
        yawDiffDeg,
      };
    }
    return { ok: true, code: 'OK', xyErrMm, zErrMm, yawDiffDeg };
  }

  function showErrorArrow(fromVec, toVec) {
    const dir = toVec.clone().sub(fromVec);
    const len = dir.length();
    if (len < 0.004) {
      errArrow.visible = false;
      return;
    }
    errArrow.position.copy(fromVec);
    errArrow.setDirection(dir.normalize());
    errArrow.setLength(len, Math.min(0.025, len * 0.45), 0.012);
    errArrow.visible = true;
  }

  function clearTrace() {
    tracePts.length = 0;
    if (traceLine) {
      studio.scene.remove(traceLine);
      traceLine.geometry.dispose();
      traceLine.material.dispose();
      traceLine = null;
    }
  }

  function appendTrace(p) {
    if (tracePts.length === 0 || tracePts[tracePts.length - 1].distanceTo(p) > 0.008) {
      tracePts.push(p.clone());
      if (traceLine) {
        studio.scene.remove(traceLine);
        traceLine.geometry.dispose();
        traceLine.material.dispose();
      }
      if (tracePts.length >= 2) {
        traceLine = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(tracePts),
          new THREE.LineBasicMaterial({ color: 0x0071e3 })
        );
        studio.scene.add(traceLine);
      }
    }
  }

  // ---- Motion Queue / State Machine ----
  const plan = {
    running: false,
    stepMode: false,
    pausedForStep: false,
    queue: [],
    idx: 0,
    t: 0,
    fromPose: null,
    fromGrip: 1.0,
    activeItem: null,
    activeEst: null,
    batchIds: [],
  };

  function enqueueGraspForItem(it, isBatchFollow = false) {
    cfg.selectedId = it.id;
    updateSelectionVisuals();
    const est = computePerceivedPose(it);
    plan.activeItem = it;
    plan.activeEst = est;

    estMarker.position.set(est.x, est.y, Math.max(0.026, est.z));
    estMarker.rotation.z = est.yaw;
    estMarker.visible = true;
    errArrow.visible = false;

    const preZ = Math.min(0.38, Math.max(0.08, est.z + cfg.preGraspZ));
    const graspZ = Math.max(0.005, est.z);
    const placePreZ = Math.min(0.36, 0.026 + cfg.preGraspZ);

    const steps = [
      {
        pipe: 0,
        name: `[${it.name}] Home 观测位扫描`,
        pose: { ...homePose },
        grip: 1.0,
        dur: isBatchFollow ? 0.55 : 0.45,
        onEnter: () => {
          logLine(`目标 ${it.name} → 移至 Home 观测位，相机采集 ArUco 图像`);
        },
      },
      {
        pipe: 2,
        name: `[${it.name}] ArUco PnP + TF2 变换求解`,
        pose: { ...homePose },
        grip: 1.0,
        dur: 0.45,
        onEnter: () => {
          logLine(
            `lookupTransform("base_link","aruco_${it.id}") -> (${est.x.toFixed(3)}, ${est.y.toFixed(3)}, ${est.z.toFixed(3)}) yaw=${(est.yaw * DEG).toFixed(0)}° [畸变:${cfg.undistort ? '已矫正' : `+${est.distMm.toFixed(0)}mm`}, 手眼:${est.heMm}mm]`
          );
        },
      },
      {
        pipe: 3,
        name: `[${it.name}] 笛卡尔移至预抓取位 (+${cfg.preGraspZ.toFixed(2)}m)`,
        pose: { x: est.x, y: est.y, z: preZ, yaw: est.yaw },
        grip: 1.0,
        dur: 1.05,
        onEnter: () => {
          logLine(`MoveIt2 computeCartesianPath -> 预抓取位 z=${preZ.toFixed(3)} m (fraction=1.00)`);
        },
      },
      {
        pipe: 4,
        name: `[${it.name}] 竖直直线下探至目标面`,
        pose: { x: est.x, y: est.y, z: graspZ, yaw: est.yaw },
        grip: 1.0,
        dur: 0.85,
      },
      {
        pipe: 5,
        name: `[${it.name}] Robotiq 2F-85 闭合抓取`,
        pose: { x: est.x, y: est.y, z: graspZ, yaw: est.yaw },
        grip: 0.36,
        dur: 0.55,
        onDone: () => {
          const res = evaluateGrasp(it, est);
          if (res.ok) {
            studio.scene.remove(it.blk.group);
            arm.tcpAnchor.add(it.blk.group);
            it.blk.group.position.set(0, 0, 0);
            it.blk.group.rotation.set(0, 0, 0);
            it.blk.ring.visible = false;
            attachedItem = it;
            logLine(`抓取成功：${it.name} 对齐误差 ${res.xyErrMm.toFixed(1)} mm，偏航误差 ${res.yawDiffDeg.toFixed(1)}°`);
          } else {
            setPipelineStep(5, 'error');
            hud.textContent = res.msg;
            logLine(res.msg);
            showErrorArrow(arm.getTcpWorldPosition(), it.pos.clone());
            // Abort remaining carry steps and return safely to Home
            plan.queue = [
              {
                pipe: 5,
                name: '抓取失败：抬升退回观测位',
                pose: { ...homePose },
                grip: 1.0,
                dur: 0.95,
                errHold: true,
              },
            ];
            plan.idx = -1;
            plan.batchIds = [];
          }
        },
      },
      {
        pipe: 6,
        name: `[${it.name}] 竖直安全抬升`,
        pose: { x: est.x, y: est.y, z: preZ + 0.04, yaw: est.yaw },
        grip: 0.36,
        dur: 0.72,
      },
      {
        pipe: 6,
        name: `[${it.name}] 搬运至放置区 ${it.zoneName} 上方`,
        pose: { x: it.placePos.x, y: it.placePos.y, z: placePreZ + 0.04, yaw: 0.0 },
        grip: 0.36,
        dur: 1.15,
      },
      {
        pipe: 6,
        name: `[${it.name}] 垂直下探释放至 ${it.zoneName}`,
        pose: { x: it.placePos.x, y: it.placePos.y, z: 0.032, yaw: 0.0 },
        grip: 0.36,
        dur: 0.70,
      },
      {
        pipe: 6,
        name: `[${it.name}] 张开夹爪释放`,
        pose: { x: it.placePos.x, y: it.placePos.y, z: 0.032, yaw: 0.0 },
        grip: 1.0,
        dur: 0.42,
        onDone: () => {
          if (attachedItem === it) {
            detachItem(true, 0);
            it.placed = true;
            logLine(`${it.name} 已精准放置至 ${it.zoneName} (${it.placePos.x.toFixed(2)}, ${it.placePos.y.toFixed(2)})`);
          }
        },
      },
      {
        pipe: 0,
        name: `[${it.name}] 抬升返回观测位`,
        pose: { ...homePose },
        grip: 1.0,
        dur: 0.85,
      },
    ];

    plan.queue = steps;
    plan.idx = 0;
    plan.t = 0;
    plan.fromPose = { ...tcpPose };
    plan.fromGrip = gripperVal;
    plan.running = true;
    plan.pausedForStep = false;
    setPipelineStep(steps[0].pipe);
    steps[0].onEnter?.();
  }

  function startSingleGrasp(stepMode = false) {
    if (plan.running && stepMode && plan.pausedForStep) {
      plan.pausedForStep = false;
      return;
    }
    detachItem(true);
    clearTrace();
    plan.stepMode = stepMode;
    plan.batchIds = [];
    const target = getSelectedItem();
    enqueueGraspForItem(target, false);
  }

  function startBatchSort() {
    detachItem(true);
    clearTrace();
    plan.stepMode = false;
    const pending = items.filter((it) => !it.placed).map((it) => it.id);
    if (!pending.length) {
      resetAllBlocks();
      plan.batchIds = items.slice(1).map((it) => it.id);
      enqueueGraspForItem(items[0], false);
      return;
    }
    const firstId = pending[0];
    plan.batchIds = pending.slice(1);
    const first = items.find((it) => it.id === firstId);
    enqueueGraspForItem(first, false);
  }

  function resetAllBlocks() {
    plan.running = false;
    plan.pausedForStep = false;
    plan.batchIds = [];
    detachItem(true);
    clearTrace();
    estMarker.visible = false;
    errArrow.visible = false;
    items.forEach((it, idx) => {
      const def = BLOCK_DEFS[idx];
      it.pos.set(def.start[0], def.start[1], def.start[2]);
      it.yaw = def.yawDeg * RAD;
      it.placed = false;
      it.blk.group.position.copy(it.pos);
      it.blk.group.rotation.set(0, 0, it.yaw);
    });
    tcpPose = { ...homePose };
    gripperVal = 1.0;
    setPipelineStep(0);
    updateSelectionVisuals();
    hud.textContent = '已复位全部 3 个 ArUco 目标物块与 UR5 机械臂至观测位';
    logLine('系统已复位：ID 582 / 583 / 584 均回到抓取区待命');
  }

  // ---- Click Raycasting: Select block OR move selected block on tabletop ----
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const tablePlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  studio.orbit.onClick = (e) => {
    if (plan.running) return;
    const rect = studio.renderer.domElement.getBoundingClientRect();
    pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, studio.camera);

    // 1. Check if clicking one of the 3 blocks
    const cubes = items.map((it) => it.blk.cube);
    const cubeHits = raycaster.intersectObjects(cubes, false);
    if (cubeHits.length > 0) {
      const mid = cubeHits[0].object.userData.markerId;
      if (mid) {
        cfg.selectedId = mid;
        updateTargetChips();
        updateSelectionVisuals();
        logLine(`已选中目标物块 ID ${mid}，可点击桌面新位置或调节偏航角`);
        return;
      }
    }

    // 2. Otherwise move selected block to clicked reachable tabletop point
    const hit = new THREE.Vector3();
    if (raycaster.ray.intersectPlane(tablePlane, hit)) {
      const dist = Math.hypot(hit.x, hit.y);
      if (hit.x > 0.22 && hit.x < 0.66 && hit.y > -0.22 && hit.y < 0.40 && dist > 0.25 && dist < 0.68) {
        const it = getSelectedItem();
        it.pos.set(hit.x, hit.y, 0.026);
        it.placed = false;
        it.blk.group.position.copy(it.pos);
        it.blk.group.rotation.set(0, 0, it.yaw);
        estMarker.visible = false;
        errArrow.visible = false;
        logLine(`已移动 ${it.name} 至桌面坐标 (${hit.x.toFixed(3)}, ${hit.y.toFixed(3)}, 0.026) m`);
      }
    }
  };

  // ---- Action Rows ----
  const actionRow = makeButtonRow([
    { key: 'sort', label: '连续分拣全部 3 个目标', primary: true, onClick: () => startBatchSort() },
    { key: 'single', label: '抓取当前选中目标', onClick: () => startSingleGrasp(false) },
    { key: 'step', label: '单步演练', onClick: () => startSingleGrasp(true) },
    { key: 'reset', label: '复位全部物块', onClick: () => resetAllBlocks() },
  ]);

  const targetRow = el('div', 'ib-actions');
  targetRow.style.borderTop = '1px solid #f0f0f4';
  const targetBtns = {};
  for (const it of items) {
    const b = el('button', it.id === cfg.selectedId ? 'ib-pill active' : 'ib-pill', `${it.name} → ${it.zoneName}`);
    b.type = 'button';
    b.onclick = () => {
      if (plan.running) return;
      cfg.selectedId = it.id;
      updateTargetChips();
      updateSelectionVisuals();
    };
    targetBtns[it.id] = b;
    targetRow.append(b);
  }
  function updateTargetChips() {
    items.forEach((it) => targetBtns[it.id].classList.toggle('active', it.id === cfg.selectedId));
  }

  const btnUndist = el('button', 'ib-pill active', '相机畸变矫正：开');
  btnUndist.type = 'button';
  btnUndist.onclick = () => {
    cfg.undistort = !cfg.undistort;
    btnUndist.classList.toggle('active', cfg.undistort);
    btnUndist.textContent = cfg.undistort ? '相机畸变矫正：开' : '相机畸变矫正：关 (桶形畸变)';
    syncPipBadge();
    logLine(cfg.undistort ? '已开启张正友去畸变矫正 (camera_info D 生效)' : '已关闭去畸变：边缘 ArUco 像点将产生桶形偏移');
  };

  const btnYawAlign = el('button', 'ib-pill active', '夹爪偏航对齐：开');
  btnYawAlign.type = 'button';
  btnYawAlign.onclick = () => {
    cfg.yawAlign = !cfg.yawAlign;
    btnYawAlign.classList.toggle('active', cfg.yawAlign);
    btnYawAlign.textContent = cfg.yawAlign ? '夹爪偏航对齐：开' : '夹爪偏航对齐：关 (固定 0°)';
    logLine(cfg.yawAlign ? '已开启 ee_q.setRPY(..., m_yaw) 偏航自动对齐' : '已关闭偏航对齐：旋转物块可能触发指尖撞边');
  };

  const btnFov = el('button', 'ib-pill', '显示相机视锥');
  btnFov.type = 'button';
  btnFov.onclick = () => {
    cfg.showFov = !cfg.showFov;
    arm.setShowCameraFov(cfg.showFov);
    btnFov.classList.toggle('active', cfg.showFov);
  };

  targetRow.append(btnUndist, btnYawAlign, btnFov);
  topWrap.append(actionRow.row, targetRow);

  function syncPipBadge() {
    if (!cfg.undistort) {
      pipBadge.textContent = '未去畸变 · 偏移';
      pipBadge.style.background = '#fee2e2';
      pipBadge.style.color = '#b91c1c';
    } else if (cfg.handEyeErrMm > 0) {
      pipBadge.textContent = `外参残差 +${cfg.handEyeErrMm}mm`;
      pipBadge.style.background = '#fef3c7';
      pipBadge.style.color = '#b45309';
    } else {
      pipBadge.textContent = '内参+手眼精准';
      pipBadge.style.background = '#dcfce7';
      pipBadge.style.color = '#15803d';
    }
  }

  // ---- Tunable Engineering Parameter Sliders ----
  const sliderGrid = el('div', 'ib-controls');
  sliderGrid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(215px,1fr));gap:10px;padding:12px 14px';

  const sTcpZ = makeSlider('TCP Z 偏置补偿 (标准 0.20 m)', 0.14, 0.26, 0.005, cfg.tcpZOffset, (v) => `${Number(v).toFixed(3)} m`);
  const sPreZ = makeSlider('预抓取高度 pre_grasp (+Z)', 0.04, 0.20, 0.01, cfg.preGraspZ, (v) => `+${Number(v).toFixed(2)} m`);
  const sHandEye = makeSlider('手眼外参残差 ^E T_C (mm)', 0, 45, 1, cfg.handEyeErrMm, (v) => `${v} mm`);
  const sYaw = makeSlider('当前物块偏航角 yaw (°)', -85, 85, 1, BLOCK_DEFS[0].yawDeg, (v) => `${v}°`);

  sTcpZ.input.oninput = () => {
    cfg.tcpZOffset = Number(sTcpZ.input.value);
    sTcpZ.val.textContent = sTcpZ.fmt(cfg.tcpZOffset);
  };
  sPreZ.input.oninput = () => {
    cfg.preGraspZ = Number(sPreZ.input.value);
    sPreZ.val.textContent = sPreZ.fmt(cfg.preGraspZ);
  };
  sHandEye.input.oninput = () => {
    cfg.handEyeErrMm = Number(sHandEye.input.value);
    sHandEye.val.textContent = sHandEye.fmt(cfg.handEyeErrMm);
    syncPipBadge();
  };
  sYaw.input.oninput = () => {
    const it = getSelectedItem();
    it.yaw = Number(sYaw.input.value) * RAD;
    sYaw.val.textContent = sYaw.fmt(Number(sYaw.input.value));
    if (attachedItem !== it) it.blk.group.rotation.z = it.yaw;
  };
  sliderGrid.append(sTcpZ.row, sPreZ.row, sHandEye.row, sYaw.row);

  wrap.append(topWrap, stageBox, stepper, telemetrySplit, sliderGrid);
  container.append(wrap);
  updateSelectionVisuals();
  syncPipBadge();
  logLine('UR5 + Robotiq 2F-85 视觉分拣台就绪：共 3 个 ArUco 目标 (582 / 583 / 584)');

  // ---- Draw Live 2D CV Detection Overlay on Eye-in-Hand Camera PIP ----
  function drawCvOverlay() {
    const W = cvCanvas.width;
    const H = cvCanvas.height;
    cvCtx.clearRect(0, 0, W, H);

    // Optical crosshair
    cvCtx.strokeStyle = 'rgba(255,255,255,0.65)';
    cvCtx.lineWidth = 1.2;
    cvCtx.beginPath();
    cvCtx.moveTo(W * 0.5 - 14, H * 0.5);
    cvCtx.lineTo(W * 0.5 + 14, H * 0.5);
    cvCtx.moveTo(W * 0.5, H * 0.5 - 14);
    cvCtx.lineTo(W * 0.5, H * 0.5 + 14);
    cvCtx.stroke();

    pipCam.updateMatrixWorld();
    const camPos = new THREE.Vector3();
    pipCam.getWorldPosition(camPos);

    let activeReadout = attachedItem
      ? `已稳定夹取 ${attachedItem.name} · 正在搬运至 ${attachedItem.zoneName}`
      : '当前视场内无目标物块';

    for (const it of items) {
      if (attachedItem === it) continue;
      const half = it.blk.size * 0.5;
      const localCorners = [
        new THREE.Vector3(-half, -half, half),
        new THREE.Vector3(half, -half, half),
        new THREE.Vector3(half, half, half),
        new THREE.Vector3(-half, half, half),
      ];
      const screenPts = [];
      let allInView = true;
      for (const lc of localCorners) {
        const wp = lc.clone().applyMatrix4(it.blk.group.matrixWorld);
        const ndc = wp.clone().project(pipCam);
        if (ndc.z < -1 || ndc.z > 1 || Math.abs(ndc.x) > 1.05 || Math.abs(ndc.y) > 1.05) {
          allInView = false;
        }
        screenPts.push([(ndc.x * 0.5 + 0.5) * W, (-ndc.y * 0.5 + 0.5) * H]);
      }
      if (!allInView) continue;

      const isSel = it.id === cfg.selectedId;
      // True rectified ArUco polygon (Green for selected, subtle cyan for others)
      cvCtx.beginPath();
      cvCtx.moveTo(screenPts[0][0], screenPts[0][1]);
      for (let i = 1; i < 4; i++) cvCtx.lineTo(screenPts[i][0], screenPts[i][1]);
      cvCtx.closePath();
      cvCtx.strokeStyle = isSel ? '#16a34a' : 'rgba(22,163,74,0.55)';
      cvCtx.lineWidth = isSel ? 2.6 : 1.5;
      cvCtx.stroke();

      // Corner dots
      if (isSel) {
        for (const pt of screenPts) {
          cvCtx.fillStyle = '#16a34a';
          cvCtx.beginPath();
          cvCtx.arc(pt[0], pt[1], 3.5, 0, Math.PI * 2);
          cvCtx.fill();
        }
      }

      const cx = (screenPts[0][0] + screenPts[2][0]) * 0.5;
      const cy = (screenPts[0][1] + screenPts[2][1]) * 0.5;

      // If undistortion is OFF, draw the red barrel-distorted detection polygon & shift arrow!
      if (!cfg.undistort && isSel) {
        const distPts = screenPts.map(([px, py]) => {
          const nx = (px - W * 0.5) / (W * 0.5);
          const ny = (py - H * 0.5) / (H * 0.5);
          const r2 = nx * nx + ny * ny;
          const k = 1 - 0.36 * r2;
          return [W * 0.5 + nx * k * W * 0.5 + 16, H * 0.5 + ny * k * H * 0.5 - 12];
        });
        cvCtx.beginPath();
        cvCtx.moveTo(distPts[0][0], distPts[0][1]);
        for (let i = 1; i < 4; i++) cvCtx.lineTo(distPts[i][0], distPts[i][1]);
        cvCtx.closePath();
        cvCtx.strokeStyle = '#dc2626';
        cvCtx.lineWidth = 2.4;
        cvCtx.setLineDash([5, 3]);
        cvCtx.stroke();
        cvCtx.setLineDash([]);

        const dcx = (distPts[0][0] + distPts[2][0]) * 0.5;
        const dcy = (distPts[0][1] + distPts[2][1]) * 0.5;
        cvCtx.strokeStyle = '#dc2626';
        cvCtx.lineWidth = 2;
        cvCtx.beginPath();
        cvCtx.moveTo(cx, cy);
        cvCtx.lineTo(dcx, dcy);
        cvCtx.stroke();
      }

      // ID Pill Label
      cvCtx.fillStyle = isSel ? 'rgba(21,128,61,0.92)' : 'rgba(30,41,59,0.78)';
      roundRect(cvCtx, cx - 26, Math.max(4, cy - 26), 52, 17, 5);
      cvCtx.fill();
      cvCtx.fillStyle = '#ffffff';
      cvCtx.font = '600 11px ui-monospace, monospace';
      cvCtx.textAlign = 'center';
      cvCtx.fillText(`ID ${it.id}`, cx, Math.max(16, cy - 14));
      cvCtx.textAlign = 'left';

      if (isSel) {
        const zc = camPos.distanceTo(it.pos);
        const u640 = Math.round((cx / W) * 640);
        const v480 = Math.round((cy / H) * 480);
        activeReadout = `ID ${it.id} · (u=${u640}, v=${v480}) px · Zc=${zc.toFixed(2)} m`;
      }
    }
    pipFoot.textContent = activeReadout;
  }

  // ---- Draw Real-Time 6-Joint Waveform Canvas (q1..q6) ----
  let lastWaveDraw = 0;
  function drawWaveform(now) {
    if (now - lastWaveDraw < 45) return;
    lastWaveDraw = now;
    const { ctx, w, h } = prepCanvas2D(waveCanvas, waveWrap, 146);
    ctx.fillStyle = '#f8fafc';
    roundRect(ctx, 0, 0, w, h, 8);
    ctx.fill();
    ctx.strokeStyle = '#e5e7eb';
    ctx.lineWidth = 1;
    ctx.stroke();

    const padL = 34, padR = 10, padT = 22, padB = 18;
    const pw = w - padL - padR;
    const ph = h - padT - padB;
    const yMap = (deg) => padT + ph * 0.5 - (deg / 180) * (ph * 0.48);

    // Zero & ±90° grid lines
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.font = '10px ui-monospace, monospace';
    ctx.fillStyle = '#86868b';
    for (const deg of [-150, -90, 0, 90, 150]) {
      const y = yMap(deg);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(w - padR, y);
      ctx.stroke();
      if (deg === 0 || Math.abs(deg) === 90) {
        ctx.fillText(`${deg}°`, 4, y + 3);
      }
    }

    // Legend row at top (cleanly spaced for 6 joints including -100°..180°)
    const colW = pw / 6;
    for (let j = 0; j < 6; j++) {
      const lx = padL + j * colW;
      const curDeg = Math.round((currentJoints[j] || 0) * DEG);
      ctx.fillStyle = JOINT_COLORS[j];
      ctx.fillRect(lx, 7, 7, 7);
      ctx.fillStyle = '#353539';
      ctx.font = '600 9.5px ui-monospace, monospace';
      ctx.fillText(`q${j + 1}:${curDeg}°`, lx + 10, 14);
    }

    if (jointHistory.length >= 2) {
      for (let j = 0; j < 6; j++) {
        ctx.strokeStyle = JOINT_COLORS[j];
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let i = 0; i < jointHistory.length; i++) {
          const x = padL + (i / (MAX_HIST - 1)) * pw;
          const y = yMap(jointHistory[i][j] * DEG);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }
  }

  // ---- Main Render & Kinematics Animation Loop ----
  let raf = 0;
  let last = performance.now();
  const loop = (now) => {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;

    if (plan.running && !plan.pausedForStep && plan.idx < plan.queue.length) {
      const step = plan.queue[plan.idx];
      plan.t += dt;
      const u = Math.min(1, plan.t / step.dur);
      const s = u * u * (3 - 2 * u); // smooth cubic ease
      tcpPose = {
        x: plan.fromPose.x + (step.pose.x - plan.fromPose.x) * s,
        y: plan.fromPose.y + (step.pose.y - plan.fromPose.y) * s,
        z: plan.fromPose.z + (step.pose.z - plan.fromPose.z) * s,
        yaw: plan.fromPose.yaw + (step.pose.yaw - plan.fromPose.yaw) * s,
      };
      gripperVal = plan.fromGrip + (step.grip - plan.fromGrip) * s;
      if (!step.errHold) {
        setPipelineStep(step.pipe);
        hud.textContent = `${step.name} (${Math.round(u * 100)}%)`;
      }
      appendTrace(new THREE.Vector3(tcpPose.x, tcpPose.y, tcpPose.z));

      if (u >= 1) {
        step.onDone?.();
        plan.idx++;
        plan.t = 0;
        plan.fromPose = { ...tcpPose };
        plan.fromGrip = gripperVal;
        if (plan.idx >= plan.queue.length) {
          if (plan.batchIds.length > 0) {
            const nextId = plan.batchIds.shift();
            const nextIt = items.find((it) => it.id === nextId);
            if (nextIt) {
              updateTargetChips();
              enqueueGraspForItem(nextIt, true);
            }
          } else {
            plan.running = false;
            if (!step.errHold) {
              setPipelineStep(PIPELINE_STEPS.length);
              const doneCount = items.filter((it) => it.placed).length;
              hud.textContent = doneCount === 3
                ? '全部 3 个 ArUco 目标分拣完成（A/B/C 区归位）'
                : '视觉抓取闭环执行完成 · 可调节下方参数开展对照实验';
            }
          }
        } else {
          plan.queue[plan.idx].onEnter?.();
          if (plan.stepMode) {
            plan.pausedForStep = true;
            hud.textContent = `单步暂停：已完成「${step.name}」— 再点「单步演练」继续`;
          }
        }
      }
    }

    const ik = solveUr5IK(tcpPose.x, tcpPose.y, tcpPose.z, tcpPose.yaw);
    currentJoints = ik.joints;
    arm.setJoints(currentJoints);
    arm.setGripper(gripperVal);

    jointHistory.push([...currentJoints]);
    if (jointHistory.length > MAX_HIST) jointHistory.shift();

    studio.renderer.render(studio.scene, studio.camera);

    // Sync Eye-in-Hand PIP camera with camera_optical_frame
    const camMat = arm.getFrameWorldMatrix('camera_optical_frame');
    const cPos = new THREE.Vector3();
    const cQuat = new THREE.Quaternion();
    const cScale = new THREE.Vector3();
    camMat.decompose(cPos, cQuat, cScale);
    const rotFix = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI, 0, 0));
    pipCam.position.copy(cPos);
    pipCam.quaternion.copy(cQuat).multiply(rotFix);
    pipRenderer.render(studio.scene, pipCam);

    drawCvOverlay();
    drawWaveform(now);

    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);

  return () => {
    cancelAnimationFrame(raf);
    pipRenderer.dispose();
    studio.dispose();
  };
}
