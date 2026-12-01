/**
 * Chapters 5–6 Vision & Deep Learning Visualizers aligned with AirHUST Special Topics 1 & 4 + Vision Lab:
 * 1. mountCameraMatrixServo ('airhust-camera-matrix-servo'): 4-frame Pinhole Camera Homogeneous Matrices & 5-Target Downward Servo
 * 2. mountYoloLab ('airhust-yolo-lab'): Normalized YOLO Label / IoU / CIoU / NMS Sandbox & results.csv Training Diagnostics
 */
import * as THREE from '../three.module.min.js';
import { buildQuadrotor, createContactShadow } from './quadrotor-model.mjs';
import { el, makeSlider, roundRect, prepCanvas2D, createMiniStudio, startLoop, SYS_FONT, MONO_FONT } from './interactive-studio.mjs';

/* ============================================================================
 * 1. Chapter 5 — Homogeneous Camera Transform Chain + Downward Visual Servo
 * ============================================================================ */
export function mountCameraMatrixServo(host) {
  const wrap = el('div', 'ib-card');
  const tabs = el('div', 'ib-header-tabs');
  const tabMat = el('button', 'active', '针孔相机齐次变换链 (Hw→Hb→Hc→像素) 与射线反投影');
  const tabServo = el('button', '', '下视相机五类赛题靶标识别与比例死区降落');
  tabs.append(tabMat, tabServo);
  wrap.append(tabs);

  // ---- Panel A: Homogeneous Transform Matrices & Ray Back-projection ----
  const panelMat = el('div', 'ib-panel');
  const splitMat = el('div', 'ib-split');
  const leftMatPane = el('div', 'ib-split-pane');
  const matCanvas = document.createElement('canvas');
  matCanvas.className = 'ib-bus-canvas';
  leftMatPane.append(matCanvas);

  const rightMatStage = el('div', 'ib-split-pane ib-stage ib-stage-compact');
  const legMat = el('div', 'ib-legend');
  legMat.innerHTML =
    '<span><i style="background:#0071e3"></i>机体 FLU / 虚拟像素面</span>' +
    '<span><i style="background:#ef4444"></i>光心透视投影射线</span>' +
    '<span><i style="background:#d97706"></i>未知 Zc 射线不确定段</span>';
  rightMatStage.append(legMat);
  splitMat.append(leftMatPane, rightMatStage);

  const matChips = el('div', 'ib-chip-row');
  matChips.style.padding = '12px 18px 0';
  const btnCamMount = el('button', 'active', '外参模式：下视 USB CAM (Xb=-Yc, Yb=-Xc, Zb=-Zc)');
  const btnUnknownZ = el('button', '', '演示思考题：擦除高度 Zc（单像素无法唯一确定 3D 点！）');
  matChips.append(btnCamMount, btnUnknownZ);

  const matSliders = el('div', 'ib-sliders');
  const sAlt = makeSlider('飞机高度 Zw', 0.9, 2.5, 0.1, 1.6, (v) => `${Number(v).toFixed(1)} m`);
  const sYaw = makeSlider('机头逆时针角 θ', -60, 60, 5, 15, (v) => `${v}°`);
  const sFx = makeSlider('内参焦距 fx=fy', 260, 540, 20, 380, (v) => `${v} pix`);
  const sTx = makeSlider('地面靶标 Xw', -0.6, 0.8, 0.1, 0.3, (v) => `${Number(v).toFixed(1)} m`);
  matSliders.append(sAlt.row, sYaw.row, sFx.row, sTx.row);
  const capMat = el('p', 'ib-caption');
  panelMat.append(splitMat, matChips, matSliders, capMat);

  // ---- Panel B: 5-Target Vision Lab & Downward Visual Servo ----
  const panelServo = el('div', 'ib-panel');
  panelServo.hidden = true;
  const targetRow = el('div', 'ib-chip-row');
  targetRow.style.padding = '12px 18px 8px';

  const splitServo = el('div', 'ib-split');
  const servoStageBox = el('div', 'ib-split-pane ib-stage ib-stage-compact');
  const legServo = el('div', 'ib-legend');
  legServo.innerHTML = '<span><i style="background:#0071e3"></i>下视视锥视野</span><span><i style="background:#16a34a"></i>对准死区范围</span>';
  servoStageBox.append(legServo);

  const hudPane = el('div', 'ib-split-pane');
  const hudCanvas = document.createElement('canvas');
  hudCanvas.className = 'ib-bus-canvas';
  hudPane.append(hudCanvas);
  splitServo.append(servoStageBox, hudPane);

  const servoSliders = el('div', 'ib-sliders');
  const sLight = makeSlider('环境强光偏移 (对比 BGR vs HSV)', 0, 90, 10, 0, (v) => `+${v} 亮度`);
  const sServoKp = makeSlider('视觉对准增益 Kp', 0.5, 3.4, 0.2, 1.2, (v) => Number(v).toFixed(1));
  const btnColorMode = el('button', 'ib-reset-btn active', '当前：HSV 阈值 + 面积去噪');
  const btnTagDict = el('button', 'ib-reset-btn active', '字典：36h11 (正确)');
  servoSliders.append(sLight.row, sServoKp.row, btnColorMode, btnTagDict);
  const capServo = el('p', 'ib-caption');
  panelServo.append(targetRow, splitServo, servoSliders, capServo);

  wrap.append(panelMat, panelServo);
  host.append(wrap);

  // Build Panel A 3D Studio
  const studioA = createMiniStudio(rightMatStage, { yaw: -0.78, pitch: 0.46, distance: 4.8, tx: 0.0, ty: 0.1, tz: 0.8 });
  const gridA = new THREE.GridHelper(6, 6, 0xcbd2dc, 0xe4e8ef);
  gridA.rotation.x = Math.PI / 2;
  studioA.scene.add(gridA);
  const quadA = buildQuadrotor({ scale: 0.72 });
  studioA.scene.add(quadA.root);

  // World axes helper at origin + virtual image plane under drone + ground point + ray
  const worldAxes = new THREE.AxesHelper(0.65);
  const bodyAxes = new THREE.AxesHelper(0.45);
  quadA.root.add(bodyAxes);

  const imgPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(0.64, 0.48),
    new THREE.MeshBasicMaterial({ color: 0x0071e3, side: THREE.DoubleSide, transparent: true, opacity: 0.18 })
  );
  const imgBorder = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.PlaneGeometry(0.64, 0.48)),
    new THREE.LineBasicMaterial({ color: 0x0071e3 })
  );
  imgPlane.add(imgBorder);

  const groundDot = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12), new THREE.MeshBasicMaterial({ color: 0xef4444 }));
  const pixelDot = new THREE.Mesh(new THREE.SphereGeometry(0.038, 12, 10), new THREE.MeshBasicMaterial({ color: 0x0071e3 }));
  const projRay = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
    new THREE.LineBasicMaterial({ color: 0xef4444 })
  );
  const ambigGroup = new THREE.Group();
  studioA.scene.add(worldAxes, imgPlane, groundDot, pixelDot, projRay, ambigGroup);

  let unknownZ = false;
  let forwardT265 = false;
  btnCamMount.onclick = () => {
    forwardT265 = !forwardT265;
    btnCamMount.textContent = forwardT265
      ? '外参模式：前视 T265 (Xb=Zc, Yb=-Xc, Zb=-Yc)'
      : '外参模式：下视 USB CAM (Xb=-Yc, Yb=-Xc, Zb=-Zc)';
  };
  btnUnknownZ.onclick = () => {
    unknownZ = !unknownZ;
    btnUnknownZ.classList.toggle('active', unknownZ);
  };
  for (const s of [sAlt, sYaw, sFx, sTx]) {
    s.input.oninput = () => { s.val.textContent = s.fmt(s.input.value); };
  }

  // Build Panel B 3D Studio & 5 Targets
  const studioB = createMiniStudio(servoStageBox, { yaw: -0.95, pitch: 0.56, distance: 4.9, tx: 0.0, ty: 0.8, tz: 0.65 });
  const gridB = new THREE.GridHelper(6, 6, 0xcbd2dc, 0xe4e8ef);
  gridB.rotation.x = Math.PI / 2;
  studioB.scene.add(gridB);
  const quadB = buildQuadrotor({ scale: 0.68 });
  studioB.scene.add(quadB.root);

  const padMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.65, 0.65),
    new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })
  );
  padMesh.position.set(0.25, 1.0, 0.01);
  const padEdge = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.PlaneGeometry(0.65, 0.65)),
    new THREE.LineBasicMaterial({ color: 0x0071e3 })
  );
  padEdge.position.copy(padMesh.position);
  const frustumLines = new THREE.LineSegments(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ color: 0x0071e3, transparent: true, opacity: 0.5 })
  );
  studioB.scene.add(padMesh, padEdge, frustumLines);

  const TARGETS = [
    { id: 'color', label: '任务1：红绿蓝色块 + 噪点' },
    { id: 'qr', label: '任务2：二维码 (Quiet Zone)' },
    { id: 'tag', label: '任务3：AprilTag 36h11' },
    { id: 'ocr', label: '任务4：AIRHUST 文字 OCR' },
    { id: 'yolo', label: '任务5：队徽 YOLO 检测' },
  ];
  const sv = {
    task: 'color',
    useHsv: true,
    rightDict: true,
    dx: 0.74,
    dy: 0.06,
    dz: 1.45,
    vx: 0,
    vy: 0,
  };
  const resetServo = (tid) => {
    sv.task = tid;
    sv.dx = 0.74; sv.dy = 0.06; sv.dz = 1.45; sv.vx = 0; sv.vy = 0;
  };
  const tBtns = TARGETS.map((t, i) => {
    const b = el('button', i === 0 ? 'active' : '', t.label);
    b.onclick = () => {
      tBtns.forEach((btn, j) => btn.classList.toggle('active', i === j));
      resetServo(t.id);
    };
    targetRow.append(b);
    return b;
  });
  const btnReplayServo = el('button', '', '重飞对准');
  btnReplayServo.onclick = () => resetServo(sv.task);
  targetRow.append(btnReplayServo);

  btnColorMode.onclick = () => {
    sv.useHsv = !sv.useHsv;
    btnColorMode.classList.toggle('active', sv.useHsv);
    btnColorMode.textContent = sv.useHsv ? '当前：HSV 阈值 + 面积去噪' : '当前：BGR 固定阈值 (易受光照干扰)';
  };
  btnTagDict.onclick = () => {
    sv.rightDict = !sv.rightDict;
    btnTagDict.classList.toggle('active', sv.rightDict);
    btnTagDict.textContent = sv.rightDict ? '字典：36h11 (正确)' : '字典：误选 25h9 (零报错零检出!)';
  };
  sLight.input.oninput = () => { sLight.val.textContent = sLight.fmt(sLight.input.value); };
  sServoKp.input.oninput = () => { sServoKp.val.textContent = sServoKp.fmt(sServoKp.input.value); };

  tabMat.onclick = () => {
    tabMat.classList.add('active'); tabServo.classList.remove('active');
    panelMat.hidden = false; panelServo.hidden = true;
  };
  tabServo.onclick = () => {
    tabServo.classList.add('active'); tabMat.classList.remove('active');
    panelServo.hidden = false; panelMat.hidden = true;
  };

  return startLoop(
    wrap,
    (dt) => {
      if (!panelMat.hidden) {
        const Zw = Number(sAlt.input.value);
        const thDeg = Number(sYaw.input.value);
        const th = (thDeg * Math.PI) / 180;
        const fx = Number(sFx.input.value);
        const pxW = Number(sTx.input.value), pyW = 0.20, pzW = 0.0;

        // Drone at (Xw=0, Yw=0, Zw) in FLU world: Three.js X=-Yw, Y=Xw, Z=Zw
        quadA.root.position.set(0, 0, Zw);
        quadA.root.rotation.set(0, 0, th, 'ZYX');
        quadA.setRotorSpeeds([0.85, 0.85, 0.85, 0.85], dt, false);

        // World -> Body FLU: Cb = Rz(-th) * (Cw - Origin_b)
        const dxW = pxW - 0, dyW = pyW - 0, dzW = (forwardT265 ? Zw - 0.15 : pzW) - Zw;
        const Xb = dxW * Math.cos(th) + dyW * Math.sin(th);
        const Yb = -dxW * Math.sin(th) + dyW * Math.cos(th);
        const Zb = dzW;

        // Body FLU -> Camera (Xc, Yc, Zc) per Zhou Yutong slide 12!
        let Xc, Yc, Zc;
        if (!forwardT265) {
          // Downward USB CAM: Xb = -Yc, Yb = -Xc, Zb = -Zc  =>  Xc = -Yb, Yc = -Xb, Zc = -Zb
          Xc = -Yb; Yc = -Xb; Zc = Math.max(0.2, -Zb);
        } else {
          // Forward T265: Xb = Zc, Yb = -Xc, Zb = -Yc => Xc = -Yb, Yc = -Zb, Zc = Xb
          Xc = -Yb; Yc = -Zb; Zc = Math.max(0.2, Xb + 1.2);
        }
        const u = 320 + (Xc / Zc) * fx;
        const v = 240 + (Yc / Zc) * fx;
        const inFov = u >= 0 && u <= 640 && v >= 0 && v <= 480;

        // Update 3D visuals
        const target3 = new THREE.Vector3(-pyW, forwardT265 ? pxW + 1.2 : pxW, forwardT265 ? Zw - 0.15 : 0.02);
        groundDot.position.copy(target3);
        const camOrigin3 = new THREE.Vector3(0, 0, Zw - 0.06);
        const planeDist = 0.42;
        if (!forwardT265) {
          imgPlane.position.set(0, 0, Zw - 0.06 - planeDist);
          imgPlane.rotation.set(0, 0, th);
        } else {
          imgPlane.position.set(-Math.sin(th) * planeDist, Math.cos(th) * planeDist, Zw - 0.06);
          imgPlane.rotation.set(Math.PI / 2, 0, th);
        }
        const rayDir = target3.clone().sub(camOrigin3).normalize();
        pixelDot.position.copy(camOrigin3).addScaledVector(rayDir, planeDist);
        projRay.geometry.setFromPoints([camOrigin3, target3]);

        ambigGroup.clear();
        if (unknownZ) {
          for (const scale of [0.55, 0.8, 1.25]) {
            const pA = camOrigin3.clone().addScaledVector(rayDir, camOrigin3.distanceTo(target3) * scale);
            const sp = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), new THREE.MeshBasicMaterial({ color: 0xd97706 }));
            sp.position.copy(pA);
            ambigGroup.add(sp);
          }
        }
        studioA.renderer.render(studioA.scene, studioA.camera);

        // Left Matrix Derivation Canvas
        const { ctx: c, w, h } = prepCanvas2D(matCanvas, leftMatPane, leftMatPane.clientHeight || 380);
        const box = (y, ch, title, lines, border = '#e2e5ec') => {
          c.fillStyle = '#fff'; c.strokeStyle = border; c.lineWidth = 1.2;
          roundRect(c, 14, y, w - 28, ch, 10); c.fill(); c.stroke();
          c.fillStyle = '#1d1d1f'; c.font = `600 11.5px ${SYS_FONT}`;
          c.fillText(title, 24, y + 20);
          lines.forEach((ln, idx) => {
            c.fillStyle = ln.col || '#424245';
            c.font = `11px ${MONO_FONT}`;
            c.fillText(ln.t, 24, y + 40 + idx * 18);
          });
        };
        box(12, 80, '① 世界系 Hw → 机体系 Hb (FLU 齐次变换 Tw→b)', [
          { t: `Pw = [${pxW.toFixed(2)}, ${pyW.toFixed(2)}, ${(forwardT265 ? Zw - 0.15 : 0).toFixed(2)}, 1]ᵀ  (末维 w=1 受平移)` },
          { t: `Pb = [${Xb.toFixed(2)}, ${Yb.toFixed(2)}, ${Zb.toFixed(2)}, 1]ᵀ   (θ=${thDeg}°)`, col: '#0071e3' },
        ]);
        box(100, 80, `② 机体系 Hb → 相机系 Hc (${forwardT265 ? '前视 T265' : '下视 USB CAM'})`, [
          { t: `Pc = [${Xc.toFixed(2)}, ${Yc.toFixed(2)}, ${Zc.toFixed(2)}]ᵀ m` },
          { t: `归一化平面 (除以 Zc 非线性！): [${(Xc / Zc).toFixed(3)}, ${(Yc / Zc).toFixed(3)}, 1]ᵀ`, col: '#0071e3' },
        ]);
        box(188, 82, '③ 内参矩阵 K 缩放平移 → 像素坐标 (u, v)', [
          { t: `K = [[${fx}, 0, 320], [0, ${fx}, 240], [0, 0, 1]]` },
          {
            t: `像素 (u, v) = (${u.toFixed(1)}, ${v.toFixed(1)})  ${inFov ? '✓ 在 640×480 画幅内' : '⚠ 超出视野边界!'}`,
            col: inFov ? '#16a34a' : '#dc2626',
          },
        ]);
        box(
          278,
          88,
          '④ 逆问题（像素 → 世界 3D 坐标反解）',
          unknownZ
            ? [
                { t: '⚠ 缺少深度 Zc：3×4 广义逆只能求出穿过光心的射线！', col: '#d97706' },
                { t: '射线上橙色点在图像上投影在同一个 (u,v)，无法唯一确定地面点。', col: '#92400e' },
              ]
            : [
                { t: `已知高度 Zc=${Zc.toFixed(2)}m: Xc=(u-320)·Zc/fx = ${Xc.toFixed(2)}m` },
                { t: `再左乘 (Tb→c · Tw→b)⁻¹ 唯一还原 Pw=(${pxW.toFixed(2)}, ${pyW.toFixed(2)}) m ✓`, col: '#16a34a' },
              ],
          unknownZ ? '#f59e0b' : '#e2e5ec'
        );

        capMat.textContent =
          '对应《相机原理和变换矩阵》P12–P43：点齐次坐标末维为 1（叠加平移），向量末维为 0（仅受旋转）；透视除法 1/Zc 是非线性步骤，反投影必须由高度计/雷达或 PnP 提供 Zc。';
      } else {
        // Panel B: Visual servoing over target at (x=1.0, y=0.25)
        const tx = 1.0, ty = 0.25;
        const lightShift = Number(sLight.input.value);
        const kp = Number(sServoKp.input.value);

        // Detection validity check (simulating real pitfalls from Vision Lab!)
        const bgrBroken = sv.task === 'color' && !sv.useHsv && lightShift >= 40;
        const tagBroken = sv.task === 'tag' && !sv.rightDict;
        const detected = !bgrBroken && !tagBroken;

        if (detected) {
          const ex = tx - sv.dx, ey = ty - sv.dy;
          const deadband = kp <= 2.0 ? 0.035 : 0.0; // high Kp without deadband oscillates!
          let dvx = Math.abs(ex) < deadband ? 0 : kp * ex;
          let dvy = Math.abs(ey) < deadband ? 0 : kp * ey;
          const damping = kp > 2.2 ? 1.3 : 4.2;
          sv.vx += (dvx - sv.vx) * Math.min(1, dt * damping);
          sv.vy += (dvy - sv.vy) * Math.min(1, dt * damping);
          sv.dx += sv.vx * dt;
          sv.dy += sv.vy * dt;
          if (Math.hypot(ex, ey) < 0.06 && kp <= 2.2) {
            sv.dz = Math.max(0.08, sv.dz - dt * 0.55);
          }
        }

        quadB.root.position.set(sv.dy, sv.dx, sv.dz);
        quadB.setRotorSpeeds(sv.dz > 0.1 ? [0.9, 0.9, 0.9, 0.9] : [0, 0, 0, 0], dt, false);
        const halfFov = Math.max(0.08, sv.dz * 0.48);
        const c3 = new THREE.Vector3(sv.dy, sv.dx, sv.dz - 0.04);
        const corners = [
          new THREE.Vector3(sv.dy - halfFov, sv.dx - halfFov, 0.02),
          new THREE.Vector3(sv.dy + halfFov, sv.dx - halfFov, 0.02),
          new THREE.Vector3(sv.dy + halfFov, sv.dx + halfFov, 0.02),
          new THREE.Vector3(sv.dy - halfFov, sv.dx + halfFov, 0.02),
        ];
        frustumLines.geometry.setFromPoints([
          c3, corners[0], c3, corners[1], c3, corners[2], c3, corners[3],
          corners[0], corners[1], corners[1], corners[2], corners[2], corners[3], corners[3], corners[0],
        ]);
        studioB.renderer.render(studioB.scene, studioB.camera);

        // Right simulated /usb_cam/image_raw HUD
        const { ctx: c, w, h } = prepCanvas2D(hudCanvas, hudPane, hudPane.clientHeight || 380);
        const imgX = 20, imgY = 38, imgW = w - 40, imgH = h - 82;
        const bgLum = Math.min(255, 236 + Math.round(lightShift * 0.2));
        c.fillStyle = `rgb(${bgLum},${bgLum},${bgLum})`;
        c.strokeStyle = '#cbd5e1';
        roundRect(c, imgX, imgY, imgW, imgH, 12);
        c.fill(); c.stroke();

        c.fillStyle = '#1d1d1f'; c.font = `600 12px ${MONO_FONT}`;
        c.fillText('/usb_cam/image_raw (cv_bridge → bgr8)', 22, 25);

        // Project target relative to drone into HUD pixels
        const cx = imgX + imgW / 2, cy = imgY + imgH / 2;
        const scalePx = (imgW * 0.5) / Math.max(0.25, halfFov);
        const px = cx + (ty - sv.dy) * scalePx;
        const py = cy - (tx - sv.dx) * scalePx;

        c.save();
        c.beginPath(); roundRect(c, imgX, imgY, imgW, imgH, 12); c.clip();

        if (sv.task === 'color') {
          // 3 circles + noise dot (exact task 1!)
          c.fillStyle = '#ef4444'; c.beginPath(); c.arc(px - 48, py, 18, 0, Math.PI * 2); c.fill();
          c.fillStyle = '#22c55e'; c.beginPath(); c.arc(px, py - 32, 18, 0, Math.PI * 2); c.fill();
          c.fillStyle = '#2563eb'; c.beginPath(); c.arc(px, py, 20, 0, Math.PI * 2); c.fill();
          c.fillStyle = '#ef4444'; c.beginPath(); c.arc(px + 42, py + 28, 3, 0, Math.PI * 2); c.fill(); // tiny noise dot filtered by min_area!
        } else if (sv.task === 'qr') {
          c.fillStyle = '#ffffff'; c.fillRect(px - 30, py - 30, 60, 60); // 4-module Quiet Zone!
          c.fillStyle = '#111827'; c.fillRect(px - 22, py - 22, 44, 44);
          c.fillStyle = '#ffffff'; c.fillRect(px - 14, py - 14, 28, 28);
          c.fillStyle = '#111827'; c.fillRect(px - 7, py - 7, 14, 14);
        } else if (sv.task === 'tag') {
          c.fillStyle = '#ffffff'; c.fillRect(px - 28, py - 28, 56, 56);
          c.fillStyle = '#111827'; c.fillRect(px - 22, py - 22, 44, 44);
          c.fillStyle = '#ffffff'; c.fillRect(px - 12, py - 12, 10, 10); c.fillRect(px + 2, py + 2, 10, 10);
        } else if (sv.task === 'ocr') {
          c.fillStyle = '#ffffff'; c.fillRect(px - 44, py - 20, 88, 40);
          c.fillStyle = '#111827'; c.font = `700 15px ${MONO_FONT}`; c.fillText('AIRHUST', px - 34, py + 5);
        } else {
          c.fillStyle = '#ffffff'; c.fillRect(px - 28, py - 28, 56, 56);
          c.fillStyle = '#0071e3'; c.beginPath(); c.arc(px, py, 19, 0, Math.PI * 2); c.fill();
          c.fillStyle = '#fff'; c.font = `700 10px ${SYS_FONT}`; c.fillText('HUST', px - 14, py + 4);
        }

        // Crosshair at image principal point (cx, cy)
        c.strokeStyle = '#94a3b8'; c.setLineDash([4, 4]);
        c.beginPath(); c.moveTo(cx, imgY); c.lineTo(cx, imgY + imgH); c.moveTo(imgX, cy); c.lineTo(imgX + imgW, cy); c.stroke();
        c.setLineDash([]);

        if (detected) {
          c.strokeStyle = '#16a34a'; c.lineWidth = 2;
          c.strokeRect(px - 28, py - 28, 56, 56);
          c.strokeStyle = '#0071e3';
          c.beginPath(); c.moveTo(cx, cy); c.lineTo(px, py); c.stroke();
        }
        c.restore();

        c.fillStyle = detected ? '#16a34a' : '#dc2626';
        c.font = `600 11.5px ${SYS_FONT}`;
        c.fillText(
          bgrBroken
            ? '✕ 光照增强后 BGR 固定阈值掩膜失效！请切回 HSV 空间'
            : tagBroken
              ? '✕ 字典误设为 DICT_APRILTAG_25h9：0 报错但检出为 0！'
              : `✓ 已锁定靶标中心 Δu=${Math.round(px - cx)}px, Δv=${Math.round(py - cy)}px · 高度 ${sv.dz.toFixed(2)}m`,
          22,
          h - 18
        );

        capServo.textContent =
          kp > 2.2
            ? `⚠ 对准比例系数 Kp=${kp.toFixed(1)} 过大且缺少死区：无人机在靶标正上方反复过冲震荡，正如《板块四常见问题》所述需调小比例并加死区！`
            : '下视相机通过 cv_bridge 转 bgr8 后提取靶标像素中心，将像素偏差 (Δu, Δv) 换算为水平速度指令平稳收敛至正上方完成降落。';
      }
    },
    () => {
      studioA.dispose();
      studioB.dispose();
    }
  );
}

