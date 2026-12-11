/**
 * Interactive 3D & Vision Teaching Labs for the UR5 Visual Grasping Core Course:
 *   1. mountUr5KinematicsTf      — UR5 6-DOF kinematics, joint jogging & TF frame explorer
 *   2. mountUr5CameraCalibration — Pinhole intrinsic K & Brown-Conrady distortion correction lab
 *   3. mountUr5HandEyeTf         — TF2 transform chain & Eye-in-Hand / Eye-on-Base hand-eye calibration
 *   4. mountUr5VisualGrasp       — Full UR5 + Robotiq 2F-85 + Eye-in-Hand camera pick-and-place simulator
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

const DEG = 180 / Math.PI;
const RAD = Math.PI / 180;

function fmtMat4(m) {
  const e = m.elements; // column-major
  const rows = [];
  for (let r = 0; r < 4; r++) {
    rows.push(
      `[ ${e[r].toFixed(3).padStart(6)}, ${e[4 + r].toFixed(3).padStart(6)}, ${e[8 + r].toFixed(3).padStart(6)}, ${e[12 + r].toFixed(3).padStart(6)} ]`
    );
  }
  return rows.join('\n');
}

function buildWorkbenchTable(scene) {
  const g = new THREE.Group();
  const topMat = new THREE.MeshStandardMaterial({ color: 0xe9ecf2, roughness: 0.72, metalness: 0.05 });
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.45, 1.15, 0.04), topMat);
  top.position.set(0.32, 0, -0.02);
  g.add(top);

  const grid = new THREE.GridHelper(1.4, 14, 0xcbd2dc, 0xdfe4ec);
  grid.rotation.x = Math.PI * 0.5;
  grid.position.set(0.32, 0, 0.001);
  g.add(grid);

  // Base pedestal plate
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

function buildArucoBlock(markerId = 582, size = 0.052) {
  const g = new THREE.Group();
  const sideMat = new THREE.MeshStandardMaterial({ color: 0x0071e3, roughness: 0.38, metalness: 0.12 });
  const topMat = new THREE.MeshStandardMaterial({ map: createArucoTexture(markerId), roughness: 0.45, metalness: 0.02 });
  const mats = [sideMat, sideMat, sideMat, sideMat, topMat, sideMat];
  const cube = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), mats);
  g.add(cube);

  const triad = makeTfTriad(0.085, 0.003);
  triad.position.set(0, 0, size * 0.5 + 0.002);
  triad.visible = false;
  g.add(triad);

  return { group: g, triad, size };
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
    high: [0.25, 1.35, -1.10, -1.82, 0, 0],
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
// 2. Chapter 2: Pinhole Camera Intrinsic Matrix & Distortion Correction Lab
// =============================================================================
export function mountUr5CameraCalibration(container) {
  const wrap = el('div', 'ib-root');

  const state = {
    k1: -0.36,
    k2: 0.12,
    p1: 0.01,
    p2: -0.01,
    fx: 520,
    targetEcc: 0.68, // normalized distance from optical center
    corrected: false,
  };

  const canvasWrap = el('div', 'ib-canvas-wrap');
  const canvas = document.createElement('canvas');
  canvasWrap.append(canvas);

  const infoBox = el('pre', 'ib-code-readout');
  infoBox.style.cssText =
    'margin:0;padding:12px 14px;background:#f5f5f7;border-top:1px solid #ececf0;font:11px/1.65 ui-monospace,SFMono-Regular,monospace;color:#353539;overflow:auto';

  function distortNorm(x, y, s) {
    const r2 = x * x + y * y;
    const r4 = r2 * r2;
    const radial = 1 + s.k1 * r2 + s.k2 * r4;
    const xd = x * radial + 2 * s.p1 * x * y + s.p2 * (r2 + 2 * x * x);
    const yd = y * radial + s.p1 * (r2 + 2 * y * y) + 2 * s.p2 * x * y;
    return [xd, yd];
  }

  function drawPanel(ctx, ox, oy, pw, ph, title, applyDistortion, s) {
    ctx.save();
    roundRect(ctx, ox, oy, pw, ph, 12);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#e5e5eb';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.clip();

    // Header
    ctx.fillStyle = '#1d1d1f';
    ctx.font = '600 12px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.fillText(title, ox + 12, oy + 20);

    const cx = ox + pw * 0.5;
    const cy = oy + ph * 0.55;
    const scale = Math.min(pw, ph) * 0.34 * (s.fx / 520);

    const proj = (nx, ny) => {
      const [dx, dy] = applyDistortion ? distortNorm(nx, ny, s) : [nx, ny];
      return [cx + dx * scale, cy + dy * scale];
    };

    // Draw 8x6 calibration chessboard grid
    const cols = 8, rows = 6;
    const spanX = 0.92, spanY = 0.68;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x0 = -spanX + (c / cols) * 2 * spanX;
        const x1 = -spanX + ((c + 1) / cols) * 2 * spanX;
        const y0 = -spanY + (r / rows) * 2 * spanY;
        const y1 = -spanY + ((r + 1) / rows) * 2 * spanY;
        const p00 = proj(x0, y0);
        const p10 = proj(x1, y0);
        const p11 = proj(x1, y1);
        const p01 = proj(x0, y1);
        ctx.beginPath();
        ctx.moveTo(p00[0], p00[1]);
        ctx.lineTo(p10[0], p10[1]);
        ctx.lineTo(p11[0], p11[1]);
        ctx.lineTo(p01[0], p01[1]);
        ctx.closePath();
        ctx.fillStyle = (r + c) % 2 === 0 ? '#e8ecf2' : '#ffffff';
        ctx.fill();
        ctx.strokeStyle = '#cbd2dc';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
    }

    // Optical center crosshair
    ctx.strokeStyle = '#86868b';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(cx - 12, cy);
    ctx.lineTo(cx + 12, cy);
    ctx.moveTo(cx, cy - 12);
    ctx.lineTo(cx, cy + 12);
    ctx.stroke();
    ctx.setLineDash([]);

    // ArUco ID 582 target square positioned at normalized eccentricity
    const tx = s.targetEcc * 0.82;
    const ty = -s.targetEcc * 0.52;
    const half = 0.13;
    const corners = [
      proj(tx - half, ty - half),
      proj(tx + half, ty - half),
      proj(tx + half, ty + half),
      proj(tx - half, ty + half),
    ];
    ctx.beginPath();
    ctx.moveTo(corners[0][0], corners[0][1]);
    corners.slice(1).forEach((pt) => ctx.lineTo(pt[0], pt[1]));
    ctx.closePath();
    ctx.fillStyle = '#0071e326';
    ctx.fill();
    ctx.strokeStyle = '#0071e3';
    ctx.lineWidth = 2;
    ctx.stroke();

    // True pinhole position reference dot vs detected center
    const truePt = [cx + tx * scale, cy + ty * scale];
    const detPt = proj(tx, ty);
    ctx.fillStyle = '#15803d';
    ctx.beginPath();
    ctx.arc(truePt[0], truePt[1], 4, 0, Math.PI * 2);
    ctx.fill();

    if (applyDistortion) {
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(truePt[0], truePt[1]);
      ctx.lineTo(detPt[0], detPt[1]);
      ctx.stroke();
      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.arc(detPt[0], detPt[1], 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  function render() {
    const { ctx, w, h } = prepCanvas2D(canvas, canvasWrap, 310);
    const gap = 14;
    const pad = 12;
    const pw = Math.floor((w - pad * 2 - gap) * 0.5);
    const ph = h - pad * 2;

    drawPanel(ctx, pad, pad, pw, ph, '原始畸变画面（未矫正 Raw）', true, state);
    drawPanel(ctx, pad + pw + gap, pad, pw, ph, state.corrected ? '张正友去畸变画面（Rectified）' : '理想针孔参考（无畸变基准）', false, state);

    // Quantitative back-projection grasp error at Z_c = 0.45 m
    const tx = state.targetEcc * 0.82;
    const ty = -state.targetEcc * 0.52;
    const [dx, dy] = distortNorm(tx, ty, state);
    const du = (dx - tx) * state.fx;
    const dv = (dy - ty) * state.fx;
    const pxErr = Math.hypot(du, dv);
    const zc = 0.45; // working camera height 45 cm
    const errMmRaw = Math.hypot((dx - tx) * zc, (dy - ty) * zc) * 1000;
    const errMmFinal = state.corrected ? 0.3 : errMmRaw;

    infoBox.textContent =
      `内参矩阵 K (640×480): fx=${state.fx.toFixed(1)}, fy=${state.fx.toFixed(1)}, cx=320.0, cy=240.0\n` +
      `畸变系数 D (Brown-Conrady): [k1=${state.k1.toFixed(2)}, k2=${state.k2.toFixed(2)}, p1=${state.p1.toFixed(3)}, p2=${state.p2.toFixed(3)}, k3=0]\n` +
      `ArUco 中心像点偏移: Δu=${du.toFixed(1)} px, Δv=${dv.toFixed(1)} px (总像素误差 ${pxErr.toFixed(1)} px)\n` +
      `在工作高度 Zc=0.45 m 反投至桌面导致的机械臂抓取偏移: 未矫正 ${errMmRaw.toFixed(1)} mm → 当前输出 ${errMmFinal.toFixed(1)} mm (${errMmFinal > 12 ? '超过夹爪容差，必然抓偏' : '满足 50 mm 物块精准抓取'})`;
  }

  const sliderBox = el('div', 'ib-controls');
  sliderBox.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px;padding:12px 14px';

  const sK1 = makeSlider('径向畸变 k1（负桶形 / 正枕形）', -0.55, 0.45, 0.01, state.k1, (v) => Number(v).toFixed(2));
  const sK2 = makeSlider('高阶径向 k2', -0.25, 0.25, 0.01, state.k2, (v) => Number(v).toFixed(2));
  const sP1 = makeSlider('切向畸变 p1', -0.08, 0.08, 0.005, state.p1, (v) => Number(v).toFixed(3));
  const sFx = makeSlider('等效焦距 fx = fy (px)', 360, 740, 10, state.fx, (v) => `${v} px`);
  const sEcc = makeSlider('目标偏离光心比例', 0.1, 0.95, 0.02, state.targetEcc, (v) => `${Math.round(Number(v) * 100)}%`);

  const bind = (sl, key) => {
    sl.input.oninput = () => {
      state[key] = Number(sl.input.value);
      state.corrected = false;
      sl.val.textContent = sl.fmt(state[key]);
      render();
    };
    sliderBox.append(sl.row);
  };
  bind(sK1, 'k1');
  bind(sK2, 'k2');
  bind(sP1, 'p1');
  bind(sFx, 'fx');
  bind(sEcc, 'targetEcc');

  function applyPreset(p) {
    Object.assign(state, p);
    sK1.input.value = String(state.k1); sK1.val.textContent = sK1.fmt(state.k1);
    sK2.input.value = String(state.k2); sK2.val.textContent = sK2.fmt(state.k2);
    sP1.input.value = String(state.p1); sP1.val.textContent = sP1.fmt(state.p1);
    sFx.input.value = String(state.fx); sFx.val.textContent = sFx.fmt(state.fx);
    render();
  }

  const bar = makeButtonRow([
    { key: 'barrel', label: '广角桶形畸变', primary: true, onClick: () => { setAct('barrel'); applyPreset({ k1: -0.36, k2: 0.12, p1: 0.01, p2: -0.01, corrected: false }); } },
    { key: 'pin', label: '长焦枕形畸变', onClick: () => { setAct('pin'); applyPreset({ k1: 0.30, k2: -0.08, p1: 0.0, p2: 0.0, corrected: false }); } },
    { key: 'tang', label: '镜片装配偏心', onClick: () => { setAct('tang'); applyPreset({ k1: -0.10, k2: 0.0, p1: 0.06, p2: -0.05, corrected: false }); } },
    { key: 'rect', label: '应用标定去畸变', onClick: () => { setAct('rect'); state.corrected = true; render(); } },
  ]);
  function setAct(k) {
    ['barrel', 'pin', 'tang', 'rect'].forEach((id) => bar.map[id]?.classList.toggle('active', id === k));
  }

  wrap.append(bar.row, canvasWrap, infoBox, sliderBox);
  container.append(wrap);

  const ro = new ResizeObserver(render);
  ro.observe(canvasWrap);
  requestAnimationFrame(render);
  return () => ro.disconnect();
}

// =============================================================================
// 3. Chapter 3: TF2 Transform Chain & Hand-Eye Calibration (Eye-in-Hand / Eye-on-Base)
// =============================================================================
export function mountUr5HandEyeTf(container) {
  const wrap = el('div', 'ib-root');
  const stageBox = el('div', 'ib-stage');
  stageBox.style.height = '380px';
  const hud = el('div', 'ib-hud', '实心物块：真实位置 · 蓝色线框：经 TF 链计算出的估计位置');
  stageBox.append(hud);

  const studio = createMiniStudio(stageBox, { yaw: -0.82, pitch: 0.48, distance: 1.72, tx: 0.28, ty: 0.0, tz: 0.24 });
  studio.renderer.domElement.style.cssText = 'width:100%;height:100%;display:block';
  buildWorkbenchTable(studio.scene);

  const arm = buildUr5Robot({ withEyeInHandCam: true });
  studio.scene.add(arm.root);

  // External tripod camera for Eye-on-Base (AGIROS 4.1 real-robot setup)
  const extCamGroup = new THREE.Group();
  const tripodPole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.012, 0.015, 0.48, 16),
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5 })
  );
  tripodPole.rotation.x = Math.PI * 0.5;
  tripodPole.position.z = 0.24;
  const extCamBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.036, 0.11, 0.032),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.6 })
  );
  extCamBox.position.set(0, 0, 0.49);
  const extTriad = makeTfTriad(0.11, 0.0036);
  extTriad.position.set(0, 0, 0.49);
  extCamGroup.add(tripodPole, extCamBox, extTriad);
  extCamGroup.position.set(0.88, 0.0, 0.0);
  extCamGroup.visible = false;
  studio.scene.add(extCamGroup);

  // Physical ArUco block on table
  const realPos = new THREE.Vector3(0.46, 0.06, 0.026);
  const realYaw = 0.32;
  const realBlock = buildArucoBlock(582, 0.052);
  realBlock.group.position.copy(realPos);
  realBlock.group.rotation.z = realYaw;
  realBlock.triad.visible = true;
  studio.scene.add(realBlock.group);

  // Ghost estimated block (shows where lookupTransform("base_link", "aruco_marker_frame") thinks it is!)
  const ghostGeo = new THREE.BoxGeometry(0.056, 0.056, 0.056);
  const ghostMesh = new THREE.Mesh(
    ghostGeo,
    new THREE.MeshBasicMaterial({ color: 0x0071e3, transparent: true, opacity: 0.22 })
  );
  const ghostEdges = new THREE.LineSegments(
    new THREE.EdgesGeometry(ghostGeo),
    new THREE.LineBasicMaterial({ color: 0x0071e3 })
  );
  const ghostGroup = new THREE.Group();
  ghostGroup.add(ghostMesh, ghostEdges, makeTfTriad(0.095, 0.0032));
  studio.scene.add(ghostGroup);

  // Dashed ray from active camera to estimated marker
  let rayLine = null;

  let mode = 'eye_in_hand'; // 'eye_in_hand' | 'eye_on_base'
  let errXmm = 28;
  let errYmm = -18;
  let errYawDeg = 8;
  let sampleAnim = null;

  const homeJoints = solveUr5IK(0.44, 0.02, 0.34, 0.1).joints;
  let curJoints = [...homeJoints];
  arm.setJoints(curJoints);
  arm.setVisibleFrames(['base_link', 'tool0', 'camera_link', 'camera_optical_frame']);
  arm.setShowCameraFov(true);

  const matrixPanel = el('pre', 'ib-code-readout');
  matrixPanel.style.cssText =
    'margin:0;padding:12px 14px;background:#f5f5f7;border-top:1px solid #ececf0;font:10.5px/1.55 ui-monospace,SFMono-Regular,monospace;color:#353539;overflow:auto';

  function updateTfVisuals() {
    arm.setJoints(curJoints);
    const camMat = mode === 'eye_in_hand' ? arm.getFrameWorldMatrix('camera_optical_frame') : extCamGroup.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.49));
    const camPos = new THREE.Vector3().setFromMatrixPosition(camMat);

    // Estimated object pose in base_link with hand-eye extrinsic error injected
    const estX = realPos.x + errXmm / 1000;
    const estY = realPos.y + errYmm / 1000;
    const estZ = realPos.z;
    const estYaw = realYaw + errYawDeg * RAD;
    ghostGroup.position.set(estX, estY, estZ);
    ghostGroup.rotation.z = estYaw;

    if (rayLine) {
      studio.scene.remove(rayLine);
      rayLine.geometry.dispose();
      rayLine.material.dispose();
    }
    rayLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([camPos, ghostGroup.position.clone()]),
      new THREE.LineBasicMaterial({ color: 0x0071e3, transparent: true, opacity: 0.6 })
    );
    studio.scene.add(rayLine);

    const tBE = arm.getFrameWorldMatrix('tool0');
    const tBO = new THREE.Matrix4().compose(
      ghostGroup.position,
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, estYaw)),
      new THREE.Vector3(1, 1, 1)
    );
    const totalErrMm = Math.hypot(errXmm, errYmm);
    const chainStr =
      mode === 'eye_in_hand'
        ? '构型：眼在手上 (Eye-in-Hand · AGIROS 4.2 Gazebo 6 仿真)\n连乘链：^B T_O = ^B T_E(q) · ^E T_C(手眼标定) · ^C T_O(ArUco PnP)'
        : '构型：眼在手外 (Eye-on-Base · AGIROS 4.1 实体 UR5)\n连乘链：^B T_O = ^B T_C(easy_handeye2 外参) · ^C T_O(ArUco PnP)';

    matrixPanel.textContent =
      `${chainStr}\n` +
      `手眼外参偏差：Δx=${errXmm >= 0 ? '+' : ''}${errXmm} mm, Δy=${errYmm >= 0 ? '+' : ''}${errYmm} mm, Δyaw=${errYawDeg >= 0 ? '+' : ''}${errYawDeg}°（合偏差 ${totalErrMm.toFixed(1)} mm）\n` +
      `lookupTransform("base_link", "aruco_marker_frame") -> x=${estX.toFixed(3)}, y=${estY.toFixed(3)}, z=${estZ.toFixed(3)}, yaw=${(estYaw * DEG).toFixed(1)}°\n` +
      `^B T_O (4×4 齐次矩阵):\n${fmtMat4(tBO)}\n` +
      `^B T_tool0 平移: [${tBE.elements[12].toFixed(3)}, ${tBE.elements[13].toFixed(3)}, ${tBE.elements[14].toFixed(3)}] m`;
  }

  const sliderBox = el('div', 'ib-controls');
  sliderBox.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px;padding:12px 14px';

  const sx = makeSlider('外参误差 Δx (mm)', -50, 50, 1, errXmm, (v) => `${v} mm`);
  const sy = makeSlider('外参误差 Δy (mm)', -50, 50, 1, errYmm, (v) => `${v} mm`);
  const syaw = makeSlider('外参角度误差 Δyaw (°)', -15, 15, 1, errYawDeg, (v) => `${v}°`);

  sx.input.oninput = () => { errXmm = Number(sx.input.value); sx.val.textContent = sx.fmt(errXmm); updateTfVisuals(); };
  sy.input.oninput = () => { errYmm = Number(sy.input.value); sy.val.textContent = sy.fmt(errYmm); updateTfVisuals(); };
  syaw.input.oninput = () => { errYawDeg = Number(syaw.input.value); syaw.val.textContent = syaw.fmt(errYawDeg); updateTfVisuals(); };
  sliderBox.append(sx.row, sy.row, syaw.row);

  function syncSliders() {
    sx.input.value = String(Math.round(errXmm)); sx.val.textContent = sx.fmt(Math.round(errXmm));
    sy.input.value = String(Math.round(errYmm)); sy.val.textContent = sy.fmt(Math.round(errYmm));
    syaw.input.value = String(Math.round(errYawDeg)); syaw.val.textContent = syaw.fmt(Math.round(errYawDeg));
  }

  const bar = makeButtonRow([
    {
      key: 'eih',
      label: '眼在手上 (AGIROS 4.2)',
      primary: true,
      onClick: () => {
        mode = 'eye_in_hand';
        extCamGroup.visible = false;
        arm.setShowCameraFov(true);
        arm.setVisibleFrames(['base_link', 'tool0', 'camera_link', 'camera_optical_frame']);
        bar.map.eih.classList.add('active');
        bar.map.eob.classList.remove('active');
        updateTfVisuals();
      },
    },
    {
      key: 'eob',
      label: '眼在手外 (AGIROS 4.1)',
      onClick: () => {
        mode = 'eye_on_base';
        extCamGroup.visible = true;
        arm.setShowCameraFov(false);
        arm.setVisibleFrames(['base_link', 'tool0']);
        bar.map.eob.classList.add('active');
        bar.map.eih.classList.remove('active');
        updateTfVisuals();
      },
    },
    {
      key: 'cal',
      label: '模拟 easy_handeye2 17 位姿标定收敛',
      onClick: () => {
        sampleAnim = { t: 0, startErr: [errXmm, errYmm, errYawDeg], poses: 17 };
      },
    },
    {
      key: 'err',
      label: '注入外参偏差',
      onClick: () => {
        sampleAnim = null;
        errXmm = 32; errYmm = -22; errYawDeg = 10;
        syncSliders();
        updateTfVisuals();
      },
    },
  ]);

  wrap.append(bar.row, stageBox, matrixPanel, sliderBox);
  container.append(wrap);
  updateTfVisuals();

  let raf = 0;
  let last = performance.now();
  const loop = (now) => {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    if (sampleAnim) {
      sampleAnim.t += dt;
      const dur = 4.2;
      const p = Math.min(1, sampleAnim.t / dur);
      const ang = p * Math.PI * 3.5;
      const tx = 0.44 + 0.08 * Math.cos(ang);
      const ty = 0.02 + 0.10 * Math.sin(ang);
      const tz = 0.30 + 0.05 * Math.sin(ang * 1.5);
      curJoints = solveUr5IK(tx, ty, tz, 0.25 * Math.sin(ang)).joints;
      const decay = Math.pow(1 - p, 2);
      errXmm = Math.round(sampleAnim.startErr[0] * decay);
      errYmm = Math.round(sampleAnim.startErr[1] * decay);
      errYawDeg = Math.round(sampleAnim.startErr[2] * decay);
      const doneCnt = Math.max(1, Math.min(17, Math.ceil(p * 17)));
      hud.textContent = p < 1
        ? `easy_handeye2 采集中：${doneCnt} / 17 组位姿 · 求解 AX = XB 收敛中`
        : '手眼标定完成（17/17 组位姿）：TF 估计框已与真实 ArUco 物块重合';
      syncSliders();
      updateTfVisuals();
      if (p >= 1) {
        sampleAnim = null;
        curJoints = [...homeJoints];
        updateTfVisuals();
      }
    }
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
// 4. Chapter 5: Full UR5 6-DOF Visual Grasping Simulation Workbench
// =============================================================================
export function mountUr5VisualGrasp(container) {
  const wrap = el('div', 'ib-root');

  const stageBox = el('div', 'ib-stage');
  stageBox.style.height = '440px';
  const hud = el('div', 'ib-hud', '点击桌面任意位置摆放 ArUco 物块，再点击「执行视觉抓取」');
  stageBox.append(hud);

  // Live Eye-in-Hand Camera PIP overlaid in top-right of 3D stage
  const pipWrap = el('div', '');
  pipWrap.style.cssText =
    'position:absolute;top:12px;right:12px;width:210px;background:#ffffffeb;border:1px solid #ececf0;border-radius:12px;padding:6px;backdrop-filter:blur(10px);box-shadow:0 4px 16px #00000010';
  const pipLabel = el('div', '', '末端相机视图 (camera_optical_frame)');
  pipLabel.style.cssText = 'font-size:10px;color:#6e6e73;margin-bottom:4px;display:flex;justify-content:space-between';
  const pipCanvas = document.createElement('canvas');
  pipCanvas.width = 200;
  pipCanvas.height = 132;
  pipCanvas.style.cssText = 'width:100%;height:auto;display:block;border-radius:7px;background:#e5e7eb';
  pipWrap.append(pipLabel, pipCanvas);
  stageBox.append(pipWrap);

  const studio = createMiniStudio(stageBox, { yaw: -0.76, pitch: 0.50, distance: 1.78, tx: 0.28, ty: 0.0, tz: 0.22 });
  studio.renderer.domElement.style.cssText = 'width:100%;height:100%;display:block';
  buildWorkbenchTable(studio.scene);

  // Placement target mat on tabletop (matching AGIROS 4.1/4.2 y = -0.34 or +0.34 placement zone)
  const placeTarget = new THREE.Vector3(0.32, -0.34, 0.026);
  const placeRing = new THREE.Mesh(
    new THREE.RingGeometry(0.055, 0.072, 32),
    new THREE.MeshBasicMaterial({ color: 0x0071e3, side: THREE.DoubleSide })
  );
  placeRing.position.set(placeTarget.x, placeTarget.y, 0.004);
  studio.scene.add(placeRing);

  const arm = buildUr5Robot({ withEyeInHandCam: true });
  studio.scene.add(arm.root);

  const block = buildArucoBlock(582, 0.052);
  let blockStart = new THREE.Vector3(0.48, 0.14, 0.026);
  let blockYaw = 0.45;
  block.group.position.copy(blockStart);
  block.group.rotation.z = blockYaw;
  block.triad.visible = true;
  studio.scene.add(block.group);

  // Virtual estimated marker box (shows where camera+TF thinks the block is!)
  const estGeo = new THREE.BoxGeometry(0.058, 0.058, 0.058);
  const estMarker = new THREE.LineSegments(
    new THREE.EdgesGeometry(estGeo),
    new THREE.LineBasicMaterial({ color: 0xd97706 })
  );
  estMarker.visible = false;
  studio.scene.add(estMarker);

  // Cartesian trajectory trace line
  const tracePts = [];
  let traceLine = null;

  // Eye-in-hand Three.js sub-camera
  const pipCam = new THREE.PerspectiveCamera(58, 200 / 132, 0.03, 5.0);
  const pipRenderer = new THREE.WebGLRenderer({ canvas: pipCanvas, antialias: true });
  pipRenderer.setPixelRatio(1);
  pipRenderer.setSize(200, 132, false);
  pipRenderer.toneMapping = THREE.ACESFilmicToneMapping;
  pipRenderer.toneMappingExposure = 1.1;
  pipRenderer.outputColorSpace = THREE.SRGBColorSpace;

  const homePose = { x: 0.40, y: 0.0, z: 0.34, yaw: 0.0 };
  let tcpPose = { ...homePose };
  let gripperVal = 1.0;
  let attached = false;
  let showTf = true;
  let showFov = false;
  let calMode = 'calibrated'; // 'calibrated' | 'distorted' | 'handeye_err'

  arm.setVisibleFrames(['base_link', 'tool0', 'camera_optical_frame']);
  arm.setShowCameraFov(false);

  // Click on tabletop to move target ArUco block!
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const tablePlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  studio.orbit.onClick = (e) => {
    if (plan.running) return;
    const rect = studio.renderer.domElement.getBoundingClientRect();
    pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, studio.camera);
    const hit = new THREE.Vector3();
    if (raycaster.ray.intersectPlane(tablePlane, hit)) {
      const dist = Math.hypot(hit.x, hit.y);
      if (hit.x > 0.20 && hit.x < 0.66 && hit.y > -0.22 && hit.y < 0.42 && dist > 0.24 && dist < 0.68) {
        detachBlock();
        blockStart.set(hit.x, hit.y, 0.026);
        block.group.position.copy(blockStart);
        block.group.rotation.set(0, 0, blockYaw);
        estMarker.visible = false;
        logLine(`物块已移动至桌面坐标 (${hit.x.toFixed(3)}, ${hit.y.toFixed(3)}, 0.026) m`);
      }
    }
  };

  function detachBlock() {
    if (!attached) return;
    attached = false;
    const wp = new THREE.Vector3();
    const wq = new THREE.Quaternion();
    block.group.getWorldPosition(wp);
    block.group.getWorldQuaternion(wq);
    arm.tcpAnchor.remove(block.group);
    studio.scene.add(block.group);
    block.group.position.set(wp.x, wp.y, 0.026);
    const eu = new THREE.Euler().setFromQuaternion(wq, 'ZYX');
    block.group.rotation.set(0, 0, eu.z);
  }

  function tryAttachBlock() {
    const tcpPos = arm.getTcpWorldPosition();
    const bPos = block.group.position;
    const xyErr = Math.hypot(tcpPos.x - bPos.x, tcpPos.y - bPos.y);
    const zErr = Math.abs(tcpPos.z - bPos.z);
    if (xyErr < 0.028 && zErr < 0.035) {
      studio.scene.remove(block.group);
      arm.tcpAnchor.add(block.group);
      block.group.position.set(0, 0, 0);
      block.group.rotation.set(0, 0, 0);
      attached = true;
      return { ok: true, xyErrMm: xyErr * 1000 };
    }
    return { ok: false, xyErrMm: xyErr * 1000 };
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

  function pushTrace(p) {
    if (tracePts.length === 0 || tracePts[tracePts.length - 1].distanceTo(p) > 0.008) {
      tracePts.push(p.clone());
      if (tracePts.length > 350) tracePts.shift();
      if (traceLine) {
        studio.scene.remove(traceLine);
        traceLine.geometry.dispose();
        traceLine.material.dispose();
      }
      traceLine = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(tracePts),
        new THREE.LineBasicMaterial({ color: 0x0071e3 })
      );
      studio.scene.add(traceLine);
    }
  }

  const logBox = el('pre', 'ib-code-readout');
  logBox.style.cssText =
    'margin:0;padding:10px 14px;background:#f5f5f7;border-top:1px solid #ececf0;font:10.5px/1.6 ui-monospace,SFMono-Regular,monospace;color:#353539;max-height:132px;overflow:auto';
  const logs = [];
  function logLine(msg) {
    logs.push(msg);
    if (logs.length > 24) logs.shift();
    logBox.textContent = logs.join('\n');
    logBox.scrollTop = logBox.scrollHeight;
  }

  const stageBar = el('div', 'ib-metrics');
  const mStage = el('span', '', '阶段：待命（Home 观测位）');
  const mJoints = el('span', '', '');
  const mGrip = el('span', '', '夹爪：张开 (100%)');
  stageBar.append(mStage, mJoints, mGrip);

  // Pick-and-place state machine matching AGIROS 4.2 moveit_pick_place_demo
  const plan = {
    running: false,
    stepMode: false,
    steps: [],
    idx: 0,
    t: 0,
    fromPose: null,
    fromGrip: 1.0,
  };

  function computeEstimatedTarget() {
    let dx = 0, dy = 0, dyaw = 0;
    if (calMode === 'distorted') {
      // Simulate uncorrected radial barrel distortion k1=-0.35 -> ~34mm radial shift
      dx = 0.032;
      dy = 0.018;
    } else if (calMode === 'handeye_err') {
      // Simulate uncalibrated hand-eye extrinsic error (+36mm, -20mm)
      dx = 0.036;
      dy = -0.020;
      dyaw = 0.22;
    }
    return {
      x: blockStart.x + dx,
      y: blockStart.y + dy,
      z: blockStart.z,
      yaw: blockYaw + dyaw,
      errMm: Math.hypot(dx, dy) * 1000,
    };
  }

  function buildGraspSteps() {
    const est = computeEstimatedTarget();
    estMarker.position.set(est.x, est.y, est.z);
    estMarker.rotation.set(0, 0, est.yaw);
    estMarker.visible = true;

    return [
      {
        name: '1/7 回 Home 观测位与相机成像',
        pose: { ...homePose },
        grip: 1.0,
        dur: 0.7,
        onEnter: () => logLine('[1] MoveIt2: arm.setNamedTarget("home"), gripper="open"'),
      },
      {
        name: '2/7 视觉去畸变与 TF 变换至 base_link',
        pose: { x: est.x * 0.55 + homePose.x * 0.45, y: est.y * 0.55, z: 0.34, yaw: est.yaw * 0.5 },
        grip: 1.0,
        dur: 0.7,
        onEnter: () =>
          logLine(
            `[2] lookupTransform("base_link","aruco_marker_frame") -> (${est.x.toFixed(3)}, ${est.y.toFixed(3)}, ${est.z.toFixed(3)}), yaw=${(est.yaw * DEG).toFixed(1)}°` +
              (est.errMm > 1 ? ` [标定误差 ${est.errMm.toFixed(1)} mm]` : ' [内参+手眼精准]')
          ),
      },
      {
        name: '3/7 笛卡尔预抓取位 (z + 0.12 m)',
        pose: { x: est.x, y: est.y, z: est.z + 0.12, yaw: est.yaw },
        grip: 1.0,
        dur: 0.9,
        onEnter: () => logLine('[3] computeCartesianPath: 移至目标正上方 +0.12 m 并对齐偏航角 yaw'),
      },
      {
        name: '4/7 直线下探至物块抓取面',
        pose: { x: est.x, y: est.y, z: est.z, yaw: est.yaw },
        grip: 1.0,
        dur: 0.75,
        onEnter: () => logLine('[4] move_l: 沿 -Z 直线下探 0.12 m'),
      },
      {
        name: '5/7 闭合 Robotiq 2F-85 夹爪',
        pose: { x: est.x, y: est.y, z: est.z, yaw: est.yaw },
        grip: 0.0,
        dur: 0.55,
        onDone: () => {
          const res = tryAttachBlock();
          if (res.ok) {
            logLine(`[5] gripper="close" -> 抓取成功（对准误差 ${res.xyErrMm.toFixed(1)} mm）`);
          } else {
            logLine(`[5] gripper="close" -> 抓空！夹爪偏离物块中心 ${res.xyErrMm.toFixed(1)} mm（需完成相机/手眼标定）`);
          }
        },
      },
      {
        name: '6/7 直线抬升并搬运至放置区',
        pose: { x: placeTarget.x, y: placeTarget.y, z: placeTarget.z + 0.14, yaw: 0.0 },
        grip: 0.0,
        dur: 1.25,
        onEnter: () => logLine('[6] computeCartesianPath: 抬升并搬运至目标放置区 (0.32, -0.34)'),
      },
      {
        name: '7/7 下探松爪释放并返回 Home',
        pose: { x: placeTarget.x, y: placeTarget.y, z: placeTarget.z + 0.005, yaw: 0.0 },
        grip: 1.0,
        dur: 0.75,
        onDone: () => {
          if (attached) {
            detachBlock();
            logLine('[7] gripper="open" -> 目标物块已平稳放置于目标区');
          } else {
            logLine('[7] 流程结束（未抓起物块，请切换「正常标定」后重试）');
          }
        },
      },
      {
        name: '完成 · 返回 Home 观测位',
        pose: { ...homePose },
        grip: 1.0,
        dur: 0.85,
      },
    ];
  }

  function resetScene(newPos = null) {
    plan.running = false;
    plan.steps = [];
    plan.idx = 0;
    detachBlock();
    clearTrace();
    if (newPos) blockStart.copy(newPos);
    block.group.position.copy(blockStart);
    block.group.rotation.set(0, 0, blockYaw);
    estMarker.visible = false;
    tcpPose = { ...homePose };
    gripperVal = 1.0;
    applyRobotState();
    mStage.textContent = '阶段：待命（Home 观测位）';
  }

  function startGrasp(stepByStep = false) {
    if (plan.running && stepByStep) {
      // Advance next step in step mode
      if (plan.idx < plan.steps.length) {
        plan.fromPose = { ...tcpPose };
        plan.fromGrip = gripperVal;
        plan.t = 0;
        plan.steps[plan.idx].onEnter?.();
        mStage.textContent = `阶段：${plan.steps[plan.idx].name}`;
        plan.pausedBetweenSteps = false;
      }
      return;
    }
    resetScene();
    plan.steps = buildGraspSteps();
    plan.idx = 0;
    plan.t = 0;
    plan.fromPose = { ...tcpPose };
    plan.fromGrip = gripperVal;
    plan.stepMode = stepByStep;
    plan.pausedBetweenSteps = false;
    plan.running = true;
    plan.steps[0].onEnter?.();
    mStage.textContent = `阶段：${plan.steps[0].name}`;
  }

  function applyRobotState() {
    const sol = solveUr5IK(tcpPose.x, tcpPose.y, tcpPose.z, tcpPose.yaw);
    arm.setJoints(sol.joints);
    arm.setGripper(gripperVal);
    mJoints.textContent = `关节角: [${sol.joints.map((q) => Math.round(q * DEG)).join('°, ')}°]`;
    mGrip.textContent = `夹爪：${gripperVal < 0.2 ? '闭合' : '张开'} (${Math.round(gripperVal * 100)}%)`;
  }

  function renderEyeInHandPip() {
    const m = arm.getFrameWorldMatrix('camera_optical_frame');
    const pos = new THREE.Vector3().setFromMatrixPosition(m);
    const lookDir = new THREE.Vector3(0, 0, 1).transformDirection(m);
    const upDir = new THREE.Vector3(0, -1, 0).transformDirection(m);
    pipCam.position.copy(pos);
    pipCam.up.copy(upDir);
    pipCam.lookAt(pos.clone().add(lookDir));
    pipRenderer.render(studio.scene, pipCam);
  }

  // Controls
  const bar1 = makeButtonRow([
    { key: 'run', label: '执行完整视觉抓取', primary: true, onClick: () => startGrasp(false) },
    { key: 'step', label: '单步演练', onClick: () => startGrasp(true) },
    {
      key: 'rand',
      label: '随机摆放物块',
      onClick: () => {
        const rx = 0.34 + Math.random() * 0.24;
        const ry = -0.08 + Math.random() * 0.34;
        blockYaw = (Math.random() - 0.5) * 1.4;
        yawSlider.input.value = String(Math.round(blockYaw * DEG));
        yawSlider.val.textContent = `${Math.round(blockYaw * DEG)}°`;
        resetScene(new THREE.Vector3(rx, ry, 0.026));
        logLine(`已随机放置 ArUco 物块于 (${rx.toFixed(3)}, ${ry.toFixed(3)}) m, yaw=${Math.round(blockYaw * DEG)}°`);
      },
    },
    { key: 'reset', label: '复位场景', onClick: () => { resetScene(new THREE.Vector3(0.48, 0.14, 0.026)); logLine('场景已复位'); } },
    {
      key: 'tf',
      label: '隐藏 TF 轴',
      onClick: () => {
        showTf = !showTf;
        arm.setVisibleFrames(showTf ? ['base_link', 'tool0', 'camera_optical_frame'] : []);
        block.triad.visible = showTf;
        bar1.map.tf.textContent = showTf ? '隐藏 TF 轴' : '显示 TF 轴';
      },
    },
    {
      key: 'fov',
      label: '显示相机视锥',
      onClick: () => {
        showFov = !showFov;
        arm.setShowCameraFov(showFov);
        bar1.map.fov.textContent = showFov ? '隐藏相机视锥' : '显示相机视锥';
      },
    },
  ]);

  const bar2 = makeButtonRow([
    { key: 'ok', label: '标定状态：内参+手眼精准', primary: true, onClick: () => setCal('calibrated', 'ok') },
    { key: 'dist', label: '对比：关闭畸变矫正 (抓偏)', onClick: () => setCal('distorted', 'dist') },
    { key: 'he', label: '对比：手眼外参偏差 +36mm', onClick: () => setCal('handeye_err', 'he') },
  ]);
  function setCal(m, key) {
    calMode = m;
    ['ok', 'dist', 'he'].forEach((k) => bar2.map[k]?.classList.toggle('active', k === key));
    logLine(
      m === 'calibrated'
        ? '已切换为：标定精准模式（内参去畸变 + 手眼外参误差 < 0.5 mm）'
        : m === 'distorted'
        ? '已注入故障：关闭相机畸变矫正（k1=-0.35 导致像点偏移抓偏）'
        : '已注入故障：手眼标定外参未校准（Δx=+36mm, Δy=-20mm）'
    );
  }

  const sliderWrap = el('div', 'ib-controls');
  sliderWrap.style.cssText = 'padding:10px 14px;display:grid;grid-template-columns:1fr;gap:8px';
  const yawSlider = makeSlider('物块偏航角 yaw（末端 wrist_3 将自动对齐）', -85, 85, 1, Math.round(blockYaw * DEG), (v) => `${v}°`);
  yawSlider.input.oninput = () => {
    if (plan.running) return;
    blockYaw = Number(yawSlider.input.value) * RAD;
    yawSlider.val.textContent = `${yawSlider.input.value}°`;
    if (!attached) block.group.rotation.z = blockYaw;
  };
  sliderWrap.append(yawSlider.row);

  wrap.append(bar1.row, bar2.row, stageBox, stageBar, sliderWrap, logBox);
  container.append(wrap);

  applyRobotState();
  logLine('UR5 + Robotiq 2F-85 视觉抓取仿真已就绪（点击桌面移动 ArUco ID 582 物块）');

  let raf = 0;
  let last = performance.now();
  const loop = (now) => {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;

    if (plan.running && !plan.pausedBetweenSteps && plan.idx < plan.steps.length) {
      const step = plan.steps[plan.idx];
      plan.t += dt;
      const u = Math.min(1, plan.t / step.dur);
      // Smooth cubic ease-in-out Cartesian interpolation
      const s = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
      tcpPose = {
        x: plan.fromPose.x + (step.pose.x - plan.fromPose.x) * s,
        y: plan.fromPose.y + (step.pose.y - plan.fromPose.y) * s,
        z: plan.fromPose.z + (step.pose.z - plan.fromPose.z) * s,
        yaw: plan.fromPose.yaw + (step.pose.yaw - plan.fromPose.yaw) * s,
      };
      gripperVal = plan.fromGrip + (step.grip - plan.fromGrip) * s;
      applyRobotState();
      pushTrace(arm.getTcpWorldPosition());

      if (u >= 1) {
        step.onDone?.();
        plan.idx += 1;
        if (plan.idx >= plan.steps.length) {
          plan.running = false;
          mStage.textContent = attached ? '阶段：抓取完成' : '阶段：流程结束（已回 Home）';
        } else if (plan.stepMode) {
          plan.pausedBetweenSteps = true;
          mStage.textContent = `已暂停，点击「单步演练」进入：${plan.steps[plan.idx].name}`;
        } else {
          plan.fromPose = { ...tcpPose };
          plan.fromGrip = gripperVal;
          plan.t = 0;
          plan.steps[plan.idx].onEnter?.();
          mStage.textContent = `阶段：${plan.steps[plan.idx].name}`;
        }
      }
    }

    studio.renderer.render(studio.scene, studio.camera);
    renderEyeInHandPip();
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);

  return () => {
    cancelAnimationFrame(raf);
    pipRenderer.dispose();
    studio.dispose();
  };
}
