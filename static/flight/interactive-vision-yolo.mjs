/**
 * Chapters 5–6 Vivid Vision & Deep Learning Visualizers:
 * 1. mountCameraMatrixServo ('airhust-camera-matrix-servo'):
 *    - Tab 1: Animated 3D RGB Axis Triad morphing (Hw -> Hb -> Hc -> Image Plane) + 3-disc "Same-Shadow Illusion" when Zc is erased + live pinhole viewfinder
 *    - Tab 2: Real procedural CanvasTexture targets on 3D floor + glowing camera light-cone + live BGR glare washout vs HSV mask inset
 * 2. mountYoloLab ('airhust-yolo-lab'):
 *    - Tab 1: Aerial perspective trapezoid warp + 8x8 YOLO feature-grid confidence heatmap + NMS box suppression
 *    - Tab 2: results.csv 4-scenario curve diagnostics
 */
import * as THREE from '../three.module.min.js';
import { buildQuadrotor } from './quadrotor-model.mjs';
import { el, makeSlider, roundRect, prepCanvas2D, createMiniStudio, startLoop, SYS_FONT, MONO_FONT } from './interactive-studio.mjs';

function makeTriad(len = 0.55) {
  const g = new THREE.Group();
  g.add(new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(), len, 0xef4444, 0.14, 0.07)); // X forward/North (Red)
  g.add(new THREE.ArrowHelper(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(), len, 0x16a34a, 0.14, 0.07)); // Y left/West in FLU (Green)
  g.add(new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(), len, 0x0071e3, 0.14, 0.07)); // Z up (Blue)
  return g;
}

/* ============================================================================
 * 1. Chapter 5 — 3D Axis Morphing Camera Chain + Textured Floor Visual Servo
 * ============================================================================ */
