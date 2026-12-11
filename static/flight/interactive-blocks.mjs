/**
 * Pure-frontend interactive 3D & control-loop teaching blocks for SIM LAB.
 * Visual style strictly matches SIM LAB's restrained light surface (#f5f5f7 / #fff / #0071e3).
 */
import * as THREE from '../three.module.min.js';
import {
  PART_SPECS,
  buildQuadrotor,
  createContactShadow,
  createStudioEnvironment,
} from './quadrotor-model.mjs';
import {
  mountAirhustRosLoop,
  mountAirhustLidarApf,
  mountCSpacePruning,
  mountFsmFlow,
  mountArenaInspector,
} from './interactive-systems.mjs';
import {
  mountRosBuildDebug,
  mountGazeboSdfLab,
  mountCircleMask,
} from './interactive-foundations.mjs';
import {
  mountCameraMatrixServo,
  mountYoloLab,
} from './interactive-vision-yolo.mjs';
import {
  mountPclPipeline,
  mountRingMatching,
} from './interactive-pcl-ring.mjs';
import {
  mountEgoBspline,
  mountFlightSopSim2Real,
  mountStage5Arena,
} from './interactive-ego-mission.mjs';
import {
  mountPowerSignalFlow,
  mountSitlLoop,
} from './interactive-diagrams.mjs';
import {
  mountUr5KinematicsTf,
  mountUr5CameraCalibration,
  mountUr5HandEyeTf,
  mountUr5MoveitPlanning,
  mountUr5VisualGrasp,
} from './interactive-ur5.mjs';

const el = (tag, cls = '', text = '') => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
};

/** Attach orbit drag + wheel zoom to a Three.js canvas without external OrbitControls. */
function attachOrbit(dom, state) {
  let drag = null;
  dom.style.touchAction = 'none';
  dom.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, moved: false };
    dom.setPointerCapture(e.pointerId);
  });
  dom.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (Math.hypot(dx, dy) > 4) drag.moved = true;
    state.yaw -= dx * 0.008;
    state.pitch = Math.max(0.12, Math.min(1.42, state.pitch + dy * 0.008));
    drag.x = e.clientX;
    drag.y = e.clientY;
  });
  dom.addEventListener('pointerup', (e) => {
    if (drag && !drag.moved && state.onClick) state.onClick(e);
    drag = null;
  });
  dom.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      state.distance = Math.max(1.15, Math.min(4.8, state.distance + e.deltaY * 0.0025));
    },
    { passive: false }
  );
}

/** Setup a clean Apple-style light studio renderer inside `container`. */
function createStudioStage(container, cameraOpts = {}) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf5f5f7);

  const camera = new THREE.PerspectiveCamera(36, 1, 0.05, 50);
  camera.up.set(0, 0, 1);

  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.append(renderer.domElement);

  const envTex = createStudioEnvironment(renderer);
  scene.environment = envTex;

  scene.add(new THREE.HemisphereLight(0xffffff, 0xd8dee6, 1.35));
  const key = new THREE.DirectionalLight(0xffffff, 1.55);
  key.position.set(3.2, -3.6, 5.5);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xdcebff, 0.65);
  rim.position.set(-3.5, 2.8, 2.2);
  scene.add(rim);

  const orbit = {
    yaw: cameraOpts.yaw ?? -0.78,
    pitch: cameraOpts.pitch ?? 0.42,
    distance: cameraOpts.distance ?? 2.35,
    target: new THREE.Vector3(0, 0, cameraOpts.targetZ ?? 0.06),
    goalTarget: new THREE.Vector3(0, 0, cameraOpts.targetZ ?? 0.06),
    goalDistance: cameraOpts.distance ?? 2.35,
    onClick: null,
  };
  attachOrbit(renderer.domElement, orbit);

  const resize = () => {
    const w = container.clientWidth || 640;
    const h = container.clientHeight || 420;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  const updateCamera = (lerpK = 0.09) => {
    orbit.target.lerp(orbit.goalTarget, lerpK);
    orbit.distance += (orbit.goalDistance - orbit.distance) * lerpK * 0.7;
    const cp = Math.cos(orbit.pitch);
    camera.position.set(
      orbit.target.x + orbit.distance * cp * Math.cos(orbit.yaw),
      orbit.target.y + orbit.distance * cp * Math.sin(orbit.yaw),
      orbit.target.z + orbit.distance * Math.sin(orbit.pitch)
    );
    camera.lookAt(orbit.target);
  };

  return {
    scene,
    camera,
    renderer,
    orbit,
    updateCamera,
    dispose() {
      ro.disconnect();
      envTex.dispose();
      renderer.dispose();
      renderer.forceContextLoss?.();
    },
  };
}