/* ============================================================================
 * 2. Chapter 6 — YOLO Normalized Labels, IoU / CIoU / NMS & Training Diagnostics
 * ============================================================================ */
export function mountYoloLab(host) {
  const wrap = el('div', 'ib-card');
  const tabs = el('div', 'ib-header-tabs');
  const tabNms = el('button', 'active', 'YOLO 归一化标注、CIoU 与 NMS 非极大值抑制');
  const tabDiag = el('button', '', 'results.csv 训练曲线与四类典型缺陷诊断');
  tabs.append(tabNms, tabDiag);
  wrap.append(tabs);

  // ---- Panel A: Normalized Label + IoU + NMS ----
  const panelNms = el('div', 'ib-panel');
  const nmsWrap = el('div', 'ib-canvas-wrap');
  nmsWrap.style.paddingTop = '12px';
  const nmsCanvas = document.createElement('canvas');
  nmsCanvas.className = 'ib-plot-canvas';
  nmsWrap.append(nmsCanvas);

  const nmsSliders = el('div', 'ib-sliders');
  const sConf = makeSlider('推理置信度阈值 conf', 0.15, 0.92, 0.05, 0.45, (v) => Number(v).toFixed(2));
  const sIouTh = makeSlider('NMS 抑制重叠阈值 iou', 0.20, 0.85, 0.05, 0.50, (v) => Number(v).toFixed(2));
  const sShift = makeSlider('主预测框偏移测试', -45, 45, 5, 8, (v) => `${v} px`);
  nmsSliders.append(sConf.row, sIouTh.row, sShift.row);
  const capNms = el('p', 'ib-caption');
  panelNms.append(nmsWrap, nmsSliders, capNms);

  // ---- Panel B: results.csv Training Diagnostics ----
  const panelDiag = el('div', 'ib-panel');
  panelDiag.hidden = true;
  const diagRow = el('div', 'ib-chip-row');
  diagRow.style.padding = '12px 18px 8px';
  const diagWrap = el('div', 'ib-canvas-wrap');
  const diagCanvas = document.createElement('canvas');
  diagCanvas.className = 'ib-plot-canvas';
  diagWrap.append(diagCanvas);
  const capDiag = el('p', 'ib-caption');
  panelDiag.append(diagRow, diagWrap, capDiag);

  wrap.append(panelNms, panelDiag);
  host.append(wrap);

  function boxIoU(a, b) {
    const ax0 = a.cx - a.w / 2, ay0 = a.cy - a.h / 2, ax1 = a.cx + a.w / 2, ay1 = a.cy + a.h / 2;
    const bx0 = b.cx - b.w / 2, by0 = b.cy - b.h / 2, bx1 = b.cx + b.w / 2, by1 = b.cy + b.h / 2;
    const ix = Math.max(0, Math.min(ax1, bx1) - Math.max(ax0, bx0));
    const iy = Math.max(0, Math.min(ay1, by1) - Math.max(ay0, by0));
    const inter = ix * iy;
    const union = a.w * a.h + b.w * b.h - inter;
    return union > 0 ? inter / union : 0;
  }

  function drawNms() {
    const confTh = Number(sConf.input.value);
    const iouTh = Number(sIouTh.input.value);
    const shift = Number(sShift.input.value);
    sConf.val.textContent = sConf.fmt(confTh);
    sIouTh.val.textContent = sIouTh.fmt(iouTh);
    sShift.val.textContent = sShift.fmt(shift);

    const { ctx: c, w, h } = prepCanvas2D(nmsCanvas, nmsWrap, 255);
    const viewW = Math.min(340, w * 0.48), viewH = 215;
    const vx = 18, vy = 20;

    // Left: Simulated 640x480 aerial camera frame
    c.fillStyle = '#ffffff'; c.strokeStyle = '#d2d6e0'; c.lineWidth = 1.2;
    roundRect(c, vx, vy, viewW, viewH, 12); c.fill(); c.stroke();

    const gt = { cx: vx + viewW * 0.48, cy: vy + viewH * 0.52, w: 92, h: 92 };
    // Draw pad target
    c.fillStyle = '#eff6ff'; c.fillRect(gt.cx - 46, gt.cy - 46, 92, 92);
    c.fillStyle = '#0071e3'; c.beginPath(); c.arc(gt.cx, gt.cy, 28, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#fff'; c.font = `700 11px ${SYS_FONT}`; c.fillText('PAD_0', gt.cx - 18, gt.cy + 4);

    // Ground-truth dashed green box
    c.strokeStyle = '#16a34a'; c.lineWidth = 1.6; c.setLineDash([5, 4]);
    c.strokeRect(gt.cx - gt.w / 2, gt.cy - gt.h / 2, gt.w, gt.h);
    c.setLineDash([]);

    // Candidate predictions before NMS
    const preds = [
      { id: 'P1(主框)', cx: gt.cx + shift, cy: gt.cy + shift * 0.35, w: 94, h: 90, conf: 0.88 },
      { id: 'P2(重叠框)', cx: gt.cx + shift + 14, cy: gt.cy - 10, w: 98, h: 94, conf: 0.74 },
      { id: 'P3(冗余框)', cx: gt.cx - 12, cy: gt.cy + 15, w: 88, h: 86, conf: 0.61 },
      { id: 'P4(背景误检)', cx: vx + viewW * 0.83, cy: vy + viewH * 0.28, w: 54, h: 52, conf: 0.32 },
    ];

    const passedConf = preds.filter((p) => p.conf >= confTh).sort((a, b) => b.conf - a.conf);
    const kept = [];
    for (const p of passedConf) {
      if (!kept.some((k) => boxIoU(k, p) > iouTh)) kept.push(p);
    }

    for (const p of preds) {
      const isKept = kept.includes(p);
      const lowConf = p.conf < confTh;
      if (lowConf) continue;
      c.strokeStyle = isKept ? '#0071e3' : 'rgba(217,119,6,0.55)';
      c.lineWidth = isKept ? 2.4 : 1.2;
      if (!isKept) c.setLineDash([3, 3]);
      c.strokeRect(p.cx - p.w / 2, p.cy - p.h / 2, p.w, p.h);
      c.setLineDash([]);
      c.fillStyle = isKept ? '#0071e3' : '#d97706';
      c.font = `600 10px ${MONO_FONT}`;
      const lbl = `${p.id} ${p.conf.toFixed(2)}${isKept ? '' : '(NMS)'}`;
      const ly = p.id.startsWith('P3') ? p.cy + p.h / 2 + 12 : p.id.startsWith('P2') ? p.cy - p.h / 2 - 14 : p.cy - p.h / 2 - 4;
      c.fillText(lbl, p.cx - p.w / 2, ly);
    }

    // Right info card: Normalized YOLO txt & metrics
    const rx = vx + viewW + 18, rw = w - rx - 18;
    c.fillStyle = '#ffffff'; c.strokeStyle = '#e2e5ec'; c.lineWidth = 1.2;
    roundRect(c, rx, vy, rw, viewH, 12); c.fill(); c.stroke();

    const normX = ((gt.cx - vx) / viewW).toFixed(4);
    const normY = ((gt.cy - vy) / viewH).toFixed(4);
    const normW = (gt.w / viewW).toFixed(4);
    const normH = (gt.h / viewH).toFixed(4);
    const mainIoU = boxIoU(gt, preds[0]);

    c.fillStyle = '#1d1d1f'; c.font = `600 12px ${SYS_FONT}`;
    c.fillText('labels/train/001.txt 归一化标注格式：', rx + 14, vy + 26);
    c.fillStyle = '#0071e3'; c.font = `11.5px ${MONO_FONT}`;
    c.fillText(`0 ${normX} ${normY} ${normW} ${normH}`, rx + 14, vy + 48);
    c.fillStyle = '#6e6e73'; c.font = `11px ${SYS_FONT}`;
    c.fillText('<class_id> <x_center> <y_center> <width> <height> ∈ [0,1]', rx + 14, vy + 68);

    c.fillStyle = '#1d1d1f'; c.font = `600 12px ${SYS_FONT}`;
    c.fillText(`主预测框与真值框 IoU = ${mainIoU.toFixed(3)}`, rx + 14, vy + 104);
    c.fillStyle = '#424245'; c.font = `11.5px ${SYS_FONT}`;
    c.fillText(`经过 conf≥${confTh.toFixed(2)} 过滤：剩余 ${passedConf.length} 个候选框`, rx + 14, vy + 130);
    c.fillText(`经过 NMS(iou≤${iouTh.toFixed(2)}) 去重：最终输出 ${kept.length} 个检测框`, rx + 14, vy + 152);

    const hasFalsePos = kept.some((k) => k.id.startsWith('P4'));
    const missedTarget = !kept.some((k) => k.id.startsWith('P1'));
    c.fillStyle = missedTarget || hasFalsePos ? '#dc2626' : '#16a34a';
    c.font = `600 11.5px ${SYS_FONT}`;
    c.fillText(
      missedTarget
        ? '⚠ conf 阈值过高导致目标漏检（Recall 归零）！'
        : hasFalsePos
          ? '⚠ conf 阈值过低放行了背景误检框 P4（Precision 下降）！'
          : kept.length > 1
            ? '⚠ NMS 阈值偏高，同一靶标输出了多个重叠框！'
            : '✓ 单目标唯一精准检出（TP=1, FP=0, FN=0）',
      rx + 14,
      vy + 186
    );

    capNms.textContent =
      '标注铁律：names 类别顺序必须与 .txt 首列 class_id 完全一致；使用 LabelImg 续标时务必在命令行传入上一次的 classes.txt，否则类别表会被清空重写！';
  }

  const CASES = [
    {
      id: 'good',
      label: '健康收敛 (增强充分 + best.pt)',
      note: '训练损失与验证损失同步平稳下降，mAP@50 稳定在 0.96；最后 10 轮 close_mosaic=10 让边界框回归更紧致。',
      fn: (u) => ({ tr: 1.4 * Math.exp(-3.6 * u) + 0.18, va: 1.5 * Math.exp(-3.3 * u) + 0.22, map: 0.96 * (1 - Math.exp(-4.2 * u)) }),
    },
    {
      id: 'overfit',
      label: '严重过拟合 (val/box_loss 反弹)',
      note: 'train/box_loss 持续逼近 0，但 120 轮后 val/box_loss 明显抬头反弹！此时切勿选用 last.pt，应取验证集峰值处的 best.pt 并补充背景多样性。',
      fn: (u) => ({ tr: 1.4 * Math.exp(-4.5 * u) + 0.08, va: 1.35 * Math.exp(-4.0 * u) + 0.24 + Math.max(0, u - 0.38) * 1.15, map: Math.min(0.88, 0.9 * (1 - Math.exp(-4.5 * u))) - Math.max(0, u - 0.42) * 0.28 }),
    },
    {
      id: 'no_aug',
      label: '单图未做透视/明暗增强 (实飞漏检)',
      note: '只拿正视原图复制训练：训练集极快收敛，但在无人机倾斜俯仰或阴影下验证 Recall 与 mAP@50 卡死在 0.45 左右！必须叠加透视、旋转、明暗与换背景增强。',
      fn: (u) => ({ tr: 1.2 * Math.exp(-5.0 * u) + 0.09, va: 1.25 * Math.exp(-1.2 * u) + 0.68, map: 0.46 * (1 - Math.exp(-2.8 * u)) }),
    },
    {
      id: 'bad_cls',
      label: 'classes.txt 错位 (cls_loss 高居不下)',
      note: '中途打标未加载旧 classes.txt 导致标签 ID 混乱：模型特征自相矛盾，损失长期高位震荡，mAP 接近 0！先检查标注框与 data.yaml 的 names 映射。',
      fn: (u) => ({ tr: 1.35 - 0.18 * u + 0.08 * Math.sin(u * 28), va: 1.48 - 0.1 * u + 0.1 * Math.cos(u * 24), map: 0.08 + 0.04 * Math.sin(u * 18) }),
    },
  ];
  let curCase = CASES[0];
  const caseBtns = CASES.map((cs, i) => {
    const b = el('button', i === 0 ? 'active' : '', cs.label);
    b.onclick = () => {
      curCase = cs;
      caseBtns.forEach((btn, j) => btn.classList.toggle('active', i === j));
      drawDiag();
    };
    diagRow.append(b);
    return b;
  });

  function drawDiag() {
    const { ctx: c, w, h } = prepCanvas2D(diagCanvas, diagWrap, 235);
    const padT = 30, padB = 30, gap = 36;
    const pw = (w - 44 - gap) / 2, ph = h - padT - padB;
    const lx = 24, rx = lx + pw + gap;

    const drawAxes = (x0, title, legA, colA, legB, colB) => {
      c.fillStyle = '#fff'; c.strokeStyle = '#e2e5ec'; c.lineWidth = 1;
      roundRect(c, x0, padT, pw, ph, 10); c.fill(); c.stroke();
      c.fillStyle = '#1d1d1f'; c.font = `600 11.5px ${SYS_FONT}`;
      c.fillText(title, x0 + 8, padT - 9);
      c.fillStyle = colA; c.fillText(`● ${legA}`, x0 + pw - 165, padT - 9);
      if (legB) { c.fillStyle = colB; c.fillText(`● ${legB}`, x0 + pw - 82, padT - 9); }
      c.fillStyle = '#86868b'; c.font = `10.5px ${SYS_FONT}`;
      c.fillText('0', x0 + 4, padT + ph + 16);
      c.fillText('300 epochs', x0 + pw - 62, padT + ph + 16);
    };

    drawAxes(lx, '回归损失曲线 (Loss)', 'train/box', '#0071e3', 'val/box', '#ef4444');
    drawAxes(rx, '验证集精度 (mAP@50)', 'mAP@50', '#16a34a', '', '');

    const N = 90;
    // Plot train & val loss
    for (const [key, col] of [['tr', '#0071e3'], ['va', '#ef4444']]) {
      c.strokeStyle = col; c.lineWidth = 2.2; c.beginPath();
      for (let i = 0; i <= N; i++) {
        const u = i / N;
        const val = curCase.fn(u)[key];
        const x = lx + 10 + u * (pw - 20);
        const y = padT + ph - 10 - (Math.min(1.75, val) / 1.8) * (ph - 20);
        i ? c.lineTo(x, y) : c.moveTo(x, y);
      }
      c.stroke();
    }

    // Plot mAP@50
    c.strokeStyle = '#16a34a'; c.lineWidth = 2.4; c.beginPath();
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const val = Math.max(0, Math.min(1, curCase.fn(u).map));
      const x = rx + 10 + u * (pw - 20);
      const y = padT + ph - 10 - val * (ph - 20);
      i ? c.lineTo(x, y) : c.moveTo(x, y);
    }
    c.stroke();

    capDiag.textContent = curCase.note;
  }

  for (const s of [sConf, sIouTh, sShift]) s.input.oninput = drawNms;
  tabNms.onclick = () => {
    tabNms.classList.add('active'); tabDiag.classList.remove('active');
    panelNms.hidden = false; panelDiag.hidden = true;
    drawNms();
  };
  tabDiag.onclick = () => {
    tabDiag.classList.add('active'); tabNms.classList.remove('active');
    panelDiag.hidden = false; panelNms.hidden = true;
    drawDiag();
  };

  const ro = new ResizeObserver(() => {
    if (!panelNms.hidden) drawNms();
    else drawDiag();
  });
  ro.observe(wrap);
  drawNms();

  return () => ro.disconnect();
}
