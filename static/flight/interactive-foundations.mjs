/**
 * Chapters 2–4 Foundation Visualizers aligned with AirHUST Lectures 2–9 & Stages 1–2:
 * 1. mountRosBuildDebug ('airhust-ros-build-debug'): Catkin/CMake/.zshrc fault lab + ROS 5-level log router + Stage 1 3D stop-before-wall
 * 2. mountGazeboSdfLab ('airhust-gazebo-sdf-lab'): 3D SDF sensor mounting (RPLiDAR / MID-360 / DownCam) + min_range self-occlusion pitfall
 * 3. mountCircleMask ('airhust-circle-mask'): Stage 2 circle-flying 3 methods (Discrete / Time θ(t) / atan2+δ) + 12-bit type_mask switchboard
 */
import * as THREE from '../three.module.min.js';
import { buildQuadrotor, createContactShadow } from './quadrotor-model.mjs';
import { el, makeSlider, roundRect, prepCanvas2D, createMiniStudio, startLoop, SYS_FONT, MONO_FONT } from './interactive-studio.mjs';

/* ============================================================================
 * 1. Chapter 2 — Catkin Build / .zshrc Order / ROS 5-Level Logging + Stage 1 3D
 * ============================================================================ */
export function mountRosBuildDebug(host) {
  const wrap = el('div', 'ib-card');
  const tabs = el('div', 'ib-header-tabs');
  const tabBuild = el('button', 'active', 'Catkin 编译排错与 ROS 日志路由');
  const tabSim1 = el('button', '', '第一关三维闭环：心跳起飞与测距停障');
  tabs.append(tabBuild, tabSim1);
  wrap.append(tabs);

  // ---- Panel A: Build & .zshrc & Logging Pipeline ----
  const panelBuild = el('div', 'ib-panel');
  const faultRow = el('div', 'ib-chip-row');
  faultRow.style.padding = '12px 18px 6px';
  const logRow = el('div', 'ib-chip-row');
  logRow.style.padding = '4px 18px 10px';

  const buildWrap = el('div', 'ib-canvas-wrap');
  const buildCanvas = document.createElement('canvas');
  buildCanvas.className = 'ib-plot-canvas';
  buildWrap.append(buildCanvas);
  const capBuild = el('p', 'ib-caption');
  panelBuild.append(faultRow, logRow, buildWrap, capBuild);

  const FAULTS = [
    {
      id: 'ok',
      label: '✓ 标准配置（编译运行全通）',
      breakStage: -1,
      term: '[100%] Built target flight_node · roslaunch 成功拉起 sim + sensor + flight_node',
      fix: '构建顺序：package.xml 声明包依赖 → CMakeLists.txt 查找头文件并链接库 → source setup.zsh 在 export 之前生效。',
    },
    {
      id: 'find_pkg',
      label: '漏写 find_package(drone_backend)',
      breakStage: 1,
      term: 'fatal error: drone_backend/DroneState.h: No such file or directory',
      fix: '第一关典型报错：CMakeLists.txt 的 find_package(catkin REQUIRED COMPONENTS ...) 漏填 drone_backend，导致头文件目录未加入 ${catkin_INCLUDE_DIRS}。',
    },
    {
      id: 'link_lib',
      label: '漏写 target_link_libraries',
      breakStage: 2,
      term: 'undefined reference to `ros::init(int&, char**, std::string const&, unsigned int)`',
      fix: '编译期通过但链接期失败：写了 add_executable(flight_node ...) 却漏写 target_link_libraries(flight_node ${catkin_LIBRARIES})。',
    },
    {
      id: 'zshrc',
      label: '.zshrc 中 setup.zsh 写在 export 后面',
      breakStage: 3,
      term: 'RLException: [iris.launch] is neither a launch file in package [px4] ... Resource not found: px4',
      fix: '第 8 讲与第 4 关头号真坑：catkin 的 setup.zsh 会重置 ROS_PACKAGE_PATH！必须把 source devel/setup.zsh 放在 export ROS_PACKAGE_PATH=...:~/PX4-Autopilot 之前。',
    },
  ];

  const LOG_LEVELS = [
    { id: 'DEBUG', idx: 0, stdout: true, stderr: false, col: '#64748b' },
    { id: 'INFO', idx: 1, stdout: true, stderr: false, col: '#0071e3' },
    { id: 'WARN', idx: 2, stdout: false, stderr: true, col: '#d97706' },
    { id: 'ERROR', idx: 3, stdout: false, stderr: true, col: '#ef4444' },
    { id: 'FATAL', idx: 4, stdout: false, stderr: true, col: '#991b1b' },
  ];

  let curFault = FAULTS[0];
  let emitLvl = LOG_LEVELS[1];
  let minFilterIdx = 1; // default ROS threshold = INFO

  const faultBtns = FAULTS.map((f, i) => {
    const b = el('button', i === 0 ? 'active' : '', f.label);
    b.onclick = () => {
      curFault = f;
      faultBtns.forEach((btn, j) => btn.classList.toggle('active', i === j));
      drawBuild();
    };
    faultRow.append(b);
    return b;
  });

  const logBtns = LOG_LEVELS.map((lv, i) => {
    const b = el('button', i === 1 ? 'active' : '', `发日志: ${lv.id}`);
    b.onclick = () => {
      emitLvl = lv;
      logBtns.forEach((btn, j) => btn.classList.toggle('active', i === j));
      drawBuild();
    };
    logRow.append(b);
    return b;
  });
  const btnToggleDebugFilter = el('button', '', 'rqt_logger_level: INFO (默认屏蔽 DEBUG)');
  btnToggleDebugFilter.onclick = () => {
    minFilterIdx = minFilterIdx === 1 ? 0 : 1;
    btnToggleDebugFilter.classList.toggle('active', minFilterIdx === 0);
    btnToggleDebugFilter.textContent =
      minFilterIdx === 0 ? 'rqt_logger_level: DEBUG (放行全部级别)' : 'rqt_logger_level: INFO (默认屏蔽 DEBUG)';
    drawBuild();
  };
  logRow.append(btnToggleDebugFilter);

  function drawBuild() {
    const { ctx: c, w, h } = prepCanvas2D(buildCanvas, buildWrap, 265);
    const pad = 20;
    const stages = [
      { t: '1. package.xml', s: '<depend>drone_backend' },
      { t: '2. CMake 编译', s: 'find_package + include' },
      { t: '3. LD 链接产物', s: 'devel/lib/flight_node' },
      { t: '4. 环境寻址启动', s: 'setup.zsh → export PX4' },
    ];
    const gap = 14;
    const boxW = (w - pad * 2 - gap * 3) / 4;
    const topY = 18, boxH = 74;

    stages.forEach((st, idx) => {
      const x = pad + idx * (boxW + gap);
      const broken = curFault.breakStage === idx;
      const blockedAfter = curFault.breakStage >= 0 && idx > curFault.breakStage;
      c.fillStyle = broken ? '#fef2f2' : blockedAfter ? '#f1f5f9' : '#ffffff';
      c.strokeStyle = broken ? '#ef4444' : blockedAfter ? '#cbd5e1' : '#0071e3';
      c.lineWidth = broken ? 2 : 1.3;
      roundRect(c, x, topY, boxW, boxH, 11);
      c.fill(); c.stroke();

      c.fillStyle = broken ? '#dc2626' : blockedAfter ? '#94a3b8' : '#1d1d1f';
      c.font = `600 12px ${SYS_FONT}`;
      c.fillText(st.t, x + 10, topY + 26);
      c.fillStyle = broken ? '#b91c1c' : '#6e6e73';
      c.font = `10.5px ${MONO_FONT}`;
      c.fillText(broken ? '✕ 此处中断！' : st.s, x + 10, topY + 50);

      if (idx < 3) {
        const ax = x + boxW + 3;
        c.strokeStyle = curFault.breakStage >= 0 && idx >= curFault.breakStage ? '#cbd5e1' : '#0071e3';
        c.lineWidth = 1.8;
        c.beginPath();
        c.moveTo(ax, topY + boxH / 2);
        c.lineTo(ax + gap - 6, topY + boxH / 2);
        c.stroke();
      }
    });

    // Terminal output bar
    const termY = 104, termH = 44;
    c.fillStyle = curFault.breakStage >= 0 ? '#fff1f2' : '#ffffff';
    c.strokeStyle = curFault.breakStage >= 0 ? '#fecdd3' : '#e2e5ec';
    c.lineWidth = 1;
    roundRect(c, pad, termY, w - pad * 2, termH, 10);
    c.fill(); c.stroke();
    c.fillStyle = curFault.breakStage >= 0 ? '#be123c' : '#0071e3';
    c.font = `11.5px ${MONO_FONT}`;
    c.fillText(`$ ${curFault.term}`, pad + 12, termY + 27);

    // Bottom: ROS 5-level logging stream router (Lecture 4 slide 24!)
    const logY = 164, logH = 84;
    c.fillStyle = '#ffffff';
    c.strokeStyle = '#e2e5ec';
    roundRect(c, pad, logY, w - pad * 2, logH, 12);
    c.fill(); c.stroke();

    const passed = emitLvl.idx >= minFilterIdx;
    c.fillStyle = '#1d1d1f';
    c.font = `600 12px ${SYS_FONT}`;
    c.fillText(`ROS_${emitLvl.id}_STREAM 路由透视`, pad + 14, logY + 24);
    c.fillStyle = passed ? emitLvl.col : '#94a3b8';
    c.font = `500 11.5px ${SYS_FONT}`;
    c.fillText(
      passed
        ? `✓ 高于当前日志阈值，已放行分发至对应通道：`
        : `⊘ 被当前 INFO 阈值拦截（需在 rqt_logger_level 中切为 Debug 才会输出）`,
      pad + 14,
      logY + 48
    );

    const sinks = [
      { name: '终端 stdout', on: passed && emitLvl.stdout },
      { name: '终端 stderr', on: passed && emitLvl.stderr },
      { name: '话题 /rosout (rqt_console)', on: passed },
      { name: '磁盘 ~/.ros/log/*.log', on: passed },
    ];
    const sw = (w - pad * 2 - 28 - 30) / 4;
    sinks.forEach((sk, idx) => {
      const sx = pad + 14 + idx * (sw + 10);
      const sy = logY + 56;
      c.fillStyle = sk.on ? '#eff6ff' : '#f5f5f7';
      c.strokeStyle = sk.on ? '#0071e3' : '#e2e5ec';
      roundRect(c, sx, sy, sw, 22, 6);
      c.fill(); c.stroke();
      c.fillStyle = sk.on ? '#0071e3' : '#94a3b8';
      c.font = `600 10.5px ${SYS_FONT}`;
      c.fillText(`${sk.on ? '● ' : '○ '}${sk.name}`, sx + 8, sy + 15);
    });

    capBuild.textContent = curFault.fix;
  }

  // ---- Panel B: Stage 1 3D Heartbeat Takeoff & <0.5m Obstacle Auto-Land ----
  const panelSim1 = el('div', 'ib-panel');
  panelSim1.hidden = true;
  const split = el('div', 'ib-split');
  const leftPane = el('div', 'ib-split-pane');
  const busCanvas = document.createElement('canvas');
  busCanvas.className = 'ib-bus-canvas';
  leftPane.append(busCanvas);
  const rightStage = el('div', 'ib-split-pane ib-stage ib-stage-compact');
  const leg1 = el('div', 'ib-legend');
  leg1.innerHTML = '<span><i style="background:#0071e3"></i>第一关无人机</span><span><i style="background:#ef4444"></i>前向测距射线</span><span><i style="background:#64748b"></i>接近障碍墙</span>';
  rightStage.append(leg1);
  split.append(leftPane, rightStage);

  const s1Sliders = el('div', 'ib-sliders');
  const sPubMs = makeSlider('设定点发布间隔 (心跳要求 <500ms)', 50, 750, 25, 50, (v) => `${v} ms (${Math.round(1000 / Number(v))} Hz)`);
  const sStopDist = makeSlider('触发降落距离阈值', 0.25, 1.0, 0.05, 0.50, (v) => `< ${Number(v).toFixed(2)} m`);
  const btnRestart1 = el('button', 'ib-reset-btn', '重新执行第一关');
  s1Sliders.append(sPubMs.row, sStopDist.row, btnRestart1);
  const capSim1 = el('p', 'ib-caption');
  panelSim1.append(split, s1Sliders, capSim1);

  wrap.append(panelBuild, panelSim1);
  host.append(wrap);

  const studio = createMiniStudio(rightStage, { yaw: -1.18, pitch: 0.45, distance: 5.8, tx: 0.0, ty: 1.3, tz: 0.85 });
  const grid = new THREE.GridHelper(8, 8, 0xcbd2dc, 0xe4e8ef);
  grid.rotation.x = Math.PI / 2;
  studio.scene.add(grid);
  const quad = buildQuadrotor({ scale: 0.68 });
  studio.scene.add(quad.root);
  const shadow = createContactShadow(0.5);
  studio.scene.add(shadow);

  const wallMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.8, 0.24, 2.2),
    new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.55, transparent: true, opacity: 0.65 })
  );
  const rayLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
    new THREE.LineBasicMaterial({ color: 0xef4444 })
  );
  studio.scene.add(wallMesh, rayLine);

  const s1 = { alt: 0, droneX: 0, wallX: 2.6, mode: 'AUTO.TAKEOFF', armed: true, doneLand: false };
  const resetS1 = () => {
    s1.alt = 0; s1.droneX = 0; s1.wallX = 2.6; s1.mode = 'AUTO.TAKEOFF'; s1.armed = true; s1.doneLand = false;
  };
  btnRestart1.onclick = resetS1;
  sPubMs.input.oninput = () => { sPubMs.val.textContent = sPubMs.fmt(sPubMs.input.value); };
  sStopDist.input.oninput = () => { sStopDist.val.textContent = sStopDist.fmt(sStopDist.input.value); };

  const roBuild = new ResizeObserver(() => { if (!panelBuild.hidden) drawBuild(); });
  roBuild.observe(buildWrap);
  drawBuild();

  tabBuild.onclick = () => {
    tabBuild.classList.add('active'); tabSim1.classList.remove('active');
    panelBuild.hidden = false; panelSim1.hidden = true;
    drawBuild();
  };
  tabSim1.onclick = () => {
    tabSim1.classList.add('active'); tabBuild.classList.remove('active');
    panelSim1.hidden = false; panelBuild.hidden = true;
  };

  return startLoop(
    wrap,
    (dt) => {
      if (panelSim1.hidden) return;
      const pubMs = Number(sPubMs.input.value);
      const stopD = Number(sStopDist.input.value);
      const setpointOk = pubMs <= 500;
      const obsDist = Math.max(0.08, s1.wallX - 0.12 - s1.droneX);

      if (!setpointOk && !s1.doneLand) {
        s1.mode = 'HOLD (心跳超时!)';
      } else if (s1.doneLand) {
        s1.alt = Math.max(0, s1.alt - dt * 0.95);
        s1.mode = s1.alt <= 0.02 ? 'DISARMED' : 'AUTO.LAND';
        s1.armed = s1.alt > 0.02;
      } else if (s1.alt < 1.48) {
        s1.mode = 'AUTO.TAKEOFF';
        s1.alt = Math.min(1.5, s1.alt + dt * 0.85);
      } else {
        s1.mode = 'CRUISE_1.5M';
        s1.droneX = Math.min(s1.wallX - 0.2, s1.droneX + dt * 0.55);
        if (obsDist < stopD) s1.doneLand = true;
      }

      quad.root.position.set(0, s1.droneX, Math.max(0.06, s1.alt));
      quad.setRotorSpeeds(s1.armed ? [0.95, 0.95, 0.95, 0.95] : [0, 0, 0, 0], dt, false);
      shadow.position.set(0, s1.droneX, 0.01);
      wallMesh.position.set(0, s1.wallX, 1.1);

      rayLine.visible = s1.alt > 0.3;
      rayLine.geometry.setFromPoints([
        new THREE.Vector3(0, s1.droneX + 0.12, s1.alt),
        new THREE.Vector3(0, s1.wallX - 0.12, s1.alt),
      ]);
      studio.renderer.render(studio.scene, studio.camera);

      // Draw left DroneState.msg HUD
      const { ctx: c, w, h } = prepCanvas2D(busCanvas, leftPane, leftPane.clientHeight || 380);
      const card = (y, ch, title, lines, accent = '#e2e5ec') => {
        c.fillStyle = '#fff'; c.strokeStyle = accent; c.lineWidth = 1.3;
        roundRect(c, 16, y, w - 32, ch, 11); c.fill(); c.stroke();
        c.fillStyle = '#1d1d1f'; c.font = `600 12px ${SYS_FONT}`;
        c.fillText(title, 28, y + 22);
        lines.forEach((ln, i) => {
          c.fillStyle = ln.col || '#515154';
          c.font = `11.5px ${MONO_FONT}`;
          c.fillText(ln.txt, 28, y + 44 + i * 20);
        });
      };
      card(18, 112, '↑ /drone/state (drone_backend/DroneState)', [
        { txt: `bool armed:       ${s1.armed}`, col: s1.armed ? '#16a34a' : '#64748b' },
        { txt: `string mode:      "${s1.mode}"`, col: '#0071e3' },
        { txt: `float32 altitude: ${s1.alt.toFixed(2)} m  |  setpoint_ok: ${setpointOk}`, col: setpointOk ? '#1d1d1f' : '#dc2626' },
      ], setpointOk ? '#e2e5ec' : '#ef4444');

      card(144, 92, '↑ /drone/sensor/obstacle_distance (Float32)', [
        { txt: `data: ${obsDist.toFixed(2)} m   (阈值 ${stopD.toFixed(2)} m)`, col: obsDist < stopD ? '#dc2626' : '#1d1d1f' },
        { txt: obsDist < stopD ? '⚡ 已触发 < 阈值：切换降落目标 z = 0.0m！' : '安全净空内，保持 z = 1.50m 向前推进', col: obsDist < stopD ? '#dc2626' : '#6e6e73' },
      ], obsDist < stopD ? '#f59e0b' : '#e2e5ec');

      card(250, 96, '↓ /drone/setpoint (geometry_msgs/PoseStamped)', [
        { txt: `pose.position.z = ${s1.doneLand ? '0.00' : '1.50'} m  @ ${Math.round(1000 / pubMs)} Hz` },
        { txt: setpointOk ? '✓ 满足 500ms 心跳要求' : '✕ 间隔 > 500ms：后端拒绝执行设定点！', col: setpointOk ? '#16a34a' : '#dc2626' },
      ]);

      capSim1.textContent = !setpointOk
        ? `⚠ 当前发送间隔 ${pubMs} ms 超过 500 ms 心跳上限，DroneState.setpoint_ok 变为 false，无人机进入保护悬停！`
        : s1.doneLand
          ? `✓ 测距传感器读数 ${obsDist.toFixed(2)} m 小于阈值 ${stopD.toFixed(2)} m，节点自动下发 z=0 完成安全降落上锁！`
          : `第一关阶段二运行中：维持 ${pubMs} ms 心跳升至 1.5 m，实时监听 /drone/sensor/obstacle_distance（当前 ${obsDist.toFixed(2)} m）。`;
    },
    () => {
      roBuild.disconnect();
      studio.dispose();
    }
  );
}