/**
 * Scene 1: Quadrotor Hardware & Differential-Thrust Motion Interactive Block.
 */
function mountHardwareScene(host) {
  const wrap = el('div', 'ib-card');
  const stageBox = el('div', 'ib-stage');

  // Top-left minimal mode switch: 运动机理 | 拆解结构
  const modeBar = el('div', 'ib-float-tabs');
  const btnMotion = el('button', 'active', '运动机理');
  const btnExplode = el('button', '', '拆解结构');
  modeBar.append(btnMotion, btnExplode);
  stageBox.append(modeBar);

  // Selected part callout (only visible in explode mode when a part is chosen)
  const partCard = el('div', 'ib-part-card');
  partCard.hidden = true;
  const partName = el('strong');
  const partRole = el('span', 'ib-part-role');
  const partDesc = el('p');
  partCard.append(partName, partRole, partDesc);
  stageBox.append(partCard);

  wrap.append(stageBox);

  // Controls row (swaps cleanly between motion actions and part chips)
  const controls = el('div', 'ib-controls');
  const motionRow = el('div', 'ib-chip-row');
  const partRow = el('div', 'ib-chip-row');
  partRow.hidden = true;
  const caption = el('p', 'ib-caption');
  controls.append(motionRow, partRow, caption);
  wrap.append(controls);
  host.append(wrap);

  const studio = createStudioStage(stageBox, { yaw: -0.78, pitch: 0.38, distance: 2.35, targetZ: 0.08 });
  const quad = buildQuadrotor({ scale: 1.0, withVectors: true });
  studio.scene.add(quad.root);

  const shadow = createContactShadow(0.75);
  shadow.position.z = -0.34;
  studio.scene.add(shadow);

  // Subtle horizontal net-thrust vector arrow (visible during pitch/roll)
  const horizArrow = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 0.2), 0.55, 0xd97706, 0.11, 0.06);
  horizArrow.visible = false;
  studio.scene.add(horizArrow);

  // Motion presets: speeds in [M1(FR,CCW), M2(RL,CCW), M3(FL,CW), M4(RR,CW)]
  const MOTIONS = [
    {
      id: 'hover',
      label: '悬停平衡',
      speeds: [0.78, 0.78, 0.78, 0.78],
      tilt: [0, 0],
      zOff: 0,
      yawRate: 0,
      horiz: null,
      note: '四只桨转速相等：总升力平衡重力，相邻正反桨的反扭力矩相互抵消，机身保持水平静止。',
    },
    {
      id: 'climb',
      label: '垂直爬升',
      speeds: [1.22, 1.22, 1.22, 1.22],
      tilt: [0, 0],
      zOff: 0.16,
      yawRate: 0,
      horiz: null,
      note: '四只桨同步加速：总升力大于重力，机身沿竖直方向向上加速，姿态仍保持水平。',
    },
    {
      id: 'pitch',
      label: '俯仰前飞',
      speeds: [0.56, 1.15, 0.56, 1.15],
      tilt: [-0.26, 0],
      zOff: 0.04,
      yawRate: 0,
      horiz: new THREE.Vector3(0, 1, 0),
      note: '后两桨（M2/M4）加速、前两桨减速：机身向前低头，总升力斜向前方分解出水平拉力。',
    },
    {
      id: 'roll',
      label: '横滚右移',
      speeds: [0.56, 1.15, 1.15, 0.56],
      tilt: [0, 0.26],
      zOff: 0.04,
      yawRate: 0,
      horiz: new THREE.Vector3(1, 0, 0),
      note: '左两桨（M2/M3）加速、右两桨减速：机身向右倾斜，升力的水平分量推动飞机向右平移。',
    },
    {
      id: 'yaw',
      label: '差速偏航',
      speeds: [1.18, 1.18, 0.45, 0.45],
      tilt: [0, 0],
      zOff: 0.02,
      yawRate: -0.9,
      horiz: null,
      note: '对角同向桨（M1/M2）加速、另一组（M3/M4）减速：总升力不变，不平衡的反扭力矩带动机身原地转向。',
    },
  ];

  let mode = 'motion';
  let activeMotion = MOTIONS[0];
  let selectedPart = null;
  let explodeCur = 0;
  let explodeTarget = 0;
  let curPitch = 0, curRoll = 0, curZ = 0, curYaw = 0;

  const motionBtns = {};
  for (const m of MOTIONS) {
    const b = el('button', m.id === 'hover' ? 'active' : '', m.label);
    b.onclick = () => {
      activeMotion = m;
      for (const [k, btn] of Object.entries(motionBtns)) btn.classList.toggle('active', k === m.id);
      caption.textContent = m.note;
    };
    motionBtns[m.id] = b;
    motionRow.append(b);
  }
  caption.textContent = activeMotion.note;

  const partBtns = {};
  const selectPart = (key) => {
    selectedPart = key;
    quad.setHighlight(key);
    for (const [k, btn] of Object.entries(partBtns)) btn.classList.toggle('active', k === (key || '__all'));
    if (!key) {
      partCard.hidden = true;
      studio.orbit.goalTarget.set(0, 0, 0.14);
      studio.orbit.goalDistance = 2.95;
      caption.textContent = '点击三维模型中的任意部件或下方名称，查看它在飞行闭环中的职责。';
      return;
    }
    const spec = PART_SPECS.find((s) => s.key === key);
    if (!spec) return;
    partName.textContent = spec.name;
    partRole.textContent = spec.role;
    partDesc.textContent = spec.desc;
    partCard.hidden = false;
    caption.textContent = '';
    const center = quad.getPartCenter(key);
    studio.orbit.goalTarget.copy(center);
    studio.orbit.goalDistance = key === 'frame' || key === 'props' || key === 'motors' ? 2.55 : 2.05;
  };

  const allBtn = el('button', 'active', '全部部件');
  allBtn.onclick = () => selectPart(null);
  partBtns.__all = allBtn;
  partRow.append(allBtn);
  for (const spec of PART_SPECS) {
    const b = el('button', '', spec.name.split('（')[0].replace(' × 4', ''));
    b.onclick = () => selectPart(spec.key);
    partBtns[spec.key] = b;
    partRow.append(b);
  }

  const setMode = (next) => {
    mode = next;
    const exploded = mode === 'explode';
    btnMotion.classList.toggle('active', !exploded);
    btnExplode.classList.toggle('active', exploded);
    motionRow.hidden = exploded;
    partRow.hidden = !exploded;
    explodeTarget = exploded ? 1 : 0;
    if (!exploded) {
      selectedPart = null;
      quad.setHighlight(null);
      partCard.hidden = true;
      studio.orbit.goalTarget.set(0, 0, 0.08);
      studio.orbit.goalDistance = 2.35;
      caption.textContent = activeMotion.note;
    } else {
      selectPart(null);
    }
  };
  btnMotion.onclick = () => setMode('motion');
  btnExplode.onclick = () => setMode('explode');

  // Raycast clicking on 3D components when in explode mode
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  studio.orbit.onClick = (e) => {
    if (mode !== 'explode') return;
    const rect = studio.renderer.domElement.getBoundingClientRect();
    pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, studio.camera);
    const hits = raycaster.intersectObjects(quad.root.children, true);
    const hit = hits.find((h) => h.object.userData.partKey);
    selectPart(hit ? hit.object.userData.partKey : null);
  };

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let raf = 0;
  let last = performance.now();
  const loop = (now) => {
    if (!wrap.isConnected) {
      studio.dispose();
      return;
    }
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
    last = now;

    // Smooth damped spring toward explode target
    const k = reduced ? 1 : Math.min(1, dt * 6.5);
    explodeCur += (explodeTarget - explodeCur) * k;
    quad.setExplode(explodeCur);

    if (mode === 'motion') {
      const bob = reduced ? 0 : Math.sin(now * 0.0026) * 0.018;
      curPitch += (activeMotion.tilt[0] - curPitch) * k;
      curRoll += (activeMotion.tilt[1] - curRoll) * k;
      curZ += (activeMotion.zOff + bob - curZ) * k;
      curYaw = activeMotion.yawRate ? curYaw + activeMotion.yawRate * dt : curYaw * (1 - k);
      quad.root.position.set(0, 0, curZ);
      quad.root.rotation.set(curPitch, curRoll, curYaw, 'ZYX');
      quad.setRotorSpeeds(activeMotion.speeds, reduced ? 0 : dt, true);
      if (activeMotion.horiz) {
        horizArrow.visible = true;
        horizArrow.setDirection(activeMotion.horiz);
        horizArrow.position.set(0, 0, curZ + 0.14);
      } else {
        horizArrow.visible = false;
      }
      shadow.material.opacity = Math.max(0.25, 0.9 - curZ * 1.4);
      shadow.scale.setScalar(1 + curZ * 0.8);
    } else {
      curPitch *= 1 - k;
      curRoll *= 1 - k;
      curZ *= 1 - k;
      curYaw *= 1 - k;
      quad.root.position.set(0, 0, curZ);
      quad.root.rotation.set(curPitch, curRoll, curYaw, 'ZYX');
      quad.setRotorSpeeds([0.08, 0.08, 0.08, 0.08], reduced ? 0 : dt, false);
      horizArrow.visible = false;
      shadow.material.opacity = 0.55;
      shadow.scale.setScalar(1.05);
    }

    studio.updateCamera(reduced ? 1 : 0.1);
    studio.renderer.render(studio.scene, studio.camera);
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  return () => {
    cancelAnimationFrame(raf);
    studio.dispose();
  };
}

