/**
 * Chapters 2–4 Vivid Interactive Visualizers:
 * 1. mountRosBuildDebug ('airhust-ros-build-debug'): Animated Catkin conveyor + .zshrc paint-wipe + Rolling log-ball valve sorter + Stage 1 3D cone & heartbeat shield
 * 2. mountGazeboSdfLab ('airhust-gazebo-sdf-lab'): Spinning 2D RPLiDAR phosphor scan + MID-360 rosette point-painting + self-arm hit shockwaves + detached ghost TF
 * 3. mountCircleMask ('airhust-circle-mask'): 3-drone simultaneous circle race + carrot guide tether + 12-bit type_mask live valve & mini-drone simulator
 */
import * as THREE from '../three.module.min.js';
import { buildQuadrotor, createContactShadow } from './quadrotor-model.mjs';
import { el, makeSlider, roundRect, prepCanvas2D, createMiniStudio, startLoop, SYS_FONT, MONO_FONT } from './interactive-studio.mjs';

/* ============================================================================
 * 1. Chapter 2 — Animated Catkin Conveyor + Log Ball Valve + Stage 1 3D Cone
 * ============================================================================ */
export function mountRosBuildDebug(host) {
  const wrap = el('div', 'ib-card');
  const tabs = el('div', 'ib-header-tabs');
  const tabBuild = el('button', 'active', 'Catkin 流水线拼装、.zshrc 覆盖与日志球分流阀');
  const tabSim1 = el('button', '', '第一关三维闭环：500ms 心跳护盾与激光锥停障');
  tabs.append(tabBuild, tabSim1);
  wrap.append(tabs);

  // ---- Panel A: Animated Build Conveyor & Log Ball Sorting Chute ----
  const panelBuild = el('div', 'ib-panel');
  const faultRow = el('div', 'ib-chip-row');
  faultRow.style.padding = '12px 18px 6px';
  const logRow = el('div', 'ib-chip-row');
  logRow.style.padding = '4px 18px 8px';

  const buildWrap = el('div', 'ib-canvas-wrap');
  const buildCanvas = document.createElement('canvas');
  buildCanvas.className = 'ib-plot-canvas';
  buildWrap.append(buildCanvas);
  const capBuild = el('p', 'ib-caption');
  panelBuild.append(faultRow, logRow, buildWrap, capBuild);

  const FAULTS = [
    {
      id: 'ok',
      label: '✓ 标准配置（全链路畅通）',
      breakStage: -1,
      term: '[100%] Built target flight_node  ·  roslaunch 成功拉起 sim + sensor + flight_node',
      fix: '绿色积木顺畅合体：package.xml 声明依赖 → CMake 挂入头文件与动态库 → 先 source setup.zsh 再 export 追加 PX4 路径！',
    },
    {
      id: 'find_pkg',
      label: '故障1：漏写 find_package(drone_backend)',
      breakStage: 1,
      term: 'fatal error: drone_backend/DroneState.h: No such file or directory',
      fix: '看 2 号工位红障：CMakeLists.txt 漏填 drone_backend，导致 DroneState.h 头文件积木无法送入编译器！',
    },
    {
      id: 'link_lib',
      label: '故障2：漏写 target_link_libraries',
      breakStage: 2,
      term: 'undefined reference to `ros::init(...)`  collect2: error: ld returned 1 exit status',
      fix: '看 3 号工位断轴：源码虽然编成了 .o 目标块，但没把 ${catkin_LIBRARIES} 齿轮拧进去，链接器拼不出可执行节点！',
    },
    {
      id: 'zshrc',
      label: '故障3：.zshrc 把 setup.zsh 写在 export 后面',
      breakStage: 3,
      term: 'RLException: [iris.launch] is not a launch file in package [px4] — Resource not found!',
      fix: '看 4 号工位橙色滚筒刷：source setup.zsh 会直接覆盖重写 ROS_PACKAGE_PATH，把前面刚写好的 PX4 路牌彻底刷白抹掉了！',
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
  let minFilterIdx = 1;
  let animT = 0;

  const faultBtns = FAULTS.map((f, i) => {
    const b = el('button', i === 0 ? 'active' : '', f.label);
    b.onclick = () => {
      curFault = f;
      faultBtns.forEach((btn, j) => btn.classList.toggle('active', i === j));
    };
    faultRow.append(b);
    return b;
  });

  const logBtns = LOG_LEVELS.map((lv, i) => {
    const b = el('button', i === 1 ? 'active' : '', `发射 ${lv.id} 日志球`);
    b.onclick = () => {
      emitLvl = lv;
      logBtns.forEach((btn, j) => btn.classList.toggle('active', i === j));
    };
    logRow.append(b);
    return b;
  });
  const btnToggleDebugFilter = el('button', '', '阀门 rqt_logger_level: INFO (挡住 DEBUG)');
  btnToggleDebugFilter.onclick = () => {
    minFilterIdx = minFilterIdx === 1 ? 0 : 1;
    btnToggleDebugFilter.classList.toggle('active', minFilterIdx === 0);
    btnToggleDebugFilter.textContent =
      minFilterIdx === 0 ? '阀门 rqt_logger_level: DEBUG (全放行!)' : '阀门 rqt_logger_level: INFO (挡住 DEBUG)';
  };
  logRow.append(btnToggleDebugFilter);

  function drawBuild() {
    const { ctx: c, w, h } = prepCanvas2D(buildCanvas, buildWrap, 290);
    const pad = 18;
    const gap = 16;
    const boxW = (w - pad * 2 - gap * 3) / 4;
    const topY = 14, boxH = 84;

    // Conveyor track behind all 4 stages
    const beltY = topY + boxH / 2;
    c.strokeStyle = '#cbd5e1'; c.lineWidth = 8; c.lineCap = 'round';
    c.beginPath(); c.moveTo(pad + 12, beltY); c.lineTo(w - pad - 12, beltY); c.stroke();

    // Animated moving packets along the conveyor up to breakStage!
    const stopX = curFault.breakStage < 0 ? w - pad - 20 : pad + curFault.breakStage * (boxW + gap) + 8;
    for (let k = 0; k < 5; k++) {
      const u = (((animT * 0.38 + k / 5) % 1) + 1) % 1;
      const rawX = pad + 18 + u * (w - pad * 2 - 36);
      if (rawX <= stopX) {
        c.fillStyle = '#0071e3';
        roundRect(c, rawX - 7, beltY - 7, 14, 14, 4); c.fill();
      } else if (curFault.breakStage >= 0 && Math.abs(rawX - stopX) < 26) {
        // Bounce / spark at broken stage!
        c.fillStyle = '#ef4444';
        c.beginPath(); c.arc(stopX - 4, beltY + Math.sin(animT * 28 + k) * 6, 6, 0, Math.PI * 2); c.fill();
      }
    }

    const stages = [
      { t: '① package.xml 清单', icon: '📦', s: '<depend>drone_backend' },
      { t: '② CMake 找头文件', icon: '🧩', s: 'DroneState.h 拼入源码' },
      { t: '③ LD 动态库拧入', icon: '⚙️', s: '链接 libdrone + roscpp' },
      { t: '④ .zshrc 路径寻址', icon: '🪧', s: 'setup.zsh → 追加 PX4' },
    ];

    stages.forEach((st, idx) => {
      const x = pad + idx * (boxW + gap);
      const broken = curFault.breakStage === idx;
      const blockedAfter = curFault.breakStage >= 0 && idx > curFault.breakStage;
      c.fillStyle = broken ? '#fff1f2' : blockedAfter ? '#f8fafc' : '#ffffff';
      c.strokeStyle = broken ? '#ef4444' : blockedAfter ? '#cbd5e1' : '#0071e3';
      c.lineWidth = broken ? 2.2 : 1.4;
      roundRect(c, x, topY, boxW, boxH, 12);
      c.fill(); c.stroke();

      c.fillStyle = broken ? '#dc2626' : blockedAfter ? '#94a3b8' : '#1d1d1f';
      c.font = `600 11.5px ${SYS_FONT}`;
      c.fillText(`${st.icon} ${st.t}`, x + 10, topY + 24);

      if (broken && idx === 3) {
        // Vivid .zshrc paint-roller wiping over "PX4" signpost!
        const wipeW = ((Math.sin(animT * 3.2) + 1) * 0.5) * (boxW - 24);
        c.fillStyle = '#dbeafe'; roundRect(c, x + 10, topY + 34, boxW - 20, 22, 5); c.fill();
        c.fillStyle = '#0071e3'; c.font = `600 10px ${MONO_FONT}`;
        c.fillText('PATH: ~/PX4-Autopilot', x + 14, topY + 49);
        // Orange setup.zsh roller wiping it white!
        c.fillStyle = '#fed7aa'; roundRect(c, x + 10, topY + 34, wipeW, 22, 5); c.fill();
        c.fillStyle = '#c2410c'; c.fillRect(x + 10 + wipeW - 3, topY + 31, 5, 28);
        c.font = `600 9.5px ${SYS_FONT}`;
        c.fillText('setup.zsh 重写抹除 PX4!', x + 10, topY + 72);
      } else if (broken) {
        // Red laser barrier gate
        c.strokeStyle = '#ef4444'; c.lineWidth = 3;
        c.beginPath(); c.moveTo(x + 8, topY + 34); c.lineTo(x + 8, topY + boxH - 10); c.stroke();
        c.fillStyle = '#dc2626'; c.font = `600 10.5px ${SYS_FONT}`;
        c.fillText('✕ 缺失积木，编译卡死！', x + 18, topY + 56);
      } else {
        c.fillStyle = blockedAfter ? '#94a3b8' : '#475569';
        c.font = `10.5px ${MONO_FONT}`;
        c.fillText(st.s, x + 10, topY + 50);
        // Spinning gear on stage 2 when healthy
        if (idx === 2 && !blockedAfter) {
          c.save();
          c.translate(x + boxW - 20, topY + 62);
          c.rotate(animT * 2.5);
          c.strokeStyle = '#0071e3'; c.lineWidth = 2;
          c.beginPath(); c.arc(0, 0, 7, 0, Math.PI * 2); c.stroke();
          c.restore();
        }
      }
    });

    // Terminal output bar
    const termY = 108, termH = 34;
    c.fillStyle = curFault.breakStage >= 0 ? '#fff1f2' : '#f0f9ff';
    c.strokeStyle = curFault.breakStage >= 0 ? '#fecdd3' : '#bae6fd';
    c.lineWidth = 1.1;
    roundRect(c, pad, termY, w - pad * 2, termH, 9);
    c.fill(); c.stroke();
    c.fillStyle = curFault.breakStage >= 0 ? '#be123c' : '#0369a1';
    c.font = `600 11px ${MONO_FONT}`;
    c.fillText(`$ ${curFault.term}`, pad + 12, termY + 21);

    // Bottom: Animated Log Ball Valve Sorter!
    const logY = 152, logH = 124;
    c.fillStyle = '#ffffff'; c.strokeStyle = '#e2e5ec'; c.lineWidth = 1.2;
    roundRect(c, pad, logY, w - pad * 2, logH, 12);
    c.fill(); c.stroke();

    const passed = emitLvl.idx >= minFilterIdx;
    const emitterX = pad + 86, pipeY = logY + 66, gateX = pad + (w - pad * 2) * 0.34, splitX = pad + (w - pad * 2) * 0.48;
    const sinkX = pad + (w - pad * 2) * 0.65, sinkW = w - pad - sinkX - 14;

    c.fillStyle = '#1d1d1f'; c.font = `600 11.5px ${SYS_FONT}`;
    c.fillText(`ROS_${emitLvl.id} 日志球分流管道（直观看到阀门拦截与四路去向）`, pad + 14, logY + 22);

    // Emitter nozzle
    c.fillStyle = emitLvl.col;
    roundRect(c, pad + 14, pipeY - 15, 72, 30, 8); c.fill();
    c.fillStyle = '#fff'; c.font = `700 10.5px ${MONO_FONT}`;
    c.fillText(emitLvl.id, pad + 28, pipeY + 4);

    // Main input pipe
    c.strokeStyle = '#e2e8f0'; c.lineWidth = 10; c.lineCap = 'round';
    c.beginPath(); c.moveTo(emitterX, pipeY); c.lineTo(splitX, pipeY); c.stroke();

    // 4 Output Sinks on the right
    const sinks = [
      { name: '终端 stdout (白字)', y: logY + 34, on: passed && emitLvl.stdout, col: '#0071e3' },
      { name: '终端 stderr (红/黄警报)', y: logY + 58, on: passed && emitLvl.stderr, col: '#ef4444' },
      { name: '话题 /rosout (rqt_console)', y: logY + 82, on: passed, col: '#16a34a' },
      { name: '磁盘 ~/.ros/log/*.log', y: logY + 106, on: passed, col: '#7c3aed' },
    ];

    sinks.forEach((sk) => {
      // Branch pipe from splitX to sinkX
      c.strokeStyle = sk.on ? sk.col : '#e2e8f0';
      c.globalAlpha = sk.on ? 0.32 : 0.7;
      c.lineWidth = 5;
      c.beginPath(); c.moveTo(splitX, pipeY); c.bezierCurveTo(splitX + 45, pipeY, sinkX - 45, sk.y, sinkX, sk.y); c.stroke();
      c.globalAlpha = 1;

      c.fillStyle = sk.on ? '#f8fafc' : '#f1f5f9';
      c.strokeStyle = sk.on ? sk.col : '#e2e8f0';
      c.lineWidth = sk.on ? 1.5 : 1;
      roundRect(c, sinkX, sk.y - 10, sinkW, 20, 6); c.fill(); c.stroke();
      c.fillStyle = sk.on ? sk.col : '#94a3b8';
      c.font = `600 10.5px ${SYS_FONT}`;
      c.fillText(`${sk.on ? '● ' : '○ '}${sk.name}`, sinkX + 8, sk.y + 4);
    });

    // Gate Valve at gateX!
    c.fillStyle = passed ? '#dcfce7' : '#fee2e2';
    c.strokeStyle = passed ? '#16a34a' : '#ef4444';
    c.lineWidth = 2;
    const gateTop = passed ? pipeY - 30 : pipeY - 16;
    roundRect(c, gateX - 8, gateTop, 16, passed ? 14 : 32, 4); c.fill(); c.stroke();
    c.fillStyle = passed ? '#15803d' : '#dc2626';
    c.font = `600 10px ${MONO_FONT}`;
    c.fillText(minFilterIdx === 1 ? '阀:≥INFO' : '阀:≥DEBUG', gateX - 26, pipeY + 30);

    // Animated rolling log spheres!
    for (let b = 0; b < 4; b++) {
      const u = (((animT * 0.65 + b / 4) % 1) + 1) % 1;
      if (!passed) {
        // Bounce back off gateX!
        const hitU = u < 0.5 ? u * 2 : 2 - u * 2;
        const bx = emitterX + 8 + hitU * (gateX - emitterX - 18);
        const by = pipeY - (u >= 0.5 ? Math.sin((u - 0.5) * Math.PI * 2) * 10 : 0);
        c.fillStyle = emitLvl.col;
        c.beginPath(); c.arc(bx, by, 5.5, 0, Math.PI * 2); c.fill();
      } else if (u < 0.45) {
        const bx = emitterX + 8 + (u / 0.45) * (splitX - emitterX - 8);
        c.fillStyle = emitLvl.col;
        c.beginPath(); c.arc(bx, pipeY, 5.5, 0, Math.PI * 2); c.fill();
      } else {
        const bu = (u - 0.45) / 0.55;
        sinks.forEach((sk) => {
          if (!sk.on) return;
          const bx = splitX + bu * (sinkX - splitX);
          const ease = bu * bu * (3 - 2 * bu);
          const by = pipeY + ease * (sk.y - pipeY);
          c.fillStyle = emitLvl.col;
          c.beginPath(); c.arc(bx, by, 4.8, 0, Math.PI * 2); c.fill();
        });
      }
    }

    capBuild.textContent = curFault.fix;
  }

  // ---- Panel B: Stage 1 3D Heartbeat Shield & Cone Rangefinder ----
  const panelSim1 = el('div', 'ib-panel');
  panelSim1.hidden = true;
  const split = el('div', 'ib-split');
  const leftPane = el('div', 'ib-split-pane');
  const busCanvas = document.createElement('canvas');
  busCanvas.className = 'ib-bus-canvas';
  leftPane.append(busCanvas);
  const rightStage = el('div', 'ib-split-pane ib-stage ib-stage-compact');
  const leg1 = el('div', 'ib-legend');
  leg1.innerHTML = '<span><i style="background:#16a34a"></i>500ms 心跳能量环</span><span><i style="background:#ef4444"></i>前向测距声呐/激光锥</span><span><i style="background:#64748b"></i>接近障碍墙</span>';
  rightStage.append(leg1);
  split.append(leftPane, rightStage);

  const s1Sliders = el('div', 'ib-sliders');
  const sPubMs = makeSlider('设定点发布间隔 (心跳红线 <500ms)', 50, 750, 25, 50, (v) => `${v} ms (${Math.round(1000 / Number(v))} Hz)`);
  const sStopDist = makeSlider('触发降落距离阈值', 0.25, 1.0, 0.05, 0.50, (v) => `< ${Number(v).toFixed(2)} m`);
  const btnRestart1 = el('button', 'ib-reset-btn', '重新执行第一关');
  s1Sliders.append(sPubMs.row, sStopDist.row, btnRestart1);
  const capSim1 = el('p', 'ib-caption');
  panelSim1.append(split, s1Sliders, capSim1);

  wrap.append(panelBuild, panelSim1);
  host.append(wrap);

  const studio = createMiniStudio(rightStage, { yaw: -1.18, pitch: 0.45, distance: 5.6, tx: 0.0, ty: 1.3, tz: 0.85 });
  const grid = new THREE.GridHelper(8, 8, 0xcbd2dc, 0xe4e8ef);
  grid.rotation.x = Math.PI / 2;
  studio.scene.add(grid);
  const quad = buildQuadrotor({ scale: 0.68 });
  studio.scene.add(quad.root);
  const shadow = createContactShadow(0.5);
  studio.scene.add(shadow);

  // Expanding 3D heartbeat shield ring around drone!
  const hbRing = new THREE.Mesh(
    new THREE.RingGeometry(0.32, 0.38, 36),
    new THREE.MeshBasicMaterial({ color: 0x16a34a, side: THREE.DoubleSide, transparent: true, opacity: 0.7 })
  );
  studio.scene.add(hbRing);

  // 3D Translucent Rangefinder Beam Cone + Impact Ripple on wall!
  const beamCone = new THREE.Mesh(
    new THREE.ConeGeometry(0.24, 1.0, 20, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.22, side: THREE.DoubleSide })
  );
  const wallRipple = new THREE.Mesh(
    new THREE.RingGeometry(0.12, 0.17, 28),
    new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide, transparent: true, opacity: 0.8 })
  );
  wallRipple.rotation.x = Math.PI / 2;

  const wallMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.8, 0.24, 2.2),
    new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.55, transparent: true, opacity: 0.68 })
  );
  studio.scene.add(wallMesh, beamCone, wallRipple);

  const s1 = { alt: 0, droneX: 0, wallX: 2.6, mode: 'AUTO.TAKEOFF', armed: true, doneLand: false, pulse: 0 };
  const resetS1 = () => {
    s1.alt = 0; s1.droneX = 0; s1.wallX = 2.6; s1.mode = 'AUTO.TAKEOFF'; s1.armed = true; s1.doneLand = false;
  };
  btnRestart1.onclick = resetS1;
  sPubMs.input.oninput = () => { sPubMs.val.textContent = sPubMs.fmt(sPubMs.input.value); };
  sStopDist.input.oninput = () => { sStopDist.val.textContent = sStopDist.fmt(sStopDist.input.value); };

  tabBuild.onclick = () => {
    tabBuild.classList.add('active'); tabSim1.classList.remove('active');
    panelBuild.hidden = false; panelSim1.hidden = true;
  };
  tabSim1.onclick = () => {
    tabSim1.classList.add('active'); tabBuild.classList.remove('active');
    panelSim1.hidden = false; panelBuild.hidden = true;
  };

  return startLoop(
    wrap,
    (dt) => {
      animT += dt;
      if (!panelBuild.hidden) {
        drawBuild();
        return;
      }

      const pubMs = Number(sPubMs.input.value);
      const stopD = Number(sStopDist.input.value);
      const setpointOk = pubMs <= 500;
      const obsDist = Math.max(0.08, s1.wallX - 0.12 - s1.droneX);
      s1.pulse = (((s1.pulse + dt * (1000 / pubMs) * 0.25) % 1) + 1) % 1;

      if (!setpointOk && !s1.doneLand) {
        s1.mode = 'HOLD (心跳断流!)';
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

      const dz = Math.max(0.06, s1.alt);
      quad.root.position.set(0, s1.droneX, dz);
      quad.setRotorSpeeds(s1.armed ? [0.95, 0.95, 0.95, 0.95] : [0, 0, 0, 0], dt, false);
      shadow.position.set(0, s1.droneX, 0.01);
      wallMesh.position.set(0, s1.wallX, 1.1);

      // Heartbeat aura ring
      hbRing.position.set(0, s1.droneX, dz);
      hbRing.scale.setScalar(0.8 + s1.pulse * 1.35);
      hbRing.material.color.setHex(setpointOk ? 0x16a34a : 0xef4444);
      hbRing.material.opacity = setpointOk ? (1 - s1.pulse) * 0.85 : 0.35 * Math.abs(Math.sin(animT * 12));

      // 3D Rangefinder beam cone (apex at drone nose, base on wall!)
      const showBeam = s1.alt > 0.25 && !s1.doneLand;
      beamCone.visible = showBeam;
      wallRipple.visible = showBeam;
      if (showBeam) {
        beamCone.scale.set(1, obsDist, 1);
        // ConeGeometry points +Y in local space, apex at +Y/2 -> rotate PI around Z so apex is at drone nose (-Y) and base at wall (+Y)!
        beamCone.rotation.set(0, 0, Math.PI);
        beamCone.position.set(0, s1.droneX + 0.12 + obsDist / 2, dz);
        beamCone.material.color.setHex(obsDist < stopD * 1.3 ? 0xef4444 : 0x0071e3);
        wallRipple.position.set(0, s1.wallX - 0.13, dz);
        wallRipple.scale.setScalar(0.6 + (((animT * 2.2) % 1) * 1.1));
      }
      studio.renderer.render(studio.scene, studio.camera);

      // Left Animated Topic Pipe HUD
      const { ctx: c, w, h } = prepCanvas2D(busCanvas, leftPane, leftPane.clientHeight || 380);
      const drawPipeCard = (y, ch, title, sub1, sub2, col, dirDown = false) => {
        c.fillStyle = '#fff'; c.strokeStyle = col; c.lineWidth = 1.4;
        roundRect(c, 16, y, w - 32, ch, 11); c.fill(); c.stroke();
        // Flowing packet dots along right edge
        for (let k = 0; k < 3; k++) {
          const u = (((animT * (dirDown ? 1.1 : -1.1) + k / 3) % 1) + 1) % 1;
          c.fillStyle = col;
          c.beginPath(); c.arc(w - 28, y + 14 + u * (ch - 28), 3.8, 0, Math.PI * 2); c.fill();
        }
        c.fillStyle = '#1d1d1f'; c.font = `600 11.5px ${SYS_FONT}`;
        c.fillText(title, 26, y + 22);
        c.fillStyle = '#334155'; c.font = `11px ${MONO_FONT}`;
        c.fillText(sub1, 26, y + 44);
        c.fillStyle = col; c.font = `600 11px ${SYS_FONT}`;
        c.fillText(sub2, 26, y + 66);
      };

      drawPipeCard(
        18, 92,
        '① 飞控状态 /drone/state (DroneState)',
        `armed=${s1.armed} | mode="${s1.mode}" | z=${s1.alt.toFixed(2)}m`,
        setpointOk ? '✓ setpoint_ok = true（心跳护盾稳定激活）' : '✕ setpoint_ok = false（>500ms 断流进入悬停保护！）',
        setpointOk ? '#16a34a' : '#dc2626'
      );
      drawPipeCard(
        128, 92,
        '② 前向测距 /drone/sensor/obstacle_distance',
        `当前墙距 = ${obsDist.toFixed(2)} m  (停障红线 ${stopD.toFixed(2)} m)`,
        obsDist < stopD ? '⚡ 距离破红线！立即把设定高度改成 0m 降落！' : '安全距离内，保持定高 1.50m 向前巡航',
        obsDist < stopD ? '#ef4444' : '#0071e3'
      );
      drawPipeCard(
        238, 92,
        '③ 节点输出 /drone/setpoint (PoseStamped)',
        `target_z = ${s1.doneLand ? '0.00' : '1.50'} m  ·  发送频率 ${Math.round(1000 / pubMs)} Hz`,
        s1.doneLand ? '↓ 正在下发降落高度球，着陆后自动上锁' : '→ 源源不断向后端注入定高心跳脉冲',
        '#0284c7',
        true
      );

      capSim1.textContent = !setpointOk
        ? `⚠ 把发布间隔拉大到 ${pubMs} ms 后，绿色心跳环破裂变红，后端立刻拒绝运动指令！`
        : s1.doneLand
          ? `✓ 红色测距锥触及 ${stopD.toFixed(2)} m 警戒线，自动下发 z=0 平稳降落！`
          : `观察右侧无人机绿色心跳护盾与前向测距波束：试着把左侧间隔滑块拉过 500 ms 体验心跳超时保护。`;
    },
    () => studio.dispose()
  );
}