/* ============================================================================
 * 2. Chapter 3 — Gazebo .sdf Sensor Mounting & RPLiDAR min_range Self-Occlusion
 * ============================================================================ */
export function mountGazeboSdfLab(host) {
  const wrap = el('div', 'ib-card');
  const stageBox = el('div', 'ib-stage');
  const legend = el('div', 'ib-legend');
  legend.innerHTML =
    '<span><i style="background:#0071e3"></i>有效外部激光束</span>' +
    '<span><i style="background:#ef4444"></i>min_range 过小误扫自身机架！</span>' +
    '<span><i style="background:#16a34a"></i>下视相机视锥</span>';
  stageBox.append(legend);

  const tfCard = el('div', 'ib-part-card');
  const tfTitle = el('strong', '', 'SDF 传感器与 TF 树状态');
  const tfRole = el('span', 'ib-part-role');
  const tfDesc = el('p');
  tfCard.append(tfTitle, tfRole, tfDesc);
  stageBox.append(tfCard);

  const controls = el('div', 'ib-controls');
  const chipRow = el('div', 'ib-chip-row');
  const sliderGrid = el('div', 'ib-sliders');
  const sMinRange = makeSlider('rplidar <min> 最小测距盲区', 0.15, 0.65, 0.05, 0.40, (v) => `${Number(v).toFixed(2)} m`);
  const btnBugPreset = el('button', 'ib-reset-btn', '复现 min=0.20m 扫机臂故障');
  sliderGrid.append(sMinRange.row, btnBugPreset);
  const caption = el('p', 'ib-caption');
  controls.append(chipRow, sliderGrid, caption);
  wrap.append(stageBox, controls);
  host.append(wrap);

  const state = { rplidar: true, mid360: false, downCam: true, tfOk: true };
  const makeToggle = (key, label) => {
    const b = el('button', state[key] ? 'active' : '', label);
    b.onclick = () => {
      state[key] = !state[key];
      b.classList.toggle('active', state[key]);
    };
    chipRow.append(b);
    return b;
  };
  makeToggle('rplidar', '挂载 2D RPLiDAR (/laser/scan)');
  makeToggle('mid360', '挂载 Livox MID-360 (-7°~53°)');
  makeToggle('downCam', '挂载下视相机 (/usb_cam)');
  makeToggle('tfOk', '发布静态 TF: base_link → rplidar_link');

  btnBugPreset.onclick = () => {
    const isBug = Number(sMinRange.input.value) < 0.30;
    sMinRange.input.value = isBug ? '0.40' : '0.20';
    sMinRange.val.textContent = sMinRange.fmt(sMinRange.input.value);
    btnBugPreset.classList.toggle('active', !isBug);
    btnBugPreset.textContent = !isBug ? '恢复 min=0.40m 正常配置' : '复现 min=0.20m 扫机臂故障';
  };
  sMinRange.input.oninput = () => {
    sMinRange.val.textContent = sMinRange.fmt(sMinRange.input.value);
    const bug = Number(sMinRange.input.value) < 0.33;
    btnBugPreset.classList.toggle('active', bug);
    btnBugPreset.textContent = bug ? '恢复 min=0.40m 正常配置' : '复现 min=0.20m 扫机臂故障';
  };

  const studio = createMiniStudio(stageBox, { yaw: -0.85, pitch: 0.52, distance: 5.6, tx: 0.2, ty: 0.6, tz: 0.9 });
  const grid = new THREE.GridHelper(10, 10, 0xcbd2dc, 0xe4e8ef);
  grid.rotation.x = Math.PI / 2;
  studio.scene.add(grid);

  const quad = buildQuadrotor({ scale: 0.95 });
  const droneZ = 1.15;
  quad.root.position.set(0, 0, droneZ);
  studio.scene.add(quad.root);
  studio.scene.add(createContactShadow(0.65));

  // External obstacle pillars in Gazebo world
  const PILLARS = [
    { x: 2.1, y: 0.5, r: 0.32, h: 2.3 },
    { x: 1.7, y: -1.35, r: 0.36, h: 2.3 },
  ];
  const matPil = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.55, transparent: true, opacity: 0.5 });
  for (const p of PILLARS) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(p.r, p.r, p.h, 24), matPil);
    m.rotation.x = Math.PI / 2;
    m.position.set(p.y, p.x, p.h / 2);
    studio.scene.add(m);
  }

  // Downward camera frustum cone
  const camCone = new THREE.Mesh(
    new THREE.ConeGeometry(0.62, droneZ - 0.08, 4, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x16a34a, wireframe: true, transparent: true, opacity: 0.45 })
  );
  camCone.rotation.x = -Math.PI / 2;
  camCone.rotation.y = Math.PI / 4;
  camCone.position.set(0, 0, (droneZ - 0.08) / 2);
  studio.scene.add(camCone);

  // MID-360 dome (-7° to +53° hemisphere shell)
  const midDome = new THREE.Mesh(
    new THREE.SphereGeometry(1.45, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.54),
    new THREE.MeshBasicMaterial({ color: 0x0071e3, wireframe: true, transparent: true, opacity: 0.18 })
  );
  midDome.rotation.x = Math.PI / 2;
  midDome.position.set(0, 0, droneZ + 0.08);
  studio.scene.add(midDome);

  // Min-range blind zone ring + dynamic laser rays group
  const blindRing = new THREE.Mesh(
    new THREE.RingGeometry(0.96, 1.0, 48),
    new THREE.MeshBasicMaterial({ color: 0xd97706, side: THREE.DoubleSide, transparent: true, opacity: 0.7 })
  );
  blindRing.position.set(0, 0, droneZ + 0.02);
  const raysGroup = new THREE.Group();
  studio.scene.add(blindRing, raysGroup);

  function rebuildRays(minR) {
    raysGroup.clear();
    if (!state.rplidar || !state.tfOk) return { minMeasured: Infinity, selfHit: false };
    let minMeasured = Infinity;
    let selfHit = false;
    const armAngles = [Math.PI * 0.25, Math.PI * 0.75, -Math.PI * 0.75, -Math.PI * 0.25];

    for (let deg = 0; deg < 360; deg += 10) {
      const a = (deg * Math.PI) / 180;
      const dx = Math.cos(a), dy = Math.sin(a);
      // Check if minR < 0.33 and ray aligns near one of the 4 rotor/arm tips (~0.24..0.32m)
      const hitsArm = minR < 0.33 && armAngles.some((aa) => Math.abs(Math.atan2(Math.sin(a - aa), Math.cos(a - aa))) < 0.22);
      let hitDist = 3.2;
      let hitExternal = false;

      if (hitsArm) {
        hitDist = 0.24;
        selfHit = true;
      } else {
        for (const p of PILLARS) {
          // Ray-circle intersection in XY
          const proj = p.x * dx + p.y * dy;
          if (proj > 0) {
            const perp2 = p.x * p.x + p.y * p.y - proj * proj;
            if (perp2 < p.r * p.r) {
              const d = proj - Math.sqrt(p.r * p.r - perp2);
              if (d >= minR && d < hitDist) {
                hitDist = d;
                hitExternal = true;
              }
            }
          }
        }
      }
      if (hitDist < minMeasured && (hitsArm || hitExternal)) minMeasured = hitDist;

      if (hitsArm || hitExternal || deg % 30 === 0) {
        const col = hitsArm ? 0xef4444 : hitExternal ? 0x0071e3 : 0xcbd5e1;
        const line = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(dy * minR, dx * minR, droneZ + 0.03),
            new THREE.Vector3(dy * hitDist, dx * hitDist, droneZ + 0.03),
          ]),
          new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: hitsArm || hitExternal ? 0.85 : 0.32 })
        );
        raysGroup.add(line);
      }
    }
    return { minMeasured, selfHit };
  }

  return startLoop(
    wrap,
    (dt) => {
      quad.setRotorSpeeds([0.85, 0.85, 0.85, 0.85], dt, false);
      const minR = Number(sMinRange.input.value);
      blindRing.visible = state.rplidar;
      blindRing.scale.setScalar(minR);
      blindRing.material.color.setHex(minR < 0.33 ? 0xef4444 : 0x0071e3);
      camCone.visible = state.downCam;
      midDome.visible = state.mid360;

      const { minMeasured, selfHit } = rebuildRays(minR);
      if (!state.tfOk) {
        tfRole.textContent = '✕ RViz TF Error: No transform [rplidar_link] → [base_link]';
        tfRole.style.color = '#dc2626';
        tfDesc.textContent = 'launch 文件漏起 tf_2Dlidar 静态变换发布器，RViz 无法确定雷达在机体上的安装位置，点云全部丢弃！';
      } else if (selfHit) {
        tfRole.textContent = `⚠ 自遮挡故障：/laser/scan 最小距离 = ${minMeasured.toFixed(2)} m（扫到自家机臂！）`;
        tfRole.style.color = '#dc2626';
        tfDesc.textContent = '第 9 讲经典真坑：rplidar 默认 min=0.20m 小于桨尖半径（0.32m），四道红光打在自身机架上，避障节点误以为四面贴墙原地锁死！';
      } else {
        tfRole.textContent = `✓ TF 树完整 · 最近外部障碍测量 = ${Number.isFinite(minMeasured) ? minMeasured.toFixed(2) + ' m' : 'inf'}`;
        tfRole.style.color = '#0071e3';
        tfDesc.textContent = `盲区圆 min=${minR.toFixed(2)}m 已越过自身桨叶外缘${state.mid360 ? '（MID-360 建图同理设 min_range=0.8m）' : ''}，外部圆柱点云清晰无自干扰。`;
      }
      caption.textContent =
        '提示：在 Gazebo 中拖动摆好圆柱障碍并 Save World As 后，务必打开 .world 文件删干净包含的 iris 模型块，否则下次 launch spawn_model 会因重名冲突报错。';

      studio.renderer.render(studio.scene, studio.camera);
    },
    () => studio.dispose()
  );
}