export function mountCameraMatrixServo(host) {
  const wrap = el('div', 'ib-card');
  const tabs = el('div', 'ib-header-tabs');
  const tabMat = el('button', 'active', '针孔相机坐标轴“附体翻转”动画与同影幻象');
  const tabServo = el('button', '', '下视相机五类地面真靶标光锥识别与死区降落');
  tabs.append(tabMat, tabServo);
  wrap.append(tabs);

  // ---- Panel A: Axis Morphing + Pinhole Projection ----
  const panelMat = el('div', 'ib-panel');
  const splitMat = el('div', 'ib-split');
  const leftMatPane = el('div', 'ib-split-pane');
  const matCanvas = document.createElement('canvas');
  matCanvas.className = 'ib-bus-canvas';
  leftMatPane.append(matCanvas);

  const rightMatStage = el('div', 'ib-split-pane ib-stage ib-stage-compact');
  const legMat = el('div', 'ib-legend');
  legMat.innerHTML =
    '<span><i style="background:#ef4444"></i>运动坐标架 (红X 绿Y 蓝Z)</span>' +
    '<span><i style="background:#0071e3"></i>虚拟成像像素屏</span>' +
    '<span><i style="background:#d97706"></i>同影幻象三标靶</span>';
  rightMatStage.append(legMat);
  splitMat.append(leftMatPane, rightMatStage);

  const matChips = el('div', 'ib-chip-row');
  matChips.style.padding = '12px 18px 0';
  const btnAutoMorph = el('button', 'active', '★ 播放坐标轴“地面→机身→入镜”穿梭动画');
  const btnCamMount = el('button', '', '切换镜头：下视 USB CAM');
  const btnUnknownZ = el('button', '', '思考题：擦除深度 Zc（看大小三靶拍出同一个影！）');
  matChips.append(btnAutoMorph, btnCamMount, btnUnknownZ);

  const matSliders = el('div', 'ib-sliders');
  const sAlt = makeSlider('飞机高度 Zw', 1.0, 2.4, 0.1, 1.6, (v) => `${Number(v).toFixed(1)} m`);
  const sYaw = makeSlider('机头旋转角 θ', -55, 55, 5, 20, (v) => `${v}°`);
  const sFx = makeSlider('镜头焦距 fx=fy', 260, 520, 20, 380, (v) => `${v} pix`);
  const sTx = makeSlider('地面红靶偏移 Xw', -0.5, 0.7, 0.1, 0.3, (v) => `${Number(v).toFixed(1)} m`);
  matSliders.append(sAlt.row, sYaw.row, sFx.row, sTx.row);
  const capMat = el('p', 'ib-caption');
  panelMat.append(splitMat, matChips, matSliders, capMat);

  // ---- Panel B: 5-Target Textured Ground Visual Servo ----
  const panelServo = el('div', 'ib-panel');
  panelServo.hidden = true;
  const targetRow = el('div', 'ib-chip-row');
  targetRow.style.padding = '12px 18px 8px';

  const splitServo = el('div', 'ib-split');
  const servoStageBox = el('div', 'ib-split-pane ib-stage ib-stage-compact');
  const legServo = el('div', 'ib-legend');
  legServo.innerHTML = '<span><i style="background:#16a34a"></i>机腹相机感光视锥</span><span><i style="background:#0071e3"></i>地面实景贴图靶标</span>';
  servoStageBox.append(legServo);

  const hudPane = el('div', 'ib-split-pane');
  const hudCanvas = document.createElement('canvas');
  hudCanvas.className = 'ib-bus-canvas';
  hudPane.append(hudCanvas);
  splitServo.append(servoStageBox, hudPane);

  const servoSliders = el('div', 'ib-sliders');
  const sLight = makeSlider('打强光过曝测试 (对比 BGR vs HSV)', 0, 90, 10, 0, (v) => `+${v} 强光`);
  const sServoKp = makeSlider('视觉对准比例增益 Kp', 0.5, 3.4, 0.2, 1.2, (v) => Number(v).toFixed(1));
  const btnColorMode = el('button', 'ib-reset-btn active', '分割空间：HSV 抗光掩膜');
  const btnTagDict = el('button', 'ib-reset-btn active', '字典：36h11 (匹配)');
  servoSliders.append(sLight.row, sServoKp.row, btnColorMode, btnTagDict);
  const capServo = el('p', 'ib-caption');
  panelServo.append(targetRow, splitServo, servoSliders, capServo);

  wrap.append(panelMat, panelServo);
  host.append(wrap);

  // Build Panel A 3D Studio
  const studioA = createMiniStudio(rightMatStage, { yaw: -0.76, pitch: 0.44, distance: 4.7, tx: 0.0, ty: 0.1, tz: 0.82 });
  const gridA = new THREE.GridHelper(6, 6, 0xcbd2dc, 0xe4e8ef);
  gridA.rotation.x = Math.PI / 2;
  studioA.scene.add(gridA);
  const quadA = buildQuadrotor({ scale: 0.72 });
  studioA.scene.add(quadA.root);

  // Faint reference axes at ground origin + bold animated morphing triad!
  const ghostWorldAxes = new THREE.AxesHelper(0.45);
  const morphTriad = makeTriad(0.56);
  studioA.scene.add(ghostWorldAxes, morphTriad);

  // Gridded Virtual Image Plane + 4 Frustum Corner Rays!
  const imgPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(0.68, 0.51, 6, 4),
    new THREE.MeshBasicMaterial({ color: 0x0071e3, side: THREE.DoubleSide, transparent: true, opacity: 0.18 })
  );
  const imgGridWire = new THREE.LineSegments(
    new THREE.WireframeGeometry(new THREE.PlaneGeometry(0.68, 0.51, 4, 3)),
    new THREE.LineBasicMaterial({ color: 0x0071e3, transparent: true, opacity: 0.45 })
  );
  imgPlane.add(imgGridWire);

  const frustumA = new THREE.LineSegments(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0.42 })
  );
  const groundDisc = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.14, 0.02, 24),
    new THREE.MeshBasicMaterial({ color: 0xef4444 })
  );
  groundDisc.rotation.x = Math.PI / 2;
  const pixelDot = new THREE.Mesh(new THREE.SphereGeometry(0.042, 14, 12), new THREE.MeshBasicMaterial({ color: 0xef4444 }));
  const projRay = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
    new THREE.LineBasicMaterial({ color: 0xef4444 })
  );
  const ambigGroup = new THREE.Group();
  studioA.scene.add(imgPlane, frustumA, groundDisc, pixelDot, projRay, ambigGroup);

  let autoMorph = true;
  let morphPhase = 0; // 0..3 continuous cycle
  let unknownZ = false;
  let forwardT265 = false;

  btnAutoMorph.onclick = () => {
    autoMorph = !autoMorph;
    btnAutoMorph.classList.toggle('active', autoMorph);
    btnAutoMorph.textContent = autoMorph ? '★ 播放坐标轴“地面→机身→入镜”穿梭动画' : '已暂停坐标轴在镜头处 (点击继续穿梭)';
    if (!autoMorph) morphPhase = 2.0;
  };
  btnCamMount.onclick = () => {
    forwardT265 = !forwardT265;
    btnCamMount.textContent = forwardT265 ? '切换镜头：前视双目 T265' : '切换镜头：下视 USB CAM';
  };
  btnUnknownZ.onclick = () => {
    unknownZ = !unknownZ;
    btnUnknownZ.classList.toggle('active', unknownZ);
  };
  for (const s of [sAlt, sYaw, sFx, sTx]) {
    s.input.oninput = () => { s.val.textContent = s.fmt(s.input.value); };
  }

  // ---- Panel B 3D Studio + Procedural Ground Target Texture ----
  const studioB = createMiniStudio(servoStageBox, { yaw: -0.92, pitch: 0.58, distance: 4.5, tx: 0.2, ty: 0.95, tz: 0.6 });
  const gridB = new THREE.GridHelper(6, 6, 0xcbd2dc, 0xe4e8ef);
  gridB.rotation.x = Math.PI / 2;
  studioB.scene.add(gridB);
  const quadB = buildQuadrotor({ scale: 0.68 });
  studioB.scene.add(quadB.root);

  const texCanvas = document.createElement('canvas');
  texCanvas.width = 256; texCanvas.height = 256;
  const padTex = new THREE.CanvasTexture(texCanvas);
  padTex.colorSpace = THREE.SRGBColorSpace;

  const padMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.84, 0.84),
    new THREE.MeshBasicMaterial({ map: padTex, side: THREE.DoubleSide })
  );
  padMesh.position.set(0.25, 1.0, 0.015);
  const padEdge = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.PlaneGeometry(0.84, 0.84)),
    new THREE.LineBasicMaterial({ color: 0x0071e3 })
  );
  padEdge.position.copy(padMesh.position);

  // Translucent green camera light-cone shining onto the textured pad!
  const servoCone = new THREE.Mesh(
    new THREE.ConeGeometry(1.0, 1.0, 4, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x16a34a, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false })
  );
  const frustumLines = new THREE.LineSegments(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ color: 0x16a34a, transparent: true, opacity: 0.62 })
  );
  studioB.scene.add(padMesh, padEdge, servoCone, frustumLines);

  const TARGETS = [
    { id: 'color', label: '任务1：红绿蓝色块 + 噪点' },
    { id: 'qr', label: '任务2：二维码 (带白边)' },
    { id: 'tag', label: '任务3：AprilTag 36h11' },
    { id: 'ocr', label: '任务4：AIRHUST 字符垫' },
    { id: 'yolo', label: '任务5：队徽图案垫' },
  ];
  const sv = { task: 'color', useHsv: true, rightDict: true, dx: 0.76, dy: 0.08, dz: 1.45, vx: 0, vy: 0 };

  function paintPadTexture() {
    const tc = texCanvas.getContext('2d');
    const glare = Number(sLight.input.value);
    const base = Math.min(255, 244 + Math.round(glare * 0.12));
    tc.fillStyle = `rgb(${base},${base},${base})`;
    tc.fillRect(0, 0, 256, 256);

    if (sv.task === 'color') {
      tc.fillStyle = '#ef4444'; tc.beginPath(); tc.arc(72, 134, 34, 0, Math.PI * 2); tc.fill();
      tc.fillStyle = '#22c55e'; tc.beginPath(); tc.arc(136, 76, 34, 0, Math.PI * 2); tc.fill();
      tc.fillStyle = '#2563eb'; tc.beginPath(); tc.arc(136, 144, 38, 0, Math.PI * 2); tc.fill();
      tc.fillStyle = '#ef4444'; tc.beginPath(); tc.arc(204, 196, 6, 0, Math.PI * 2); tc.fill();
    } else if (sv.task === 'qr') {
      tc.fillStyle = '#ffffff'; tc.fillRect(28, 28, 200, 200); // Quiet Zone!
      tc.fillStyle = '#0f172a';
      const finder = (fx, fy) => {
        tc.fillStyle = '#0f172a'; tc.fillRect(fx, fy, 52, 52);
        tc.fillStyle = '#ffffff'; tc.fillRect(fx + 8, fy + 8, 36, 36);
        tc.fillStyle = '#0f172a'; tc.fillRect(fx + 16, fy + 16, 20, 20);
      };
      finder(48, 48); finder(156, 48); finder(48, 156);
      for (let gx = 112; gx < 196; gx += 16) {
        for (let gy = 112; gy < 196; gy += 16) {
          if ((gx + gy) % 32 === 0) { tc.fillStyle = '#0f172a'; tc.fillRect(gx, gy, 12, 12); }
        }
      }
    } else if (sv.task === 'tag') {
      tc.fillStyle = '#ffffff'; tc.fillRect(24, 24, 208, 208);
      tc.fillStyle = '#0f172a'; tc.fillRect(44, 44, 168, 168);
      tc.fillStyle = '#ffffff';
      for (const [bx, by] of [[68, 68], [128, 68], [98, 98], [158, 128], [68, 158], [128, 158]]) {
        tc.fillRect(bx, by, 28, 28);
      }
    } else if (sv.task === 'ocr') {
      tc.fillStyle = '#ffffff'; tc.fillRect(20, 64, 216, 128);
      tc.strokeStyle = '#0f172a'; tc.lineWidth = 6; tc.strokeRect(20, 64, 216, 128);
      tc.fillStyle = '#0f172a'; tc.font = '800 38px sans-serif';
      tc.fillText('AIRHUST', 40, 142);
    } else {
      tc.fillStyle = '#eff6ff'; tc.fillRect(24, 24, 208, 208);
      tc.fillStyle = '#0071e3'; tc.beginPath(); tc.arc(128, 128, 72, 0, Math.PI * 2); tc.fill();
      tc.fillStyle = '#ffffff'; tc.font = '800 34px sans-serif'; tc.fillText('HUST', 80, 140);
    }

    // Washout glare overlay if strong light > 0!
    if (glare > 0) {
      const grad = tc.createRadialGradient(110, 100, 10, 128, 128, 160);
      grad.addColorStop(0, `rgba(255,255,255,${(glare / 105).toFixed(2)})`);
      grad.addColorStop(1, `rgba(255,255,255,${(glare / 240).toFixed(2)})`);
      tc.fillStyle = grad;
      tc.fillRect(0, 0, 256, 256);
    }
    padTex.needsUpdate = true;
  }

  const resetServo = (tid) => {
    sv.task = tid;
    sv.dx = 0.76; sv.dy = 0.08; sv.dz = 1.45; sv.vx = 0; sv.vy = 0;
    paintPadTexture();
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
    btnColorMode.textContent = sv.useHsv ? '分割空间：HSV 抗光掩膜' : '分割空间：BGR 固定阈值 (遇强光雪花崩溃!)';
  };
  btnTagDict.onclick = () => {
    sv.rightDict = !sv.rightDict;
    btnTagDict.classList.toggle('active', sv.rightDict);
    btnTagDict.textContent = sv.rightDict ? '字典：36h11 (匹配)' : '字典：误选 25h9 (零报错零检出!)';
  };
  sLight.input.oninput = () => {
    sLight.val.textContent = sLight.fmt(sLight.input.value);
    paintPadTexture();
  };
  sServoKp.input.oninput = () => { sServoKp.val.textContent = sServoKp.fmt(sServoKp.input.value); };
  paintPadTexture();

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
        if (autoMorph) morphPhase = (morphPhase + dt * 0.52) % 3.0;
        const Zw = Number(sAlt.input.value);
        const thDeg = Number(sYaw.input.value);
        const th = (thDeg * Math.PI) / 180;
        const fx = Number(sFx.input.value);
        const pxW = Number(sTx.input.value);
        const pyW = 0.22;

        quadA.root.position.set(0, 0, Zw);
        quadA.root.rotation.set(0, 0, th);
        quadA.setRotorSpeeds([0.85, 0.85, 0.85, 0.85], dt, false);

        // Animate morphTriad smoothly: 0..1 (World -> Body), 1..2 (Body -> Camera), 2..3 (Hold in Camera)
        const qWorld = new THREE.Quaternion();
        const qBody = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, th));
        const qCam = new THREE.Quaternion().setFromEuler(
          forwardT265 ? new THREE.Euler(-Math.PI / 2, 0, th) : new THREE.Euler(Math.PI, 0, th - Math.PI / 2)
        );
        if (morphPhase < 1.0) {
          const u = morphPhase * morphPhase * (3 - 2 * morphPhase);
          morphTriad.position.set(0, 0, Zw * u);
          morphTriad.quaternion.slerpQuaternions(qWorld, qBody, u);
        } else if (morphPhase < 2.0) {
          const u = (morphPhase - 1) * (morphPhase - 1) * (3 - 2 * (morphPhase - 1));
          morphTriad.position.set(0, 0, Zw - 0.06 * u);
          morphTriad.quaternion.slerpQuaternions(qBody, qCam, u);
        } else {
          morphTriad.position.set(0, 0, Zw - 0.06);
          morphTriad.quaternion.copy(qCam);
        }

        // Exact math
        const dxW = pxW, dyW = pyW, dzW = (forwardT265 ? Zw - 0.15 : 0) - Zw;
        const Xb = Math.cos(th) * dxW + Math.sin(th) * dyW;
        const Yb = -Math.sin(th) * dxW + Math.cos(th) * dyW;
        const Zb = dzW;
        let Xc, Yc, Zc;
        if (!forwardT265) {
          Xc = -Yb; Yc = -Xb; Zc = Math.max(0.2, -Zb);
        } else {
          Xc = -Yb; Yc = -Zb; Zc = Math.max(0.2, Xb + 1.2);
        }
        const uPix = 320 + (Xc / Zc) * fx;
        const vPix = 240 + (Yc / Zc) * fx;
        const inFov = uPix >= 0 && uPix <= 640 && vPix >= 0 && vPix <= 480;

        const target3 = new THREE.Vector3(-pyW, forwardT265 ? pxW + 1.2 : pxW, forwardT265 ? Zw - 0.15 : 0.015);
        groundDisc.position.copy(target3);
        const camOrigin3 = new THREE.Vector3(0, 0, Zw - 0.06);
        const planeDist = 0.44 * (fx / 380);
        if (!forwardT265) {
          imgPlane.position.set(0, 0, Zw - 0.06 - planeDist);
          imgPlane.rotation.set(0, 0, th);
        } else {
          imgPlane.position.set(-Math.sin(th) * planeDist, Math.cos(th) * planeDist, Zw - 0.06);
          imgPlane.rotation.set(Math.PI / 2, 0, th);
        }

        // 4 frustum rays through virtual image plane corners
        const corners = [[-0.34, -0.255], [0.34, -0.255], [0.34, 0.255], [-0.34, 0.255]].map(([cx, cy]) =>
          new THREE.Vector3(cx, cy, 0).applyMatrix4(imgPlane.matrixWorld)
        );
        frustumA.geometry.setFromPoints([
          camOrigin3, corners[0], camOrigin3, corners[1], camOrigin3, corners[2], camOrigin3, corners[3],
        ]);

        const rayDir = target3.clone().sub(camOrigin3).normalize();
        const rayDist = camOrigin3.distanceTo(target3);
        pixelDot.position.copy(camOrigin3).addScaledVector(rayDir, planeDist);
        projRay.geometry.setFromPoints([camOrigin3, target3]);

        // Same-Shadow Illusion: 3 differently-sized 3D targets along the exact same ray!
        ambigGroup.clear();
        if (unknownZ) {
          for (const [scale, hex] of [[0.45, 0xf59e0b], [0.72, 0x10b981]]) {
            const pA = camOrigin3.clone().addScaledVector(rayDir, rayDist * scale);
            const ring = new THREE.Mesh(
              new THREE.RingGeometry(0.11 * scale, 0.15 * scale, 24),
              new THREE.MeshBasicMaterial({ color: hex, side: THREE.DoubleSide })
            );
            ring.position.copy(pA);
            ambigGroup.add(ring);
          }
        }
        studioA.renderer.render(studioA.scene, studioA.camera);

        // Left Pane: Highlighted Active Transform Stage + Live Pinhole Viewfinder!
        const { ctx: c, w, h } = prepCanvas2D(matCanvas, leftMatPane, leftMatPane.clientHeight || 380);
        const curStage = morphPhase < 1.0 ? 0 : morphPhase < 2.0 ? 1 : 2;

        const stepCard = (y, ch, active, title, line1, line2) => {
          c.fillStyle = active ? '#eff6ff' : '#ffffff';
          c.strokeStyle = active ? '#0071e3' : '#e2e5ec';
          c.lineWidth = active ? 2.0 : 1.1;
          roundRect(c, 14, y, w - 28, ch, 10); c.fill(); c.stroke();
          c.fillStyle = active ? '#0071e3' : '#1d1d1f';
          c.font = `600 11.5px ${SYS_FONT}`;
          c.fillText(`${active ? '▶ ' : ''}${title}`, 24, y + 20);
          c.fillStyle = '#475569'; c.font = `10.5px ${MONO_FONT}`;
          c.fillText(line1, 24, y + 38);
          c.fillStyle = '#0071e3'; c.font = `10.5px ${SYS_FONT}`;
          c.fillText(line2, 24, y + 55);
        };

        stepCard(
          10, 66, curStage === 0,
          '第1步 Tw→b：世界坐标架飞上机身（叠加平移+偏航）',
          `Pw=[${pxW.toFixed(2)}, ${pyW.toFixed(2)}, 0, 1]ᵀ  →  Pb=[${Xb.toFixed(2)}, ${Yb.toFixed(2)}, ${Zb.toFixed(2)}, 1]ᵀ`,
          '看右窗红绿蓝坐标轴从地面升至机身中心并旋转 θ 角'
        );
        stepCard(
          84, 66, curStage === 1,
          `第2步 Tb→c：机身坐标架翻转入镜（${forwardT265 ? '前视 T265' : '下视镜头翻转 180°'}）`,
          `相机系 Pc=[${Xc.toFixed(2)}, ${Yc.toFixed(2)}, Zc=${Zc.toFixed(2)}m]  →  除以 Zc 得归一化平面`,
          '蓝轴 Zc 指向镜头正前方，近大远小全由“除以 Zc”产生！'
        );
        stepCard(
          158, 66, curStage === 2,
          '第3步 内参 K：毫米光斑缩放成 640×480 像素格子',
          `u = ${fx}·(${(Xc / Zc).toFixed(2)}) + 320 = ${uPix.toFixed(1)} ,  v = ${vPix.toFixed(1)}`,
          inFov ? '✓ 红靶光线穿过小孔落在蓝色像素屏内' : '⚠ 红靶偏出镜头视野边界之外！'
        );

        // Bottom: Live Pinhole Camera Viewfinder + Same-Shadow Illusion Proof!
        const vy = 234, vh = h - vy - 10;
        c.fillStyle = '#ffffff'; c.strokeStyle = unknownZ ? '#f59e0b' : '#cbd5e1'; c.lineWidth = 1.4;
        roundRect(c, 14, vy, w - 28, vh, 11); c.fill(); c.stroke();

        // Mini 640x480 sensor screen on the left of bottom card
        const sx = 24, sy = vy + 12, sw = 108, sh = vh - 24;
        c.fillStyle = '#0f172a'; roundRect(c, sx, sy, sw, sh, 8); c.fill();
        c.strokeStyle = '#334155'; c.lineWidth = 1;
        c.beginPath(); c.moveTo(sx + sw / 2, sy); c.lineTo(sx + sw / 2, sy + sh); c.moveTo(sx, sy + sh / 2); c.lineTo(sx + sw, sy + sh / 2); c.stroke();

        if (inFov) {
          const dotX = sx + (uPix / 640) * sw;
          const dotY = sy + (vPix / 480) * sh;
          c.fillStyle = '#ef4444';
          c.beginPath(); c.arc(dotX, dotY, 9, 0, Math.PI * 2); c.fill();
          if (unknownZ) {
            // Concentric yellow & green rings landing on the EXACT SAME pixel circle!
            c.strokeStyle = '#10b981'; c.lineWidth = 2.2;
            c.beginPath(); c.arc(dotX, dotY, 9, 0, Math.PI * 2); c.stroke();
            c.strokeStyle = '#f59e0b'; c.lineWidth = 1.4; c.setLineDash([3, 2]);
            c.beginPath(); c.arc(dotX, dotY, 9, 0, Math.PI * 2); c.stroke();
            c.setLineDash([]);
          }
        }

        const tx = sx + sw + 14;
        c.fillStyle = unknownZ ? '#b45309' : '#1d1d1f';
        c.font = `600 11.5px ${SYS_FONT}`;
        c.fillText(unknownZ ? '👁️ 同影幻象：3 个靶子拍出同一个圆！' : '📷 镜头实拍底片 (640×480)', tx, vy + 28);
        c.fillStyle = '#475569'; c.font = `10.5px ${SYS_FONT}`;
        if (unknownZ) {
          c.fillText('右窗射线上摆了近小黄环、中绿环、远大红盘，', tx, vy + 50);
          c.fillText('在左侧底片上 100% 重合！若无高度计或 PnP', tx, vy + 68);
          c.fillStyle = '#dc2626';
          c.fillText('提供 Zc，单张照片无法唯一确定地面 3D 点！', tx, vy + 86);
        } else {
          c.fillText(`当前像素坐标: (${uPix.toFixed(0)}, ${vPix.toFixed(0)})`, tx, vy + 50);
          c.fillText(`结合定高雷达 Zc=${Zc.toFixed(2)}m 即可逆推`, tx, vy + 68);
          c.fillStyle = '#16a34a';
          c.fillText(`唯一还原地面真实位置 (${pxW.toFixed(2)}, ${pyW.toFixed(2)}) m ✓`, tx, vy + 86);
        }

        capMat.textContent =
          '观察右窗红绿蓝立体坐标架的穿梭动画，再点“思考题：擦除深度 Zc”亲眼见证近处小靶与远处大靶在相机里完全重合的“同影幻象”！';
      } else {
        // Panel B: Textured Floor Visual Servo
        const tx = 1.0, ty = 0.25;
        const lightShift = Number(sLight.input.value);
        const kp = Number(sServoKp.input.value);

        const bgrBroken = sv.task === 'color' && !sv.useHsv && lightShift >= 40;
        const tagBroken = sv.task === 'tag' && !sv.rightDict;
        const detected = !bgrBroken && !tagBroken;

        if (detected) {
          const ex = tx - sv.dx, ey = ty - sv.dy;
          const deadband = kp <= 2.0 ? 0.035 : 0.0;
          const dvx = Math.abs(ex) < deadband ? 0 : kp * ex;
          const dvy = Math.abs(ey) < deadband ? 0 : kp * ey;
          const damping = kp > 2.2 ? 1.3 : 4.2;
          sv.vx += (dvx - sv.vx) * Math.min(1, dt * damping);
          sv.vy += (dvy - sv.vy) * Math.min(1, dt * damping);
          sv.dx += sv.vx * dt;
          sv.dy += sv.vy * dt;
          if (Math.hypot(ex, ey) < 0.06 && kp <= 2.2) {
            sv.dz = Math.max(0.12, sv.dz - dt * 0.55);
          }
        }

        quadB.root.position.set(sv.dy, sv.dx, sv.dz);
        quadB.setRotorSpeeds(sv.dz > 0.14 ? [0.9, 0.9, 0.9, 0.9] : [0, 0, 0, 0], dt, false);
        const halfFov = Math.max(0.1, sv.dz * 0.46);
        const c3 = new THREE.Vector3(sv.dy, sv.dx, sv.dz - 0.04);

        servoCone.position.set(sv.dy, sv.dx, (sv.dz - 0.04) / 2);
        servoCone.scale.set(halfFov * 1.42, sv.dz - 0.04, halfFov * 1.42);
        servoCone.rotation.set(Math.PI / 2, Math.PI / 4, 0);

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

        // Right simulated /usb_cam/image_raw HUD + Binary Mask Inset!
        const { ctx: c, w, h } = prepCanvas2D(hudCanvas, hudPane, hudPane.clientHeight || 380);
        const imgX = 18, imgY = 36, imgW = w - 36, imgH = h - 78;
        c.fillStyle = '#e2e8f0'; c.strokeStyle = '#cbd5e1';
        roundRect(c, imgX, imgY, imgW, imgH, 12); c.fill(); c.stroke();

        c.fillStyle = '#1d1d1f'; c.font = `600 12px ${MONO_FONT}`;
        c.fillText('/usb_cam/image_raw (实时下视画面 + 二值掩膜)', 20, 24);

        const cx = imgX + imgW / 2, cy = imgY + imgH / 2;
        const scalePx = (imgW * 0.5) / Math.max(0.25, halfFov);
        const px = cx + (ty - sv.dy) * scalePx;
        const py = cy - (tx - sv.dx) * scalePx;
        const padDrawSize = 0.84 * scalePx;

        c.save();
        c.beginPath(); roundRect(c, imgX, imgY, imgW, imgH, 12); c.clip();
        // Draw the exact same procedural pad texture inside camera view!
        c.drawImage(texCanvas, px - padDrawSize / 2, py - padDrawSize / 2, padDrawSize, padDrawSize);

        // Crosshair + green deadband box
        c.strokeStyle = '#64748b'; c.setLineDash([4, 4]);
        c.beginPath(); c.moveTo(cx, imgY); c.lineTo(cx, imgY + imgH); c.moveTo(imgX, cy); c.lineTo(imgX + imgW, cy); c.stroke();
        c.setLineDash([]);
        c.strokeStyle = 'rgba(22,163,74,0.45)'; c.strokeRect(cx - 18, cy - 18, 36, 36);

        if (detected) {
          c.strokeStyle = '#16a34a'; c.lineWidth = 2.4;
          c.strokeRect(px - 32, py - 32, 64, 64);
          c.strokeStyle = '#0071e3'; c.lineWidth = 2.2;
          c.beginPath(); c.moveTo(cx, cy); c.lineTo(px, py); c.stroke();
        }

        // Top-Right Binary Mask PIP Inset (for color task BGR vs HSV glare comparison!)
        const mw = 96, mh = 72, mx = imgX + imgW - mw - 10, my = imgY + 10;
        c.fillStyle = '#0f172a'; c.strokeStyle = bgrBroken ? '#ef4444' : '#38bdf8'; c.lineWidth = 1.5;
        roundRect(c, mx, my, mw, mh, 7); c.fill(); c.stroke();
        c.fillStyle = '#fff'; c.font = `600 9.5px ${SYS_FONT}`;
        c.fillText(sv.useHsv ? 'HSV 二值掩膜' : 'BGR 阈值掩膜', mx + 8, my + 14);
        if (bgrBroken) {
          // Glare snow floods the mask!
          c.fillStyle = '#ffffff';
          for (let s = 0; s < 38; s++) {
            c.fillRect(mx + 8 + ((s * 23) % (mw - 18)), my + 20 + ((s * 17) % (mh - 28)), 9, 6);
          }
        } else if (detected) {
          c.fillStyle = '#ffffff';
          c.beginPath(); c.arc(mx + mw / 2, my + mh * 0.58, 15, 0, Math.PI * 2); c.fill();
        }
        c.restore();

        c.fillStyle = detected ? '#16a34a' : '#dc2626';
        c.font = `600 11.5px ${SYS_FONT}`;
        c.fillText(
          bgrBroken
            ? '✕ 看右上角掩膜：强光泛白让 BGR 阈值炸成满屏雪花！切回 HSV 立即恢复'
            : tagBroken
              ? '✕ 字典误设为 25h9：明明拍到了黑白码，但解码器沉默返回 0 个结果！'
              : `✓ 已锁定靶心偏差 Δu=${Math.round(px - cx)}px, Δv=${Math.round(py - cy)}px · 高度 ${sv.dz.toFixed(2)}m`,
          20,
          h - 16
        );

        capServo.textContent =
          '试试在“任务1”下先把分割切到 BGR，再把“打强光过曝测试”拉到 +60，亲眼看到右上角二值掩膜被强光冲毁、切回 HSV 瞬间锁稳圆心！';
      }
    },
    () => {
      padTex.dispose();
      studioA.dispose();
      studioB.dispose();
    }
  );
}