/* ============================================================================
 * 2. Chapter 3 — Spinning 2D LiDAR + MID-360 Rosette Spray + Self-Arm Spark
 * ============================================================================ */
export function mountGazeboSdfLab(host) {
  const wrap = el('div', 'ib-card');
  const stageBox = el('div', 'ib-stage');
  const legend = el('div', 'ib-legend');
  legend.innerHTML =
    '<span><i style="background:#0071e3"></i>旋转激光扇面 & 柱面回波点</span>' +
    '<span><i style="background:#ef4444"></i>min_range 扫机臂火花告警！</span>' +
    '<span><i style="background:#8b5cf6"></i>MID-360 玫瑰花瓣三维喷绘</span>';
  stageBox.append(legend);

  const tfCard = el('div', 'ib-part-card');
  const tfTitle = el('strong', '', 'Gazebo 传感器扫描实况');
  const tfRole = el('span', 'ib-part-role');
  const tfDesc = el('p');
  tfCard.append(tfTitle, tfRole, tfDesc);
  stageBox.append(tfCard);

  const controls = el('div', 'ib-controls');
  const chipRow = el('div', 'ib-chip-row');
  const sliderGrid = el('div', 'ib-sliders');
  const sMinRange = makeSlider('2D 雷达盲区半径 <min>', 0.15, 0.65, 0.05, 0.40, (v) => `${Number(v).toFixed(2)} m`);
  const btnBugPreset = el('button', 'ib-reset-btn', '一键复现 min=0.20m 扫机臂惊魂');
  sliderGrid.append(sMinRange.row, btnBugPreset);
  const caption = el('p', 'ib-caption');
  controls.append(chipRow, sliderGrid, caption);
  wrap.append(stageBox, controls);
  host.append(wrap);

  const state = { rplidar: true, mid360: true, downCam: true, tfOk: true };
  const makeToggle = (key, label) => {
    const b = el('button', state[key] ? 'active' : '', label);
    b.onclick = () => {
      state[key] = !state[key];
      b.classList.toggle('active', state[key]);
    };
    chipRow.append(b);
    return b;
  };
  makeToggle('rplidar', '旋转 2D RPLiDAR (/laser/scan)');
  makeToggle('mid360', 'Livox MID-360 玫瑰花瓣扫描');
  makeToggle('downCam', '下视相机感光视锥');
  makeToggle('tfOk', '静态 TF: base_link → rplidar_link');

  btnBugPreset.onclick = () => {
    const isBug = Number(sMinRange.input.value) < 0.30;
    sMinRange.input.value = isBug ? '0.40' : '0.20';
    sMinRange.val.textContent = sMinRange.fmt(sMinRange.input.value);
    btnBugPreset.classList.toggle('active', !isBug);
    btnBugPreset.textContent = !isBug ? '恢复 min=0.40m 越过桨尖' : '一键复现 min=0.20m 扫机臂惊魂';
  };
  sMinRange.input.oninput = () => {
    sMinRange.val.textContent = sMinRange.fmt(sMinRange.input.value);
    const bug = Number(sMinRange.input.value) < 0.33;
    btnBugPreset.classList.toggle('active', bug);
    btnBugPreset.textContent = bug ? '恢复 min=0.40m 越过桨尖' : '一键复现 min=0.20m 扫机臂惊魂';
  };

  const studio = createMiniStudio(stageBox, { yaw: -0.82, pitch: 0.54, distance: 5.5, tx: 0.15, ty: 0.7, tz: 0.95 });
  const grid = new THREE.GridHelper(10, 10, 0xcbd2dc, 0xe4e8ef);
  grid.rotation.x = Math.PI / 2;
  studio.scene.add(grid);

  const quad = buildQuadrotor({ scale: 0.95 });
  const droneZ = 1.15;
  quad.root.position.set(0, 0, droneZ);
  studio.scene.add(quad.root);
  studio.scene.add(createContactShadow(0.65));

  const PILLARS = [
    { x: 2.05, y: 0.55, r: 0.34, h: 2.3 },
    { x: 1.65, y: -1.25, r: 0.38, h: 2.3 },
  ];
  const matPil = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.6, transparent: true, opacity: 0.36 });
  for (const p of PILLARS) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(p.r, p.r, p.h, 28), matPil);
    m.rotation.x = Math.PI / 2;
    m.position.set(p.y, p.x, p.h / 2);
    studio.scene.add(m);
  }

  // Translucent green downward camera cone + illuminated ground footprint!
  const camGroup = new THREE.Group();
  const camCone = new THREE.Mesh(
    new THREE.ConeGeometry(0.58, droneZ - 0.06, 4, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x16a34a, transparent: true, opacity: 0.14, side: THREE.DoubleSide })
  );
  camCone.rotation.x = Math.PI / 2;
  camCone.rotation.y = Math.PI / 4;
  camCone.position.set(0, 0, (droneZ - 0.06) / 2);
  const camFoot = new THREE.Mesh(
    new THREE.PlaneGeometry(0.82, 0.82),
    new THREE.MeshBasicMaterial({ color: 0x16a34a, transparent: true, opacity: 0.22, side: THREE.DoubleSide })
  );
  camFoot.position.z = 0.015;
  camGroup.add(camCone, camFoot);
  studio.scene.add(camGroup);

  // Rotating 2D RPLiDAR sweeping fan sector!
  const scanFan = new THREE.Mesh(
    new THREE.CircleGeometry(2.7, 24, -0.26, 0.52),
    new THREE.MeshBasicMaterial({ color: 0x0071e3, transparent: true, opacity: 0.22, side: THREE.DoubleSide })
  );
  scanFan.position.set(0, 0, droneZ + 0.05);
  studio.scene.add(scanFan);

  const blindRing = new THREE.Mesh(
    new THREE.RingGeometry(0.95, 1.0, 48),
    new THREE.MeshBasicMaterial({ color: 0x0071e3, side: THREE.DoubleSide, transparent: true, opacity: 0.75 })
  );
  blindRing.position.set(0, 0, droneZ + 0.04);
  studio.scene.add(blindRing);

  // 4 Red Arm-Hit Shockwave Rings on the motor tips when min_range < 0.33m!
  const armSparks = new THREE.Group();
  for (const [ax, ay] of [[0.2, 0.2], [0.2, -0.2], [-0.2, 0.2], [-0.2, -0.2]]) {
    const r = new THREE.Mesh(
      new THREE.RingGeometry(0.06, 0.11, 20),
      new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
    );
    r.position.set(ay, ax, droneZ + 0.04);
    armSparks.add(r);
  }
  studio.scene.add(armSparks);

  // Precompute dense 2D pillar echo rim points + 3D MID-360 painted points!
  const echo2DPts = [];
  for (const p of PILLARS) {
    for (let a = 0; a < Math.PI * 2; a += 0.1) {
      const px = p.x + Math.cos(a) * (p.r + 0.015);
      const py = p.y + Math.sin(a) * (p.r + 0.015);
      // Visible side facing origin
      if (px * Math.cos(a) + py * Math.sin(a) < p.x * Math.cos(a) + p.y * Math.sin(a)) {
        echo2DPts.push({ x: px, y: py, ang: Math.atan2(py, px) });
      }
    }
  }
  const echoGeo = new THREE.BufferGeometry();
  const echoPos = new Float32Array(echo2DPts.length * 3);
  const echoCol = new Float32Array(echo2DPts.length * 3);
  echo2DPts.forEach((pt, i) => {
    echoPos[i * 3] = pt.y; echoPos[i * 3 + 1] = pt.x; echoPos[i * 3 + 2] = droneZ + 0.05;
  });
  echoGeo.setAttribute('position', new THREE.BufferAttribute(echoPos, 3));
  echoGeo.setAttribute('color', new THREE.BufferAttribute(echoCol, 3));
  const echoCloud = new THREE.Points(echoGeo, new THREE.PointsMaterial({ size: 0.09, vertexColors: true }));

  // MID-360 Rosette laser beams + progressively painted 3D pillar/ground cloud!
  const MAX_MID_PTS = 320;
  const midPos = new Float32Array(MAX_MID_PTS * 3);
  const midCol = new Float32Array(MAX_MID_PTS * 3);
  const midGeo = new THREE.BufferGeometry();
  midGeo.setAttribute('position', new THREE.BufferAttribute(midPos, 3));
  midGeo.setAttribute('color', new THREE.BufferAttribute(midCol, 3));
  const midCloud = new THREE.Points(midGeo, new THREE.PointsMaterial({ size: 0.075, vertexColors: true }));
  const midRayLines = new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(Array.from({ length: 6 }, () => new THREE.Vector3())),
    new THREE.LineBasicMaterial({ color: 0x8b5cf6, transparent: true, opacity: 0.72 })
  );

  // Put sensor clouds inside a TF frame group so toggling tfOk OFF visibly detaches & tilts them!
  const sensorFrameGroup = new THREE.Group();
  sensorFrameGroup.add(echoCloud, midCloud, midRayLines);
  studio.scene.add(sensorFrameGroup);

  let scanAngle = 0;
  let midWriteIdx = 0;
  let rosetteT = 0;

  return startLoop(
    wrap,
    (dt) => {
      rosetteT += dt;
      scanAngle = (scanAngle + dt * 4.5) % (Math.PI * 2);
      const minR = Number(sMinRange.input.value);
      const selfHit = state.rplidar && minR < 0.33;

      // Drone shudders & pitches back in alarm when hitting its own arms!
      quad.setRotorSpeeds([0.88, 0.88, 0.88, 0.88], dt, false);
      if (selfHit) {
        quad.root.rotation.set(0.18 + Math.sin(rosetteT * 26) * 0.05, Math.cos(rosetteT * 22) * 0.05, 0, 'ZYX');
      } else {
        quad.root.rotation.set(0, 0, 0, 'ZYX');
      }

      camGroup.visible = state.downCam;
      blindRing.visible = state.rplidar;
      blindRing.scale.setScalar(minR);
      blindRing.material.color.setHex(selfHit ? 0xef4444 : 0x0071e3);

      scanFan.visible = state.rplidar;
      // Three.js X=East=y, Y=North=x => angle in Three XY plane:
      scanFan.rotation.z = Math.PI / 2 - scanAngle;

      armSparks.visible = selfHit;
      if (selfHit) {
        const s = 0.85 + Math.abs(Math.sin(rosetteT * 14)) * 0.65;
        armSparks.children.forEach((ch) => ch.scale.setScalar(s));
      }

      // Detached crooked TF frame when static_transform_publisher is missing!
      if (state.tfOk) {
        sensorFrameGroup.position.lerp(new THREE.Vector3(0, 0, 0), 0.2);
        sensorFrameGroup.rotation.set(0, 0, 0);
      } else {
        sensorFrameGroup.position.lerp(new THREE.Vector3(-0.95, 0.65, 0.35), 0.15);
        sensorFrameGroup.rotation.set(0.28, -0.22, 0.65);
      }

      // Update 2D RPLiDAR phosphor echo brightness as fan sweeps across pillars!
      echoCloud.visible = state.rplidar;
      if (state.rplidar) {
        const ca = echoGeo.getAttribute('color');
        for (let i = 0; i < echo2DPts.length; i++) {
          let diff = scanAngle - echo2DPts[i].ang;
          diff = ((diff % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
          const glow = Math.max(0.18, 1.0 - diff / (Math.PI * 1.6));
          if (!state.tfOk) ca.setXYZ(i, 0.93, 0.26, 0.26);
          else ca.setXYZ(i, 0.0, 0.44 * glow + 0.1, 0.92 * glow + 0.08);
        }
        ca.needsUpdate = true;
      }

      // Update Livox MID-360 iconic non-repetitive Rosette flower-petal scan!
      midCloud.visible = state.mid360;
      midRayLines.visible = state.mid360;
      if (state.mid360) {
        const rayVerts = [];
        const pa = midGeo.getAttribute('position');
        const pca = midGeo.getAttribute('color');
        for (let b = 0; b < 3; b++) {
          const ph = rosetteT * 3.8 + b * 2.094;
          // Non-repetitive hypotrochoid petal angles covering front/pillars
          const az = Math.sin(ph * 1.7) * 0.95;
          const elv = 0.12 + 0.48 * (0.5 + 0.5 * Math.cos(ph * 4.3));
          const dx = Math.cos(elv) * Math.cos(az);
          const dy = Math.cos(elv) * Math.sin(az);
          const dz = Math.sin(elv) - 0.28;

          // Intersect against pillars or floor
          let bestT = 3.2;
          for (const p of PILLARS) {
            const A = dx * dx + dy * dy;
            const B = -2 * (p.x * dx + p.y * dy);
            const C = p.x * p.x + p.y * p.y - p.r * p.r;
            const disc = B * B - 4 * A * C;
            if (disc > 0 && A > 1e-4) {
              const tHit = (-B - Math.sqrt(disc)) / (2 * A);
              const zHit = droneZ + 0.08 + dz * tHit;
              if (tHit > 0.45 && tHit < bestT && zHit >= 0 && zHit <= p.h) bestT = tHit;
            }
          }
          if (dz < -0.05) {
            const tFloor = -(droneZ + 0.08) / dz;
            if (tFloor > 0.45 && tFloor < bestT) bestT = tFloor;
          }
          const hx = dx * bestT, hy = dy * bestT, hz = Math.max(0.02, droneZ + 0.08 + dz * bestT);
          rayVerts.push(new THREE.Vector3(0, 0, droneZ + 0.08), new THREE.Vector3(hy, hx, hz));

          // Spray persistent 3D point colored by height Z!
          pa.setXYZ(midWriteIdx, hy, hx, hz);
          const hNorm = Math.min(1, hz / 2.2);
          pca.setXYZ(midWriteIdx, 0.55 * (1 - hNorm) + 0.05, 0.35 + 0.45 * hNorm, 0.95);
          midWriteIdx = (midWriteIdx + 1) % MAX_MID_PTS;
        }
        pa.needsUpdate = true;
        pca.needsUpdate = true;
        midRayLines.geometry.setFromPoints(rayVerts);
      }

      if (!state.tfOk) {
        tfRole.textContent = '⚠ 静态 TF 丢失：点云幽灵脱离真实石柱歪斜乱飘！';
        tfRole.style.color = '#dc2626';
        tfDesc.textContent = '缺少 base_link → rplidar_link 坐标变换，系统不知道雷达装在机身什么角度，扫出的点云与真实障碍彻底错位！';
      } else if (selfHit) {
        tfRole.textContent = `⚡ 扫机臂故障：旋转激光撞上自家桨臂（测距仅 0.22 m）！`;
        tfRole.style.color = '#dc2626';
        tfDesc.textContent = '看机身四角的红圈火花！min=0.20m 小于机臂外缘（0.32m），无人机以为自己被四面贴脸包围，原地后仰抽搐不敢前进！';
      } else {
        tfRole.textContent = `✓ 扫描正常 · 盲区圆 min=${minR.toFixed(2)}m 已越过桨尖`;
        tfRole.style.color = '#0071e3';
        tfDesc.textContent = '蓝色旋转扇面扫亮石柱轮廓，紫色 MID-360 玫瑰花瓣光束不断在三维柱面与地面“喷涂”出立体点云！';
      }
      caption.textContent =
        '亲手点“一键复现 min=0.20m 扫机臂惊魂”看激光撞机臂火花，或关掉“静态 TF”看点云如何瞬间脱离石柱漂移！';

      studio.renderer.render(studio.scene, studio.camera);
    },
    () => studio.dispose()
  );
}

/* ============================================================================
 * 3. Chapter 4 — 3-Drone Simultaneous Circle Race (Carrot) + Valve type_mask
 * ============================================================================ */
export function mountCircleMask(host) {
  const wrap = el('div', 'ib-card');
  const tabs = el('div', 'ib-header-tabs');
  const tabCircle = el('button', 'active', '第二关绕圈：三机同场竞速与“追胡萝卜”前视引导');
  const tabMask = el('button', '', 'type_mask 12位控制阀门与小飞机实时响应台');
  tabs.append(tabCircle, tabMask);
  wrap.append(tabs);

  // ---- Panel A: 3D Circle Flying Comparison ----
  const panelCircle = el('div', 'ib-panel');
  const stageBox = el('div', 'ib-stage ib-stage-compact');
  const legend = el('div', 'ib-legend');
  legend.innerHTML =
    '<span><i style="background:#0071e3"></i>方案C atan2+胡萝卜引导</span>' +
    '<span><i style="background:#d97706"></i>方案B 时间推进(切弦缩圈)</span>' +
    '<span><i style="background:#64748b"></i>方案A 离散多边形航点</span>';
  stageBox.append(legend);

  const methodRow = el('div', 'ib-chip-row');
  methodRow.style.padding = '12px 18px 0';
  const btnRaceAll = el('button', 'active', '★ 三机同场绕圈PK（一眼看清差距！）');
  const btnA = el('button', '', '单看 A：离散 N 等分点');
  const btnB = el('button', '', '单看 B：时间推进 θ(t)');
  const btnC = el('button', '', '单看 C：atan2 追胡萝卜');
  const btnClampMode = el('button', '', '限速：合速度向量等比限幅');
  methodRow.append(btnRaceAll, btnA, btnB, btnC, btnClampMode);

  const cSliders = el('div', 'ib-sliders');
  const sParam = makeSlider('对比激烈度（点数 N=6 / 周期 T=4.2s / 前视角 δ=28°）', 0.6, 1.6, 0.1, 1.0, (v) => `${Number(v).toFixed(1)}x 节奏`);
  const sRadius = makeSlider('YAML 绕圈半径 r', 1.1, 2.1, 0.1, 1.6, (v) => `${Number(v).toFixed(1)} m`);
  cSliders.append(sParam.row, sRadius.row);
  const capCircle = el('p', 'ib-caption');
  panelCircle.append(stageBox, methodRow, cSliders, capCircle);

  // ---- Panel B: 12-Bit type_mask Valve & Live Drone ----
  const panelMask = el('div', 'ib-panel');
  panelMask.hidden = true;
  const presetRow = el('div', 'ib-chip-row');
  presetRow.style.padding = '12px 18px 6px';
  const bitRow = el('div', 'ib-chip-row');
  bitRow.style.padding = '4px 18px 8px';
  const maskCanvasWrap = el('div', 'ib-canvas-wrap');
  const maskCanvas = document.createElement('canvas');
  maskCanvas.className = 'ib-plot-canvas';
  maskCanvasWrap.append(maskCanvas);
  const capMask = el('p', 'ib-caption');
  panelMask.append(presetRow, bitRow, maskCanvasWrap, capMask);

  wrap.append(panelCircle, panelMask);
  host.append(wrap);

  // Setup 3D Circle Stage
  const studio = createMiniStudio(stageBox, { yaw: -1.08, pitch: 0.82, distance: 6.6, tx: 0.0, ty: 1.6, tz: 1.0 });
  const grid = new THREE.GridHelper(10, 10, 0xcbd2dc, 0xe4e8ef);
  grid.rotation.x = Math.PI / 2;
  studio.scene.add(grid);

  const refGroup = new THREE.Group();
  studio.scene.add(refGroup);

  // Build 3 distinct color-badged drones for A, B, C!
  const makeRunner = (hex, scale = 0.56) => {
    const q = buildQuadrotor({ scale });
    const badge = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.24, 24),
      new THREE.MeshBasicMaterial({ color: hex, side: THREE.DoubleSide })
    );
    badge.position.z = 0.02;
    q.root.add(badge);
    studio.scene.add(q.root);
    return {
      quad: q,
      color: hex,
      x: 3.2, y: 0, vx: 0, vy: 0, wpIdx: 1, lastPhi: 0, cumAngle: 0,
      trail: [],
      line: null,
    };
  };

  const runnerA = makeRunner(0x64748b, 0.52); // Slate: Discrete N=6
  const runnerB = makeRunner(0xd97706, 0.54); // Amber: Time theta(t)
  const runnerC = makeRunner(0x0071e3, 0.62); // Blue: atan2 + Carrot!

  // Glowing "Carrot" orb + tether line ahead of Runner C!
  const carrotOrb = new THREE.Mesh(
    new THREE.SphereGeometry(0.11, 18, 14),
    new THREE.MeshBasicMaterial({ color: 0xf97316 })
  );
  const carrotTether = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
    new THREE.LineDashedMaterial({ color: 0xf97316, dashSize: 0.1, gapSize: 0.07 })
  );
  studio.scene.add(carrotOrb, carrotTether);

  let viewMode = 'ALL'; // 'ALL' | 'A' | 'B' | 'C'
  let perAxisClamp = false;
  let simClock = 0;
  const Z_ALT = 1.25;

  function rebuildRefCircle() {
    refGroup.clear();
    const r = Number(sRadius.input.value);
    const cx = 1.6, cy = 0;
    const pts = [];
    for (let i = 0; i <= 96; i++) {
      const th = (i / 96) * Math.PI * 2;
      pts.push(new THREE.Vector3(cy + r * Math.sin(th), cx + r * Math.cos(th), Z_ALT));
    }
    const ring = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineDashedMaterial({ color: 0x94a3b8, dashSize: 0.16, gapSize: 0.1 })
    );
    ring.computeLineDistances();
    refGroup.add(ring);

    for (let k = 0; k < 6; k++) {
      const th = (k / 6) * Math.PI * 2;
      const d = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), new THREE.MeshBasicMaterial({ color: 0x94a3b8 }));
      d.position.set(cy + r * Math.sin(th), cx + r * Math.cos(th), Z_ALT);
      refGroup.add(d);
    }
  }

  function resetRunners() {
    const r = Number(sRadius.input.value);
    simClock = 0;
    for (const rn of [runnerA, runnerB, runnerC]) {
      rn.x = 1.6 + r; rn.y = 0; rn.vx = 0; rn.vy = 0; rn.wpIdx = 1; rn.lastPhi = 0; rn.cumAngle = 0;
      rn.trail = [];
      if (rn.line) {
        studio.scene.remove(rn.line);
        rn.line.geometry.dispose();
        rn.line.material.dispose();
        rn.line = null;
      }
    }
    rebuildRefCircle();
  }

  const setCircleMode = (m) => {
    viewMode = m;
    btnRaceAll.classList.toggle('active', m === 'ALL');
    btnA.classList.toggle('active', m === 'A');
    btnB.classList.toggle('active', m === 'B');
    btnC.classList.toggle('active', m === 'C');
    resetRunners();
  };
  btnRaceAll.onclick = () => setCircleMode('ALL');
  btnA.onclick = () => setCircleMode('A');
  btnB.onclick = () => setCircleMode('B');
  btnC.onclick = () => setCircleMode('C');
  btnClampMode.onclick = () => {
    perAxisClamp = !perAxisClamp;
    btnClampMode.classList.toggle('active', perAxisClamp);
    btnClampMode.textContent = perAxisClamp ? '限速：分轴独立截断（45°斜飞畸变!）' : '限速：合速度向量等比限幅';
    resetRunners();
  };
  sParam.input.oninput = () => { sParam.val.textContent = sParam.fmt(sParam.input.value); resetRunners(); };
  sRadius.input.oninput = () => { sRadius.val.textContent = sRadius.fmt(sRadius.input.value); resetRunners(); };
  resetRunners();

  // ---- 12-bit type_mask Valve & Live Drone ----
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
  let maskVal = 8 + 16 + 32 + 64 + 128 + 256 + 2048;
  let maskAnimT = 0;

  const PRESETS = [
    { label: '预设1：定点锁死 (XYZ + Yaw)', mask: 8 + 16 + 32 + 64 + 128 + 256 + 2048 },
    { label: '预设2：第二关纯速度巡航 (VxVyVz + Yaw)', mask: 1 + 2 + 4 + 64 + 128 + 256 + 2048 },
    { label: '预设3：第三关避障黄金组合 (VxVy + Z定高 + Yaw)', mask: 1 + 2 + 32 + 64 + 128 + 256 + 2048 },
    { label: '反例：把位置和速度全忽略掉！', mask: 1 + 2 + 4 + 8 + 16 + 32 + 64 + 128 + 256 + 2048 },
  ];
  const presetBtns = PRESETS.map((pr, idx) => {
    const b = el('button', idx === 0 ? 'active' : '', pr.label);
    b.onclick = () => {
      maskVal = pr.mask;
      presetBtns.forEach((pb, j) => pb.classList.toggle('active', j === idx));
      syncMaskButtons();
    };
    presetRow.append(b);
    return b;
  });

  const bitBtns = BITS.map((b) => {
    const btn = el('button', '', '');
    btn.onclick = () => {
      if (b.bit === 10) return;
      maskVal ^= b.val;
      presetBtns.forEach((pb) => pb.classList.remove('active'));
      syncMaskButtons();
    };
    bitRow.append(btn);
    return { ...b, btn };
  });

  function syncMaskButtons() {
    for (const item of bitBtns) {
      const ignored = (maskVal & item.val) !== 0;
      item.btn.classList.toggle('active', !ignored && item.bit !== 10);
      item.btn.textContent = `${ignored ? '关(1)' : '开(0)'} ${item.name}`;
    }
  }
  syncMaskButtons();

  function drawMaskLive() {
    const { ctx: c, w, h } = prepCanvas2D(maskCanvas, maskCanvasWrap, 240);
    const posXY = (maskVal & 1) === 0 || (maskVal & 2) === 0;
    const posZ = (maskVal & 4) === 0;
    const velXY = (maskVal & 8) === 0 || (maskVal & 16) === 0;
    const yawOn = (maskVal & 1024) === 0;
    const yawRateOn = (maskVal & 2048) === 0;

    const leftW = w * 0.54;
    // Left Card: 3 Physical Control Channel Valves!
    c.fillStyle = '#ffffff'; c.strokeStyle = '#e2e5ec'; c.lineWidth = 1.2;
    roundRect(c, 16, 10, leftW - 24, 172, 12); c.fill(); c.stroke();
    c.fillStyle = '#1d1d1f'; c.font = `600 12px ${SYS_FONT}`;
    c.fillText('飞控三路输入阀门（位=0 开阀放行 · 位=1 关阀忽略）', 28, 30);

    const valves = [
      { name: '⚓ 位置锁定阀 [x, y, z]', open: posXY || posZ, sub: posXY ? (posZ ? 'XYZ 全锁' : '仅锁 XY') : posZ ? '仅锁高度 Z' : '已关闭忽略', col: '#0071e3' },
      { name: '🚀 速度喷口阀 [vx, vy, vz]', open: velXY || (maskVal & 32) === 0, sub: velXY ? '水平速度流激活' : '已关闭忽略', col: '#16a34a' },
      { name: '🧭 航向舵盘阀 [yaw / rate]', open: yawOn || yawRateOn, sub: yawRateOn ? '角速度旋转激活' : yawOn ? '固定朝向锁定' : '已关闭', col: '#d97706' },
    ];
    valves.forEach((v, i) => {
      const vy = 44 + i * 44;
      const pStart = 28, pEnd = leftW - 26, midV = pStart + (pEnd - pStart) * 0.62;
      c.strokeStyle = v.open ? v.col : '#cbd5e1';
      c.globalAlpha = v.open ? 0.25 : 0.7;
      c.lineWidth = 8; c.lineCap = 'round';
      c.beginPath(); c.moveTo(pStart + 145, vy + 14); c.lineTo(pEnd - 8, vy + 14); c.stroke();
      c.globalAlpha = 1;

      if (v.open) {
        for (let k = 0; k < 3; k++) {
          const u = (((maskAnimT * 1.3 + k / 3) % 1) + 1) % 1;
          c.fillStyle = v.col;
          c.beginPath(); c.arc(pStart + 148 + u * (pEnd - pStart - 158), vy + 14, 4, 0, Math.PI * 2); c.fill();
        }
      } else {
        // Red closed valve X
        c.strokeStyle = '#ef4444'; c.lineWidth = 2.5;
        c.beginPath();
        c.moveTo(midV - 6, vy + 8); c.lineTo(midV + 6, vy + 20);
        c.moveTo(midV + 6, vy + 8); c.lineTo(midV - 6, vy + 20);
        c.stroke();
      }
      c.fillStyle = v.open ? '#1d1d1f' : '#94a3b8';
      c.font = `600 11.5px ${SYS_FONT}`;
      c.fillText(v.name, pStart, vy + 13);
      c.fillStyle = v.open ? v.col : '#94a3b8';
      c.font = `10.5px ${MONO_FONT}`;
      c.fillText(v.sub, pStart, vy + 28);
    });

    // Right Card: Live Mini Top-Down Drone Response!
    const rx = leftW + 4, rw = w - rx - 16;
    c.fillStyle = '#ffffff'; c.strokeStyle = '#e2e5ec'; c.lineWidth = 1.2;
    roundRect(c, rx, 10, rw, 172, 12); c.fill(); c.stroke();
    c.fillStyle = '#1d1d1f'; c.font = `600 12px ${SYS_FONT}`;
    c.fillText('右侧：该掩码下飞机真实运动反应', rx + 14, 30);

    const mcx = rx + rw * 0.5, mcy = 104;
    // Grid crosshair
    c.strokeStyle = '#f1f5f9'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(rx + 20, mcy); c.lineTo(rx + rw - 20, mcy); c.moveTo(mcx, 42); c.lineTo(mcx, 168); c.stroke();

    let dx = mcx, dy = mcy, yaw = 0, statusTxt = '';
    if (!posXY && !velXY) {
      dx = mcx + Math.sin(maskAnimT * 1.1) * 14;
      dy = mcy + Math.cos(maskAnimT * 0.8) * 10;
      statusTxt = '⚠ XY位置和速度全被忽略！水平无主控飘移';
    } else if (posXY && !velXY) {
      // Locked tightly onto pulsing blue anchor!
      c.strokeStyle = '#0071e3'; c.setLineDash([4, 3]);
      c.beginPath(); c.arc(mcx + 36, mcy - 14, 18, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
      dx = mcx + 36; dy = mcy - 14;
      statusTxt = '⚓ 定点锁死：死死钉在期望坐标锚点上';
    } else if (!posXY && velXY) {
      // Smooth cruising along green velocity jet!
      const u = ((maskAnimT * 0.45) % 1);
      dx = rx + 42 + u * (rw - 84);
      dy = mcy - Math.sin(u * Math.PI) * 24;
      c.strokeStyle = '#16a34a'; c.lineWidth = 2.2;
      c.beginPath(); c.moveTo(dx - 26, dy + 4); c.lineTo(dx, dy); c.stroke();
      statusTxt = `🚀 速度巡航中 ${posZ ? '(Z定高锁稳!)' : '(纯三维速度流)'}`;
    } else {
      dx = mcx + Math.sin(maskAnimT * 14) * 6;
      statusTxt = '⚡ 位置+速度同时开启（复合前馈模式）';
    }
    if (yawRateOn) yaw = maskAnimT * 2.8;

    // Draw mini top-down quadrotor
    c.save();
    c.translate(dx, dy);
    c.rotate(yaw);
    c.strokeStyle = '#334155'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(-14, -14); c.lineTo(14, 14); c.moveTo(14, -14); c.lineTo(-14, 14); c.stroke();
    for (const [px, py] of [[-14, -14], [14, -14], [-14, 14], [14, 14]]) {
      c.fillStyle = !posXY && !velXY ? '#94a3b8' : '#0071e3';
      c.beginPath(); c.arc(px, py, 6.5, 0, Math.PI * 2); c.fill();
    }
    c.fillStyle = '#f97316';
    c.beginPath(); c.moveTo(0, -16); c.lineTo(-4, -8); c.lineTo(4, -8); c.closePath(); c.fill();
    c.restore();

    c.fillStyle = !posXY && !velXY ? '#dc2626' : '#0f172a';
    c.font = `600 10.5px ${SYS_FONT}`;
    c.fillText(statusTxt, rx + 14, 172);

    // Bottom live C++ code bar
    const sumExpr = BITS.filter((b) => (maskVal & b.val) !== 0).map((b) => b.val).join(' + ') || '0';
    const bin = '0b' + maskVal.toString(2).padStart(12, '0');
    c.fillStyle = '#f8fafc'; c.strokeStyle = '#cbd5e1';
    roundRect(c, 16, 192, w - 32, 38, 9); c.fill(); c.stroke();
    c.fillStyle = '#0071e3'; c.font = `600 11.5px ${MONO_FONT}`;
    c.fillText(`setpoint_raw.type_mask = ${sumExpr};  // 十进制 ${maskVal} (${bin})`, 28, 215);

    capMask.textContent =
      '一眼记牢：type_mask 里加上的数字代表“关掉该阀门（Ignore=1）”，没加的数字才是打开生效的控制通道！';
  }

  tabCircle.onclick = () => {
    tabCircle.classList.add('active'); tabMask.classList.remove('active');
    panelCircle.hidden = false; panelMask.hidden = true;
  };
  tabMask.onclick = () => {
    tabMask.classList.add('active'); tabCircle.classList.remove('active');
    panelMask.hidden = false; panelCircle.hidden = true;
  };

  function stepRunner(rn, mode, dt, cx, cy, r, pace) {
    let tx = cx + r, ty = cy;
    if (mode === 'A') {
      const N = 6;
      const th = ((rn.wpIdx % N) / N) * Math.PI * 2;
      tx = cx + r * Math.cos(th);
      ty = cy + r * Math.sin(th);
      if (Math.hypot(tx - rn.x, ty - rn.y) < 0.17) rn.wpIdx = (rn.wpIdx + 1) % N;
    } else if (mode === 'B') {
      const T = 4.6 / pace;
      const th = ((Math.PI * 2) / T) * simClock;
      tx = cx + r * Math.cos(th);
      ty = cy + r * Math.sin(th);
    } else {
      const phi = Math.atan2(rn.y - cy, rn.x - cx);
      let dPhi = phi - rn.lastPhi;
      if (dPhi > Math.PI) dPhi -= Math.PI * 2;
      if (dPhi < -Math.PI) dPhi += Math.PI * 2;
      rn.cumAngle += Math.abs(dPhi);
      rn.lastPhi = phi;
      const delta = (28 * pace * Math.PI) / 180;
      const th = phi + delta;
      tx = cx + r * Math.cos(th);
      ty = cy + r * Math.sin(th);
      // Position the glowing Carrot right at Runner C's lookahead point!
      carrotOrb.position.set(ty, tx, Z_ALT);
      carrotTether.geometry.setFromPoints([
        new THREE.Vector3(rn.y, rn.x, Z_ALT),
        new THREE.Vector3(ty, tx, Z_ALT),
      ]);
      carrotTether.computeLineDistances();
    }

    const kp = 1.9, vmax = 1.38 * pace;
    let dvx = kp * (tx - rn.x), dvy = kp * (ty - rn.y);
    if (perAxisClamp) {
      dvx = Math.max(-vmax, Math.min(vmax, dvx));
      dvy = Math.max(-vmax, Math.min(vmax, dvy));
    } else {
      const mag = Math.hypot(dvx, dvy);
      if (mag > vmax) { dvx = (dvx / mag) * vmax; dvy = (dvy / mag) * vmax; }
    }
    rn.vx += (dvx - rn.vx) * Math.min(1, dt * 4.2);
    rn.vy += (dvy - rn.vy) * Math.min(1, dt * 4.2);
    rn.x += rn.vx * dt;
    rn.y += rn.vy * dt;

    rn.trail.push(new THREE.Vector3(rn.y, rn.x, Z_ALT));
    if (rn.trail.length > 280) rn.trail.shift();
    if (rn.line) {
      studio.scene.remove(rn.line);
      rn.line.geometry.dispose();
      rn.line.material.dispose();
    }
    if (rn.trail.length > 1 && rn.quad.root.visible) {
      rn.line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(rn.trail),
        new THREE.LineBasicMaterial({ color: rn.color })
      );
      studio.scene.add(rn.line);
    }

    rn.quad.root.position.set(rn.y, rn.x, Z_ALT);
    rn.quad.root.rotation.set(
      Math.max(-0.22, Math.min(0.22, -rn.vx * 0.14)),
      Math.max(-0.22, Math.min(0.22, rn.vy * 0.14)),
      0,
      'ZYX'
    );
    rn.quad.setRotorSpeeds([0.92, 0.92, 0.92, 0.92], dt, false);
  }

  return startLoop(
    wrap,
    (dt) => {
      maskAnimT += dt;
      if (!panelMask.hidden) {
        drawMaskLive();
        return;
      }

      simClock += dt;
      const cx = 1.6, cy = 0;
      const r = Number(sRadius.input.value);
      const pace = Number(sParam.input.value);

      runnerA.quad.root.visible = viewMode === 'ALL' || viewMode === 'A';
      runnerB.quad.root.visible = viewMode === 'ALL' || viewMode === 'B';
      runnerC.quad.root.visible = viewMode === 'ALL' || viewMode === 'C';
      carrotOrb.visible = runnerC.quad.root.visible;
      carrotTether.visible = runnerC.quad.root.visible;

      if (runnerA.quad.root.visible) stepRunner(runnerA, 'A', dt, cx, cy, r, pace);
      if (runnerB.quad.root.visible) stepRunner(runnerB, 'B', dt, cx, cy, r, pace);
      if (runnerC.quad.root.visible) stepRunner(runnerC, 'C', dt, cx, cy, r, pace);

      const rB = Math.hypot(runnerB.x - cx, runnerB.y - cy).toFixed(2);
      const rC = Math.hypot(runnerC.x - cx, runnerC.y - cy).toFixed(2);
      capCircle.textContent =
        viewMode === 'ALL'
          ? `三机同场实测（设定半径 ${r.toFixed(1)}m）：灰机 A 飞成六边形折线；黄机 B 追不上旋转目标向圆心切弦缩水至 ${rB}m；蓝机 C 追着前方橙色“胡萝卜”稳稳贴住 ${rC}m 圆周！`
          : `当前单独观察方案 ${viewMode}：可随时切回“★ 三机同场绕圈PK”直观对比三条轨迹的几何差异。`;

      studio.renderer.render(studio.scene, studio.camera);
    },
    () => studio.dispose()
  );
}