/**
 * Scene 2: World NED vs Body FRD Coordinate Frame + Cascade Control Step Response.
 */
function mountControlScene(host) {
  const wrap = el('div', 'ib-card');

  // Top mode tabs: 双坐标系与推力分解 | 串级控制动态响应
  const headerBar = el('div', 'ib-header-tabs');
  const tabFrame = el('button', 'active', '双坐标系与推力分解');
  const tabLoop = el('button', '', '串级控制闭环响应');
  headerBar.append(tabFrame, tabLoop);
  wrap.append(headerBar);

  // ---- Panel A: 3D NED vs Body FRD & Thrust Decomposition ----
  const panelFrame = el('div', 'ib-panel');
  const stageBox = el('div', 'ib-stage ib-stage-compact');
  const legend = el('div', 'ib-legend');
  legend.innerHTML =
    '<span><i style="background:#94a3b8"></i>世界 NED（固定：北/东/下）</span>' +
    '<span><i style="background:#0071e3"></i>机体前向 + 升力</span>' +
    '<span><i style="background:#d97706"></i>水平加速分量</span>';
  stageBox.append(legend);
  panelFrame.append(stageBox);

  const sliderGrid = el('div', 'ib-sliders');
  const makeSlider = (label, min, max, step, initial, unit = '°') => {
    const row = el('label', 'ib-slider');
    const head = el('div', 'ib-slider-head');
    const name = el('span', '', label);
    const val = el('b', '', `${initial}${unit}`);
    head.append(name, val);
    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(initial);
    row.append(head, input);
    return { row, input, val };
  };

  const sRoll = makeSlider('横滚 Roll', -25, 25, 1, 0);
  const sPitch = makeSlider('俯仰 Pitch', -25, 25, 1, -12);
  const sYaw = makeSlider('偏航 Yaw', -180, 180, 5, 0);
  const resetBtn = el('button', 'ib-reset-btn', '复位');
  sliderGrid.append(sRoll.row, sPitch.row, sYaw.row, resetBtn);
  const frameReadout = el('p', 'ib-caption');
  panelFrame.append(sliderGrid, frameReadout);
  wrap.append(panelFrame);
  host.append(wrap);

  const studio = createStudioStage(stageBox, { yaw: -0.82, pitch: 0.4, distance: 2.75, targetZ: 0.08 });
  const quad = buildQuadrotor({ scale: 0.92, withVectors: false });
  studio.scene.add(quad.root);

  // Subtle fixed World NED axes (North = +Y, East = +X, Down = -Z in Three.js)
  const worldGrid = new THREE.GridHelper(3.2, 8, 0xd4d9e2, 0xe7ebf0);
  worldGrid.rotation.x = Math.PI / 2;
  worldGrid.position.z = -0.42;
  studio.scene.add(worldGrid);

  const worldN = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -0.41), 1.15, 0x94a3b8, 0.11, 0.06);
  const worldE = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, -0.41), 1.15, 0x94a3b8, 0.11, 0.06);
  const worldD = new THREE.ArrowHelper(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 0, -0.41), 0.52, 0xb0b8c4, 0.09, 0.05);
  studio.scene.add(worldN, worldE, worldD);

  // Body forward axis attached to drone
  const bodyFwd = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 0.04), 0.92, 0x0071e3, 0.12, 0.06);
  quad.root.add(bodyFwd);

  // Live thrust & horizontal decomposition arrows in world space
  const totalLiftArrow = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, 0.06), 0.9, 0x0071e3, 0.12, 0.06);
  const horizAccArrow = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 0.06), 0.4, 0xd97706, 0.12, 0.06);
  studio.scene.add(totalLiftArrow, horizAccArrow);

  const updateFrame = () => {
    const roll = Number(sRoll.input.value);
    const pitch = Number(sPitch.input.value);
    const yaw = Number(sYaw.input.value);
    sRoll.val.textContent = `${roll}°`;
    sPitch.val.textContent = `${pitch}°`;
    sYaw.val.textContent = `${yaw}°`;

    // Convert aerospace roll/pitch/yaw (deg) to our Three.js Z-up (+Y forward, +X right)
    const r = THREE.MathUtils.degToRad(roll);
    const p = THREE.MathUtils.degToRad(pitch);
    const y = THREE.MathUtils.degToRad(-yaw);
    // Positive pitch tilts nose up (+X rotation); negative pitch tilts nose down (forward flight)
    // Positive roll tilts right wing down (-Y rotation -> +X horizontal acceleration)
    quad.root.rotation.set(p, r, y, 'ZYX');

    const thrustDir = new THREE.Vector3(0, 0, 1).applyEuler(quad.root.rotation).normalize();
    totalLiftArrow.setDirection(thrustDir);
    totalLiftArrow.setLength(0.66, 0.11, 0.055);

    // Horizontal acceleration projection (North = thrustDir.y, East = thrustDir.x)
    const axNorth = thrustDir.y * 9.81;
    const axEast = thrustDir.x * 9.81;
    const hMag = Math.hypot(thrustDir.x, thrustDir.y);
    if (hMag > 0.02) {
      horizAccArrow.visible = true;
      horizAccArrow.setDirection(new THREE.Vector3(thrustDir.x, thrustDir.y, 0).normalize());
      horizAccArrow.setLength(Math.max(0.22, hMag * 1.45), 0.12, 0.06);
    } else {
      horizAccArrow.visible = false;
    }

    frameReadout.textContent =
      `世界 NED 水平加速度：北向 ${axNorth >= 0 ? '+' : ''}${axNorth.toFixed(2)} m/s²，` +
      `东向 ${axEast >= 0 ? '+' : ''}${axEast.toFixed(2)} m/s²（机体倾斜改变升力指向，再经偏航角映射到北/东坐标）。`;
  };

  for (const s of [sRoll, sPitch, sYaw]) s.input.oninput = updateFrame;
  resetBtn.onclick = () => {
    sRoll.input.value = '0';
    sPitch.input.value = '0';
    sYaw.input.value = '0';
    updateFrame();
  };
  updateFrame();

  // ---- Panel B: Cascade Control Loop Step Response ----
  const panelLoop = el('div', 'ib-panel');
  panelLoop.hidden = true;

  const flowStrip = el('div', 'ib-flow-strip');
  for (const step of ['1. 目标位置设定值', '2. 位置/速度环解算', '3. 期望倾角（姿态环）', '4. 实测位置与 EKF 反馈']) {
    flowStrip.append(el('span', 'ib-flow-node', step));
  }
  panelLoop.append(flowStrip);

  const canvasWrap = el('div', 'ib-canvas-wrap');
  const canvas = document.createElement('canvas');
  canvas.className = 'ib-plot-canvas';
  canvasWrap.append(canvas);
  panelLoop.append(canvasWrap);

  const loopSliders = el('div', 'ib-sliders');
  const sTarget = makeSlider('目标北向位置', 1.0, 4.0, 0.5, 2.0, ' m');
  const sKp = makeSlider('比例响应 Kp', 0.6, 3.2, 0.2, 1.4, '');
  const sKd = makeSlider('微分阻尼 Kd', 0.4, 2.8, 0.2, 1.8, '');
  const sKi = makeSlider('积分纠偏 Ki', 0.0, 1.2, 0.1, 0.0, '');
  const windBtn = el('button', 'ib-reset-btn', '开启恒定逆风');
  let headwind = false;
  loopSliders.append(sTarget.row, sKp.row, sKd.row, sKi.row, windBtn);
  const loopNote = el('p', 'ib-caption');
  panelLoop.append(loopSliders, loopNote);
  wrap.append(panelLoop);

  let pidPlayT = 0;
  const drawCascade = () => {
    const target = Number(sTarget.input.value);
    const kp = Number(sKp.input.value);
    const kd = Number(sKd.input.value);
    const ki = Number(sKi.input.value);
    sTarget.val.textContent = `${target.toFixed(1)} m`;
    sKp.val.textContent = kp.toFixed(1);
    sKd.val.textContent = kd.toFixed(1);
    sKi.val.textContent = ki.toFixed(1);

    // Simulate 2nd-order quadrotor horizontal position loop (with tilt limit ±22° & optional wind)
    const dt = 0.02, steps = 400; // 8 seconds
    let pos = 0, vel = 0, pitchDeg = 0, integ = 0;
    const windAcc = headwind ? -1.15 : 0;
    const posPts = [], pitchPts = [], integPts = [];
    let maxPos = 0, settleTime = null;
    for (let i = 0; i <= steps; i++) {
      const t = i * dt;
      const err = target - pos;
      integ = Math.max(-2.5, Math.min(2.5, integ + err * dt));
      const desiredAcc = kp * err + ki * integ - kd * vel;
      const desiredPitch = Math.max(-22, Math.min(22, (-desiredAcc / 9.81) * (180 / Math.PI)));
      pitchDeg += (desiredPitch - pitchDeg) * Math.min(1, dt * 8);
      const actualAcc = -Math.tan((pitchDeg * Math.PI) / 180) * 9.81 + windAcc;
      vel += actualAcc * dt;
      pos += vel * dt;
      if (pos > maxPos) maxPos = pos;
      if (settleTime === null && Math.abs(target - pos) < 0.08 && Math.abs(vel) < 0.08) settleTime = t;
      posPts.push([t, pos]);
      pitchPts.push([t, pitchDeg]);
      integPts.push(ki * integ);
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(300, canvasWrap.clientWidth || 640);
    const h = 328;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;

    const c = canvas.getContext('2d');
    c.save();
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = '#f5f5f7';
    c.fillRect(0, 0, w, h);

    // ---- Top Vivid Physical Spring (Kp) + Damper (Kd) + Wind + Ki Track! ----
    const trackH = 86;
    c.fillStyle = '#ffffff'; c.strokeStyle = '#e2e5ec'; c.lineWidth = 1.2;
    c.beginPath(); c.roundRect(18, 8, w - 36, trackH, 12); c.fill(); c.stroke();

    const curIdx = Math.min(steps, Math.max(0, Math.floor((pidPlayT / 8.0) * steps)));
    const curPos = posPts[curIdx][1];
    const curPitch = pitchPts[curIdx][1];
    const curKiForce = integPts[curIdx];
    const maxScaleM = 4.6;
    const tx0 = 56, txSpan = w - 130;
    const xMapM = (m) => tx0 + Math.max(-0.08, Math.min(1.08, m / maxScaleM)) * txSpan;
    const goalX = xMapM(target);
    const droneX = xMapM(curPos);
    const trackY = 52;

    // Animated white/cyan headwind streaks blowing right -> left!
    if (headwind) {
      c.strokeStyle = 'rgba(2,132,199,0.34)'; c.lineWidth = 1.8;
      for (let k = 0; k < 7; k++) {
        const wy = 20 + k * 10;
        const wx = tx0 + txSpan - (((pidPlayT * 190 + k * 83) % txSpan));
        c.beginPath(); c.moveTo(wx, wy); c.lineTo(wx - 28, wy); c.stroke();
      }
      c.fillStyle = '#0284c7'; c.font = '600 10.5px -apple-system, sans-serif';
      c.fillText('← 恒定逆风吹拂', w - 116, 24);
    }

    // Origin & Target Flagpole
    c.strokeStyle = '#cbd5e1'; c.lineWidth = 1.2;
    c.beginPath(); c.moveTo(tx0, trackY + 24); c.lineTo(tx0 + txSpan, trackY + 24); c.stroke();
    c.strokeStyle = '#16a34a'; c.lineWidth = 2.2;
    c.beginPath(); c.moveTo(goalX, 18); c.lineTo(goalX, trackY + 24); c.stroke();
    c.fillStyle = '#16a34a'; c.font = '600 10.5px -apple-system, sans-serif';
    c.fillText(`目标旗杆 ${target.toFixed(1)}m`, goalX - 30, 22);

    // Coiled Helical Spring (Kp) between droneX and goalX!
    const coils = 11;
    const span = goalX - droneX;
    c.strokeStyle = '#0071e3';
    c.lineWidth = Math.max(1.2, kp * 0.95);
    c.beginPath();
    c.moveTo(droneX, trackY - 6);
    for (let j = 1; j < coils; j++) {
      const sx = droneX + (span * j) / coils;
      const sy = trackY - 6 + (j % 2 === 0 ? -6 : 6);
      c.lineTo(sx, sy);
    }
    c.lineTo(goalX, trackY - 6);
    c.stroke();

    // Hydraulic Damper Cylinder (Kd) below spring!
    const midD = (droneX + goalX) * 0.5;
    c.strokeStyle = '#64748b'; c.lineWidth = Math.max(1.2, kd * 0.85);
    c.beginPath();
    c.moveTo(droneX, trackY + 10); c.lineTo(midD - 8, trackY + 10);
    c.strokeRect(midD - 8, trackY + 5, 18, 10);
    c.moveTo(midD + 10, trackY + 10); c.lineTo(goalX, trackY + 10);
    c.stroke();

    // Integral Ki booster flame behind drone when Ki > 0!
    if (curKiForce > 0.08) {
      const fl = Math.min(32, curKiForce * 16);
      c.fillStyle = '#f59e0b';
      c.beginPath();
      c.moveTo(droneX - 18, trackY - 4);
      c.lineTo(droneX - 18 - fl, trackY);
      c.lineTo(droneX - 18, trackY + 4);
      c.closePath();
      c.fill();
    }

    // Side-profile tilting mini drone on track!
    c.save();
    c.translate(droneX, trackY);
    // Negative curPitch means nose-down forward (+X right) => positive clockwise canvas rotation!
    c.rotate((-curPitch * Math.PI) / 180);
    c.strokeStyle = '#1e293b'; c.lineWidth = 3.5;
    c.beginPath(); c.moveTo(-18, 0); c.lineTo(18, 0); c.stroke();
    c.fillStyle = '#0071e3'; c.beginPath(); c.roundRect(-7, -5, 14, 7, 3); c.fill();
    c.strokeStyle = '#0071e3'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(-22, -6); c.lineTo(-10, -6); c.moveTo(10, -6); c.lineTo(22, -6); c.stroke();
    c.restore();

    c.fillStyle = '#515154'; c.font = '10.5px -apple-system, sans-serif';
    c.fillText('蓝弹簧=Kp恢复力 · 灰液压筒=Kd刹车阻尼 · 橙尾焰=Ki抗风积分推力', 28, 86);

    const padL = 46, padR = 18, topA = 114, hA = 88, topB = 230, hB = 72;
    const plotW = w - padL - padR;

    c.font = '11px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    c.fillStyle = '#6e6e73';
    c.fillText('实测位置（蓝）与目标值（虚线） / m' + (headwind ? ' · [恒定逆风开启]' : ''), padL, topA - 8);
    const maxY = Math.max(target * 1.28, maxPos * 1.1, 2.5);
    const yPos = (v) => topA + hA - (v / maxY) * hA;
    const xT = (t) => padL + (t / 8) * plotW;

    c.strokeStyle = '#e2e5ea';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(padL, yPos(0));
    c.lineTo(w - padR, yPos(0));
    c.stroke();

    c.setLineDash([5, 4]);
    c.strokeStyle = '#94a3b8';
    c.beginPath();
    c.moveTo(padL, yPos(target));
    c.lineTo(w - padR, yPos(target));
    c.stroke();
    c.setLineDash([]);

    c.strokeStyle = '#0071e3';
    c.lineWidth = 2.2;
    c.beginPath();
    posPts.forEach(([t, v], i) => (i ? c.lineTo(xT(t), yPos(v)) : c.moveTo(xT(t), yPos(v))));
    c.stroke();

    // Live playhead dot on position curve
    c.fillStyle = '#0071e3';
    c.beginPath(); c.arc(xT(pidPlayT), yPos(curPos), 4.8, 0, Math.PI * 2); c.fill();

    c.fillStyle = '#86868b';
    c.fillText('0', 18, yPos(0) + 4);
    c.fillText(target.toFixed(1), 14, yPos(target) + 4);

    c.fillStyle = '#6e6e73';
    c.fillText('同步机身俯仰角（负=前倾加速，正=仰头刹车） / °', padL, topB - 8);
    const yZero = topB + hB / 2;
    c.strokeStyle = '#e2e5ea';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(padL, yZero);
    c.lineTo(w - padR, yZero);
    c.stroke();

    c.strokeStyle = '#d97706';
    c.lineWidth = 2;
    c.beginPath();
    pitchPts.forEach(([t, deg], i) => {
      const y = yZero - (deg / 25) * (hB / 2);
      i ? c.lineTo(xT(t), y) : c.moveTo(xT(t), y);
    });
    c.stroke();

    c.fillStyle = '#d97706';
    c.beginPath(); c.arc(xT(pidPlayT), yZero - (curPitch / 25) * (hB / 2), 4.5, 0, Math.PI * 2); c.fill();

    c.fillStyle = '#86868b';
    c.fillText('0°', 18, yZero + 4);
    c.fillText('0 s', padL, h - 6);
    c.fillText('8 s', w - padR - 20, h - 6);
    c.restore();

    const finalErr = Math.abs(target - posPts.at(-1)[1]);
    const overshoot = Math.max(0, maxPos - target);
    loopNote.textContent =
      headwind && ki < 0.05 && finalErr > 0.15
        ? `看上方弹簧轨道！逆风吹停在距离旗杆 ${finalErr.toFixed(2)} m 处（弹簧拉力恰好等于风阻，静差无法消除）。把 Ki 调到 0.6 看橙色积分尾焰把它顶回旗杆！`
        : overshoot > 0.18
          ? `看上方弹簧过冲了 ${overshoot.toFixed(2)} m：弹簧 Kp 太猛或液压阻尼筒 Kd 太弱，冲过旗杆后反复回弹！试着调大阻尼 Kd。`
          : settleTime
            ? `先前倾拉紧弹簧加速，快到旗杆时液压阻尼筒提前仰头刹车，约 ${settleTime.toFixed(1)} s 稳稳停在旗杆处。`
            : `阻尼偏大导致推进较慢；试着适度调粗弹簧 Kp。`;
  };

  windBtn.onclick = () => {
    headwind = !headwind;
    windBtn.classList.toggle('active', headwind);
    windBtn.textContent = headwind ? '关闭恒定逆风' : '开启恒定逆风';
    pidPlayT = 0;
    drawCascade();
  };
  for (const s of [sTarget, sKp, sKd, sKi]) {
    s.input.oninput = () => {
      pidPlayT = 0;
      drawCascade();
    };
  }

  const setTab = (which) => {
    const isFrame = which === 'frame';
    tabFrame.classList.toggle('active', isFrame);
    tabLoop.classList.toggle('active', !isFrame);
    panelFrame.hidden = !isFrame;
    panelLoop.hidden = isFrame;
    if (!isFrame) { pidPlayT = 0; drawCascade(); }
  };
  tabFrame.onclick = () => setTab('frame');
  tabLoop.onclick = () => setTab('loop');

  const roLoop = new ResizeObserver(() => {
    if (!panelLoop.hidden) drawCascade();
  });
  roLoop.observe(canvasWrap);

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let raf = 0;
  let last = performance.now();
  const loop = (now) => {
    if (!wrap.isConnected) {
      roLoop.disconnect();
      studio.dispose();
      return;
    }
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
    last = now;
    if (!panelFrame.hidden) {
      quad.setRotorSpeeds([0.75, 0.75, 0.75, 0.75], reduced ? 0 : dt, false);
      studio.updateCamera(reduced ? 1 : 0.12);
      studio.renderer.render(studio.scene, studio.camera);
    } else if (!reduced) {
      pidPlayT = (pidPlayT + dt * 1.15) % 8.0;
      drawCascade();
    }
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  return () => {
    cancelAnimationFrame(raf);
    roLoop.disconnect();
    studio.dispose();
  };
}

/**
 * Mount an interactive teaching block into `container`.
 * @param {HTMLElement} container
 * @param {string} sceneKey 'quadrotor-hardware' | 'quadrotor-control'
 */
export function mountInteractiveBlock(container, sceneKey) {
  container.replaceChildren();
  if (sceneKey === 'quadrotor-hardware') return mountHardwareScene(container);
  if (sceneKey === 'airhust-power-signal-flow') return mountPowerSignalFlow(container);
  if (sceneKey === 'airhust-ros-build-debug') return mountRosBuildDebug(container);
  if (sceneKey === 'airhust-sitl-loop') return mountSitlLoop(container);
  if (sceneKey === 'airhust-gazebo-sdf-lab') return mountGazeboSdfLab(container);
  if (sceneKey === 'airhust-ros-loop') return mountAirhustRosLoop(container);
  if (sceneKey === 'quadrotor-control') return mountControlScene(container);
  if (sceneKey === 'airhust-circle-mask') return mountCircleMask(container);
  if (sceneKey === 'airhust-camera-matrix-servo') return mountCameraMatrixServo(container);
  if (sceneKey === 'airhust-yolo-lab') return mountYoloLab(container);
  if (sceneKey === 'airhust-pcl-pipeline') return mountPclPipeline(container);
  if (sceneKey === 'airhust-ring-matching') return mountRingMatching(container);
  if (sceneKey === 'airhust-lidar-apf') return mountAirhustLidarApf(container);
  if (sceneKey === 'uav-cspace-pruning') return mountCSpacePruning(container);
  if (sceneKey === 'airhust-ego-bspline') return mountEgoBspline(container);
  if (sceneKey === 'airhust-flight-sop-sim2real') return mountFlightSopSim2Real(container);
  if (sceneKey === 'airhust-stage5-arena') return mountStage5Arena(container);
  if (sceneKey === 'uav-fsm-flow') return mountFsmFlow(container);
  if (sceneKey === 'uav-arena-inspector') return mountArenaInspector(container);
  if (sceneKey === 'ur5-kinematics-tf') return mountUr5KinematicsTf(container);
  if (sceneKey === 'ur5-camera-calibration') return mountUr5CameraCalibration(container);
  if (sceneKey === 'ur5-handeye-tf') return mountUr5HandEyeTf(container);
  if (sceneKey === 'ur5-moveit-planning') return mountUr5MoveitPlanning(container);
  if (sceneKey === 'ur5-visual-grasp') return mountUr5VisualGrasp(container);
  container.textContent = '未知交互模型：' + sceneKey;
  return () => {};
}