/* ============================================================================
 * 2. Chapter 6 — YOLO Oblique Perspective Warp, 8x8 Heatmap & Training Curves
 * ============================================================================ */
export function mountYoloLab(host) {
  const wrap = el('div', 'ib-card');
  const tabs = el('div', 'ib-header-tabs');
  const tabNms = el('button', 'active', 'YOLO 8×8 网格热力图、斜视透视畸变与 NMS 消融台');
  const tabDiag = el('button', '', 'results.csv 训练曲线与四类典型缺陷诊断');
  tabs.append(tabNms, tabDiag);
  wrap.append(tabs);

  // ---- Panel A: Perspective Warp + 8x8 Grid Heatmap + NMS ----
  const panelNms = el('div', 'ib-panel');
  const nmsChips = el('div', 'ib-chip-row');
  nmsChips.style.padding = '12px 18px 0';
  const btnAugModel = el('button', 'active', '当前模型：已做透视/明暗合成增强 (鲁棒!)');
  const btnShowGrid = el('button', 'active', '显示 YOLO 8×8 网格置信度热力图');
  nmsChips.append(btnAugModel, btnShowGrid);

  const nmsWrap = el('div', 'ib-canvas-wrap');
  nmsWrap.style.paddingTop = '10px';
  const nmsCanvas = document.createElement('canvas');
  nmsCanvas.className = 'ib-plot-canvas';
  nmsWrap.append(nmsCanvas);

  const nmsSliders = el('div', 'ib-sliders');
  const sTilt = makeSlider('无人机俯冲斜视角 (透视梯形畸变)', 0, 38, 2, 16, (v) => `${v}° 斜视`);
  const sConf = makeSlider('置信度门槛 conf', 0.15, 0.90, 0.05, 0.45, (v) => Number(v).toFixed(2));
  const sIouTh = makeSlider('NMS 去重阈值 iou', 0.20, 0.85, 0.05, 0.45, (v) => Number(v).toFixed(2));
  nmsSliders.append(sTilt.row, sConf.row, sIouTh.row);
  const capNms = el('p', 'ib-caption');
  panelNms.append(nmsChips, nmsWrap, nmsSliders, capNms);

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

  let hasPerspectiveAug = true;
  let showHeatmap = true;

  btnAugModel.onclick = () => {
    hasPerspectiveAug = !hasPerspectiveAug;
    btnAugModel.classList.toggle('active', hasPerspectiveAug);
    btnAugModel.textContent = hasPerspectiveAug
      ? '当前模型：已做透视/明暗合成增强 (鲁棒!)'
      : '对比模型：仅拿单张正视原图复制训练 (斜视必漏检!)';
    drawNms();
  };
  btnShowGrid.onclick = () => {
    showHeatmap = !showHeatmap;
    btnShowGrid.classList.toggle('active', showHeatmap);
    drawNms();
  };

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
    const tiltDeg = Number(sTilt.input.value);
    const confTh = Number(sConf.input.value);
    const iouTh = Number(sIouTh.input.value);
    sTilt.val.textContent = sTilt.fmt(tiltDeg);
    sConf.val.textContent = sConf.fmt(confTh);
    sIouTh.val.textContent = sIouTh.fmt(iouTh);

    const { ctx: c, w, h } = prepCanvas2D(nmsCanvas, nmsWrap, 258);
    const viewW = Math.min(350, w * 0.48), viewH = 220;
    const vx = 18, vy = 18;

    // Left: Simulated Aerial Ground Tile View with Perspective Keystone Warp!
    c.fillStyle = '#f1f5f9'; c.strokeStyle = '#cbd5e1'; c.lineWidth = 1.3;
    roundRect(c, vx, vy, viewW, viewH, 12); c.fill(); c.stroke();

    c.save();
    c.beginPath(); roundRect(c, vx, vy, viewW, viewH, 12); c.clip();

    // Perspective floor grid lines converging slightly with tiltDeg
    const pinch = (tiltDeg / 38) * 0.34;
    const gtCx = vx + viewW * 0.47, gtCy = vy + viewH * 0.54;
    const halfWTop = 48 * (1 - pinch), halfWBot = 48 * (1 + pinch * 0.65);
    const halfH = 48 * (1 - pinch * 0.38);

    // Draw perspective-warped trapezoidal landing pad!
    c.fillStyle = '#dbeafe';
    c.strokeStyle = '#2563eb';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(gtCx - halfWTop, gtCy - halfH);
    c.lineTo(gtCx + halfWTop, gtCy - halfH);
    c.lineTo(gtCx + halfWBot, gtCy + halfH);
    c.lineTo(gtCx - halfWBot, gtCy + halfH);
    c.closePath();
    c.fill(); c.stroke();

    // Foreshortened ellipse emblem inside warped pad
    c.fillStyle = '#0071e3';
    c.beginPath();
    c.ellipse(gtCx, gtCy + pinch * 5, 28 * (1 - pinch * 0.15), 28 * (1 - pinch * 0.45), 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#ffffff'; c.font = `700 10.5px ${SYS_FONT}`;
    c.fillText('DOUBAO', gtCx - 22, gtCy + 4);

    // Confidence drops sharply under tilt if trained WITHOUT perspective augmentation!
    const augPenalty = hasPerspectiveAug ? tiltDeg * 0.0015 : tiltDeg * 0.0185;
    const mainConf = Math.max(0.18, 0.91 - augPenalty);

    // 8x8 YOLO Feature Grid & Cell Confidence Heatmap!
    if (showHeatmap) {
      const GN = 8;
      const cw = viewW / GN, ch = viewH / GN;
      for (let gy = 0; gy < GN; gy++) {
        for (let gx = 0; gx < GN; gx++) {
          const cellX = vx + (gx + 0.5) * cw, cellY = vy + (gy + 0.5) * ch;
          const dist = Math.hypot(cellX - gtCx, cellY - gtCy);
          const act = Math.max(0, 1 - dist / 74) * mainConf;
          if (act > 0.12) {
            c.fillStyle = `rgba(0, 113, 227, ${(act * 0.34).toFixed(2)})`;
            c.fillRect(vx + gx * cw, vy + gy * ch, cw, ch);
          }
          c.strokeStyle = 'rgba(148, 163, 184, 0.25)';
          c.lineWidth = 0.8;
          c.strokeRect(vx + gx * cw, vy + gy * ch, cw, ch);
        }
      }
      // Highlight responsible center grid cell dot!
      c.fillStyle = '#f97316';
      c.beginPath(); c.arc(gtCx, gtCy, 4.5, 0, Math.PI * 2); c.fill();
    }

    const gt = { cx: gtCx, cy: gtCy, w: halfWBot * 2, h: halfH * 2 };
    c.strokeStyle = '#16a34a'; c.lineWidth = 1.6; c.setLineDash([5, 4]);
    c.strokeRect(gt.cx - gt.w / 2, gt.cy - gt.h / 2, gt.w, gt.h);
    c.setLineDash([]);

    const preds = [
      { id: 'P1(主框)', cx: gt.cx + 4, cy: gt.cy + 2, w: gt.w + 4, h: gt.h + 2, conf: mainConf },
      { id: 'P2(邻格框)', cx: gt.cx + 15, cy: gt.cy - 9, w: gt.w + 8, h: gt.h + 6, conf: Math.max(0.14, mainConf - 0.14) },
      { id: 'P3(冗余框)', cx: gt.cx - 12, cy: gt.cy + 13, w: gt.w - 4, h: gt.h - 4, conf: Math.max(0.11, mainConf - 0.26) },
      { id: 'P4(背景噪斑)', cx: vx + viewW * 0.83, cy: vy + viewH * 0.26, w: 48, h: 46, conf: 0.29 },
    ];

    const passedConf = preds.filter((p) => p.conf >= confTh).sort((a, b) => b.conf - a.conf);
    const kept = [];
    for (const p of passedConf) {
      if (!kept.some((k) => boxIoU(k, p) > iouTh)) kept.push(p);
    }

    for (const p of preds) {
      if (p.conf < confTh) continue;
      const isKept = kept.includes(p);
      c.strokeStyle = isKept ? '#0071e3' : 'rgba(217,119,6,0.55)';
      c.lineWidth = isKept ? 2.5 : 1.2;
      if (!isKept) c.setLineDash([3, 3]);
      c.strokeRect(p.cx - p.w / 2, p.cy - p.h / 2, p.w, p.h);
      c.setLineDash([]);
      c.fillStyle = isKept ? '#0071e3' : '#d97706';
      c.font = `600 10px ${MONO_FONT}`;
      const lbl = `${p.id} ${p.conf.toFixed(2)}${isKept ? '' : '(NMS消融)'}`;
      const ly = p.id.startsWith('P3') ? p.cy + p.h / 2 + 12 : p.id.startsWith('P2') ? p.cy - p.h / 2 - 14 : p.cy - p.h / 2 - 4;
      c.fillText(lbl, p.cx - p.w / 2, ly);
    }
    c.restore();

    // Right info card
    const rx = vx + viewW + 18, rw = w - rx - 18;
    c.fillStyle = '#ffffff'; c.strokeStyle = '#e2e5ec'; c.lineWidth = 1.2;
    roundRect(c, rx, vy, rw, viewH, 12); c.fill(); c.stroke();

    const normX = ((gt.cx - vx) / viewW).toFixed(4);
    const normY = ((gt.cy - vy) / viewH).toFixed(4);
    const normW = (gt.w / viewW).toFixed(4);
    const normH = (gt.h / viewH).toFixed(4);

    c.fillStyle = '#1d1d1f'; c.font = `600 12px ${SYS_FONT}`;
    c.fillText('归一化标注 (占整图宽高百分比 ∈ [0,1])：', rx + 14, vy + 26);
    c.fillStyle = '#0071e3'; c.font = `600 11.5px ${MONO_FONT}`;
    c.fillText(`0  ${normX}  ${normY}  ${normW}  ${normH}`, rx + 14, vy + 47);
    c.fillStyle = '#64748b'; c.font = `10.5px ${SYS_FONT}`;
    c.fillText('类别ID | 中心横比 xc | 中心纵比 yc | 框宽比 w | 框高比 h', rx + 14, vy + 65);

    c.fillStyle = '#1d1d1f'; c.font = `600 12px ${SYS_FONT}`;
    c.fillText(`斜视 ${tiltDeg}° 下主网格置信度 = ${mainConf.toFixed(2)}`, rx + 14, vy + 100);
    c.fillStyle = '#475569'; c.font = `11.5px ${SYS_FONT}`;
    c.fillText(`① 满足 conf≥${confTh.toFixed(2)} 的网格候选框：${passedConf.length} 个`, rx + 14, vy + 125);
    c.fillText(`② 经 NMS(iou≤${iouTh.toFixed(2)}) 消融重叠框后：剩 ${kept.length} 个`, rx + 14, vy + 147);

    const hasFalsePos = kept.some((k) => k.id.startsWith('P4'));
    const missedTarget = !kept.some((k) => k.id.startsWith('P1'));
    c.fillStyle = missedTarget || hasFalsePos ? '#dc2626' : kept.length > 1 ? '#d97706' : '#16a34a';
    c.font = `600 11.5px ${SYS_FONT}`;
    c.fillText(
      !hasPerspectiveAug && missedTarget
        ? '⚡ 实飞漏检复现！正视原图模型不认识斜视梯形靶标！'
        : missedTarget
          ? '⚠ conf 门槛设太高，把真目标也拦在门外了！'
          : hasFalsePos
            ? '⚠ conf 门槛设太低，右上角背景噪斑 P4 混进来了！'
            : kept.length > 1
              ? '⚠ NMS 阈值偏松，同一靶标残留多个重复框！'
              : '✓ 完美锁定唯一真框（橙点所在中心网格负责预测）',
      rx + 14,
      vy + 184
    );

    capNms.textContent =
      '点上方按钮切换到“对比模型：仅拿单张正视原图复制训练”，再把无人机斜视角拉到 26°——亲眼看见蓝色热力图熄灭、置信度暴跌漏检，彻底明白为什么要做透视变换合成增强！';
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
      note: 'train/box_loss 持续逼近 0，但 120 轮后 val/box_loss 明显抬头反弹！此时切勿选用 last.pt，应取验证集峰值处的 best.pt。',
      fn: (u) => ({ tr: 1.4 * Math.exp(-4.5 * u) + 0.08, va: 1.35 * Math.exp(-4.0 * u) + 0.24 + Math.max(0, u - 0.38) * 1.15, map: Math.min(0.88, 0.9 * (1 - Math.exp(-4.5 * u))) - Math.max(0, u - 0.42) * 0.28 }),
    },
    {
      id: 'no_aug',
      label: '单图未做透视增强 (实飞漏检)',
      note: '只拿正视原图复制训练：训练集极快收敛，但在无人机倾斜俯仰或阴影下验证 mAP@50 卡死在 0.45 左右！',
      fn: (u) => ({ tr: 1.2 * Math.exp(-5.0 * u) + 0.09, va: 1.25 * Math.exp(-1.2 * u) + 0.68, map: 0.46 * (1 - Math.exp(-2.8 * u)) }),
    },
    {
      id: 'bad_cls',
      label: 'classes.txt 错位 (cls_loss 不降)',
      note: '中途续标未加载旧 classes.txt 导致标签 ID 混乱：模型特征自相矛盾，损失长期高位震荡，mAP 接近 0！',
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

  for (const s of [sTilt, sConf, sIouTh]) s.input.oninput = drawNms;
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