/* ============================================================================
 * 3. Chapter 4 — Stage 2 Circle-Flying 3 Methods + 12-Bit type_mask Switchboard
 * ============================================================================ */
export function mountCircleMask(host) {
  const wrap = el('div', 'ib-card');
  const tabs = el('div', 'ib-header-tabs');
  const tabCircle = el('button', 'active', '第二关绕圈三方案三维对比（离散 / 时间 / atan2 前视）');
  const tabMask = el('button', '', 'PositionTarget.type_mask 12位交互拨码器');
  tabs.append(tabCircle, tabMask);
  wrap.append(tabs);

  // ---- Panel A: 3D Circle Flying Comparison ----
  const panelCircle = el('div', 'ib-panel');
  const stageBox = el('div', 'ib-stage ib-stage-compact');
  const legend = el('div', 'ib-legend');
  legend.innerHTML =
    '<span><i style="background:#94a3b8"></i>理想目标圆周</span>' +
    '<span><i style="background:#d97706"></i>当前发送目标点</span>' +
    '<span><i style="background:#0071e3"></i>飞机真实轨迹</span>';
  stageBox.append(legend);

  const methodRow = el('div', 'ib-chip-row');
  methodRow.style.padding = '12px 18px 0';
  const btnA = el('button', 'active', '方案 A：离散 N 等分航点');
  const btnB = el('button', '', '方案 B：时间参数 θ(t)=θ₀+ωt');
  const btnC = el('button', '', '方案 C：atan2 实时方位 + 前视角 δ');
  const btnClampMode = el('button', '', '限速对比：合速度向量等比限幅');
  methodRow.append(btnA, btnB, btnC, btnClampMode);

  const cSliders = el('div', 'ib-sliders');
  const sParam = makeSlider('离散等分点数 N', 4, 20, 1, 8, (v) => `${v} 点`);
  const sRadius = makeSlider('YAML 绕圈半径 r', 1.0, 2.2, 0.1, 1.6, (v) => `${Number(v).toFixed(1)} m`);
  cSliders.append(sParam.row, sRadius.row);
  const capCircle = el('p', 'ib-caption');
  panelCircle.append(stageBox, methodRow, cSliders, capCircle);

  // ---- Panel B: 12-Bit type_mask Switchboard ----
  const panelMask = el('div', 'ib-panel');
  panelMask.hidden = true;
  const presetRow = el('div', 'ib-chip-row');
  presetRow.style.padding = '12px 18px 8px';
  const bitRow = el('div', 'ib-chip-row');
  bitRow.style.padding = '4px 18px 10px';
  const maskCanvasWrap = el('div', 'ib-canvas-wrap');
  const maskCanvas = document.createElement('canvas');
  maskCanvas.className = 'ib-plot-canvas';
  maskCanvasWrap.append(maskCanvas);
  const capMask = el('p', 'ib-caption');
  panelMask.append(presetRow, bitRow, maskCanvasWrap, capMask);

  wrap.append(panelCircle, panelMask);
  host.append(wrap);

  // Setup 3D Circle Stage
  const studio = createMiniStudio(stageBox, { yaw: -1.1, pitch: 0.78, distance: 6.8, tx: 0.0, ty: 1.6, tz: 1.0 });
  const grid = new THREE.GridHelper(10, 10, 0xcbd2dc, 0xe4e8ef);
  grid.rotation.x = Math.PI / 2;
  studio.scene.add(grid);

  const quad = buildQuadrotor({ scale: 0.65 });
  studio.scene.add(quad.root);
  const targetBall = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), new THREE.MeshBasicMaterial({ color: 0xd97706 }));
  studio.scene.add(targetBall);

  const refGroup = new THREE.Group();
  studio.scene.add(refGroup);
  let trailLine = null;
  let trail = [];

  const cState = {
    mode: 'A', // 'A' | 'B' | 'C'
    perAxisClamp: false,
    x: 1.6 + 1.6,
    y: 0,
    z: 1.3,
    vx: 0,
    vy: 0,
    t: 0,
    wpIdx: 0,
    cumAngle: 0,
    lastPhi: 0,
  };

  function rebuildRefCircle() {
    refGroup.clear();
    const r = Number(sRadius.input.value);
    const cx = 1.6, cy = 0;
    const pts = [];
    for (let i = 0; i <= 96; i++) {
      const th = (i / 96) * Math.PI * 2;
      pts.push(new THREE.Vector3(cy + r * Math.sin(th), cx + r * Math.cos(th), cState.z));
    }
    const ring = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineDashedMaterial({ color: 0x94a3b8, dashSize: 0.16, gapSize: 0.1 })
    );
    ring.computeLineDistances();
    refGroup.add(ring);

    if (cState.mode === 'A') {
      const N = Math.round(Number(sParam.input.value));
      for (let k = 0; k < N; k++) {
        const th = (k / N) * Math.PI * 2;
        const d = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), new THREE.MeshBasicMaterial({ color: 0x64748b }));
        d.position.set(cy + r * Math.sin(th), cx + r * Math.cos(th), cState.z);
        refGroup.add(d);
      }
    }
  }

  function switchMethod(m) {
    cState.mode = m;
    const r = Number(sRadius.input.value);
    cState.x = 1.6 + r; cState.y = 0; cState.vx = 0; cState.vy = 0;
    cState.t = 0; cState.wpIdx = 1; cState.cumAngle = 0; cState.lastPhi = 0;
    trail = [];
    btnA.classList.toggle('active', m === 'A');
    btnB.classList.toggle('active', m === 'B');
    btnC.classList.toggle('active', m === 'C');

    if (m === 'A') {
      sParam.row.querySelector('span').textContent = '离散等分点数 N';
      sParam.input.min = '4'; sParam.input.max = '20'; sParam.input.step = '1'; sParam.input.value = '6';
      sParam.fmt = (v) => `${v} 点`;
    } else if (m === 'B') {
      sParam.row.querySelector('span').textContent = '绕圈目标周期 T';
      sParam.input.min = '3.5'; sParam.input.max = '14'; sParam.input.step = '0.5'; sParam.input.value = '4.5';
      sParam.fmt = (v) => `${Number(v).toFixed(1)} s`;
    } else {
      sParam.row.querySelector('span').textContent = '前视引导角 δ';
      sParam.input.min = '12'; sParam.input.max = '65'; sParam.input.step = '2'; sParam.input.value = '28';
      sParam.fmt = (v) => `${v}°`;
    }
    sParam.val.textContent = sParam.fmt(sParam.input.value);
    rebuildRefCircle();
  }

  btnA.onclick = () => switchMethod('A');
  btnB.onclick = () => switchMethod('B');
  btnC.onclick = () => switchMethod('C');
  btnClampMode.onclick = () => {
    cState.perAxisClamp = !cState.perAxisClamp;
    btnClampMode.classList.toggle('active', cState.perAxisClamp);
    btnClampMode.textContent = cState.perAxisClamp ? '限速对比：分轴独立限幅 (斜飞超速畸变!)' : '限速对比：合速度向量等比限幅';
  };
  sParam.input.oninput = () => {
    sParam.val.textContent = sParam.fmt(sParam.input.value);
    trail = [];
    rebuildRefCircle();
  };
  sRadius.input.oninput = () => {
    sRadius.val.textContent = sRadius.fmt(sRadius.input.value);
    trail = [];
    rebuildRefCircle();
  };
  switchMethod('A');

  // ---- 12-bit type_mask logic ----
  const BITS = [
    { bit: 1, val: 1, name: 'x' },
    { bit: 2, val: 2, name: 'y' },
    { bit: 3, val: 4, name: 'z' },
    { bit: 4, val: 8, name: 'vx' },
    { bit: 5, val: 16, name: 'vy' },
    { bit: 6, val: 32, name: 'vz' },
    { bit: 7, val: 64, name: 'ax' },
    { bit: 8, val: 128, name: 'ay' },
    { bit: 9, val: 256, name: 'az' },
    { bit: 10, val: 512, name: 'force(置0)' },
    { bit: 11, val: 1024, name: 'yaw' },
    { bit: 12, val: 2048, name: 'yaw_rate' },
  ];
  // 1 means IGNORE, 0 means ENABLE! Default: XYZ + Yaw enabled => ignore vx..az & yaw_rate => 8+16+32+64+128+256+2048 = 2552
  let maskVal = 8 + 16 + 32 + 64 + 128 + 256 + 2048;

  const PRESETS = [
    { label: '定点巡航 (XYZ + Yaw)', mask: 8 + 16 + 32 + 64 + 128 + 256 + 2048 },
    { label: '第二关速度控制 (VxVyVz + Yaw)', mask: 1 + 2 + 4 + 64 + 128 + 256 + 2048 },
    { label: '第三关避障常用 (VxVy + Z定高 + Yaw)', mask: 1 + 2 + 32 + 64 + 128 + 256 + 2048 },
  ];
  const bitBtns = [];
  PRESETS.forEach((pr, idx) => {
    const b = el('button', idx === 0 ? 'active' : '', pr.label);
    b.onclick = () => {
      maskVal = pr.mask;
      syncMaskUI();
    };
    presetRow.append(b);
  });

  BITS.forEach((b) => {
    const btn = el('button', '', `B${b.bit}:${b.name}`);
    btn.onclick = () => {
      if (b.bit === 10) return; // keep force bit 0 per PX4 rule
      maskVal ^= b.val;
      syncMaskUI();
    };
    bitBtns.push({ ...b, btn });
    bitRow.append(btn);
  });

  function syncMaskUI() {
    // Active blue pill = ENABLED (i.e. bit == 0 in type_mask!)
    for (const item of bitBtns) {
      const ignored = (maskVal & item.val) !== 0;
      item.btn.classList.toggle('active', !ignored && item.bit !== 10);
      item.btn.textContent = `${ignored ? '忽略' : '启用'} ${item.name}(${item.val})`;
    }
    const { ctx: c, w, h } = prepCanvas2D(maskCanvas, maskCanvasWrap, 185);
    c.fillStyle = '#ffffff'; c.strokeStyle = '#e2e5ec'; c.lineWidth = 1.2;
    roundRect(c, 16, 14, w - 32, h - 28, 12); c.fill(); c.stroke();

    const bin = '0b' + maskVal.toString(2).padStart(12, '0');
    const used = BITS.filter((b) => b.bit !== 10 && (maskVal & b.val) === 0).map((b) => b.name);
    const sumExpr = BITS.filter((b) => (maskVal & b.val) !== 0).map((b) => b.val).join(' + ') || '0';

    c.fillStyle = '#1d1d1f'; c.font = `600 13px ${SYS_FONT}`;
    c.fillText(`飞控当前读取并生效的控制量：[ ${used.join(', ') || '无'} ]`, 30, 42);
    c.fillStyle = '#0071e3'; c.font = `12px ${MONO_FONT}`;
    c.fillText(`setpoint_raw.coordinate_frame = 1; // MAV_FRAME_LOCAL_NED`, 30, 74);
    c.fillText(`setpoint_raw.type_mask = ${sumExpr}; // 十进制 ${maskVal} (${bin})`, 30, 98);
    c.fillStyle = '#515154'; c.font = `11.5px ${SYS_FONT}`;
    c.fillText(
      '记忆口诀：type_mask 里加上的位代表“忽略（Ignore=1）”，没加的位才会被 PX4 读取！改掩码后别忘了给启用字段赋值。',
      30,
      134
    );
    capMask.textContent =
      (maskVal & 4) === 0 && (maskVal & 32) === 0
        ? '⚠ 注意：同时启用了 z 位置与 vz 速度，确认当前 PX4 固件复合控制行为或按讲义只留其一。'
        : `当前掩码值 ${maskVal}：蓝色高亮按钮代表向飞控生效的字段，白色按钮代表置 1 忽略的字段。`;
  }

  tabCircle.onclick = () => {
    tabCircle.classList.add('active'); tabMask.classList.remove('active');
    panelCircle.hidden = false; panelMask.hidden = true;
  };
  tabMask.onclick = () => {
    tabMask.classList.add('active'); tabCircle.classList.remove('active');
    panelMask.hidden = false; panelCircle.hidden = true;
    syncMaskUI();
  };

  const roMask = new ResizeObserver(() => { if (!panelMask.hidden) syncMaskUI(); });
  roMask.observe(maskCanvasWrap);

  return startLoop(
    wrap,
    (dt) => {
      if (panelCircle.hidden) return;
      const cx = 1.6, cy = 0;
      const r = Number(sRadius.input.value);
      const param = Number(sParam.input.value);
      cState.t += dt;

      let tx = cx + r, ty = cy;
      if (cState.mode === 'A') {
        const N = Math.round(param);
        const th = ((cState.wpIdx % N) / N) * Math.PI * 2;
        tx = cx + r * Math.cos(th);
        ty = cy + r * Math.sin(th);
        if (Math.hypot(tx - cState.x, ty - cState.y) < 0.16) {
          cState.wpIdx = (cState.wpIdx + 1) % N;
        }
      } else if (cState.mode === 'B') {
        const omega = (Math.PI * 2) / param;
        const th = omega * cState.t;
        tx = cx + r * Math.cos(th);
        ty = cy + r * Math.sin(th);
      } else {
        const phi = Math.atan2(cState.y - cy, cState.x - cx);
        let dPhi = phi - cState.lastPhi;
        if (dPhi > Math.PI) dPhi -= Math.PI * 2;
        if (dPhi < -Math.PI) dPhi += Math.PI * 2;
        cState.cumAngle += Math.abs(dPhi);
        cState.lastPhi = phi;
        const delta = (param * Math.PI) / 180;
        const th = phi + delta;
        tx = cx + r * Math.cos(th);
        ty = cy + r * Math.sin(th);
      }

      // Proportional velocity controller + clamping comparison
      const kp = 1.85, vmax = 1.35;
      let dvx = kp * (tx - cState.x);
      let dvy = kp * (ty - cState.y);
      if (cState.perAxisClamp) {
        dvx = Math.max(-vmax, Math.min(vmax, dvx));
        dvy = Math.max(-vmax, Math.min(vmax, dvy));
      } else {
        const mag = Math.hypot(dvx, dvy);
        if (mag > vmax) { dvx = (dvx / mag) * vmax; dvy = (dvy / mag) * vmax; }
      }
      cState.vx += (dvx - cState.vx) * Math.min(1, dt * 4.2);
      cState.vy += (dvy - cState.vy) * Math.min(1, dt * 4.2);
      cState.x += cState.vx * dt;
      cState.y += cState.vy * dt;

      trail.push(new THREE.Vector3(cState.y, cState.x, cState.z));
      if (trail.length > 340) trail.shift();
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

      targetBall.position.set(ty, tx, cState.z);
      quad.root.position.set(cState.y, cState.x, cState.z);
      quad.root.rotation.set(
        Math.max(-0.22, Math.min(0.22, -cState.vx * 0.14)),
        Math.max(-0.22, Math.min(0.22, cState.vy * 0.14)),
        0,
        'ZYX'
      );
      quad.setRotorSpeeds([0.92, 0.92, 0.92, 0.92], dt, false);

      const actualR = Math.hypot(cState.x - cx, cState.y - cy);
      if (cState.mode === 'A') {
        capCircle.textContent = `方案 A（N=${Math.round(param)} 离散航点）：每到一点小于 err_max 才切换下一航点；点数少时轨迹呈明显多边形弦线（当前实测半径 ${actualR.toFixed(2)} m）。`;
      } else if (cState.mode === 'B') {
        capCircle.textContent = `方案 B（时间推进 T=${param.toFixed(1)}s）：目标点按固定角速度旋转；周期过短时飞机跟不上橙色目标点，产生明显“向内切圆缩径”（实测半径仅 ${actualR.toFixed(2)} / ${r.toFixed(1)} m）！`;
      } else {
        const laps = (cState.cumAngle / (Math.PI * 2)).toFixed(2);
        capCircle.textContent = `方案 C（atan2 前视角 δ=${param}°）：目标始终锚定在当前真实方位前方 δ 处，并处理 ±π 跨界跳变累计进度（已平滑绕行 ${laps} 圈，实测半径 ${actualR.toFixed(2)} m）。`;
      }

      studio.renderer.render(studio.scene, studio.camera);
    },
    () => {
      roMask.disconnect();
      studio.dispose();
    }
  );
}
