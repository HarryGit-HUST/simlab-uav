/**
 * Deeply Annotated Visual Modeling Labs for UR5 Visual Grasping Course:
 *   - mountUr5CameraCalibration (Ch2): 4-step decomposed optical geometry modeling
 *       Step 1: Pinhole side-view optical ray model + similar triangles + pixel sensor grid (K)
 *       Step 2: Convex glass lens refraction profile + radial distortion vector field (k1, k2)
 *       Step 3: Tilted lens-to-CMOS assembly cross-section + tangential shear field (p1, p2)
 *       Step 4: Full back-projection ray diagram + Robotiq gripper miss vs rectified grasp
 *   - mountUr5MoveitPlanning (Ch4): 3-step MoveIt2 & ArUco grasp planning lab
 *       Step 1: ArUco 4-corner PnP, yaw synthesis & +0.20m TCP offset collision contrast
 *       Step 2: Joint-space PTP curved arc vs computeCartesianPath vertical descent + q(t)
 *       Step 3: Workspace & base singularity boundary (fraction < 0.9 diagnosis)
 */
import * as THREE from '../three.module.min.js';
import { el, makeSlider, prepCanvas2D, roundRect, createMiniStudio, SYS_FONT, MONO_FONT } from './interactive-studio.mjs';
import { buildUr5Robot, solveUr5IK, makeTfTriad, createArucoTexture } from './ur5-model.mjs';

const DEG = 180 / Math.PI;
const RAD = Math.PI / 180;

function drawArrow(ctx, x1, y1, x2, y2, color, width = 1.6, head = 7) {
  const ang = Math.atan2(y2 - y1, x2 - x1);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - head * Math.cos(ang - 0.42), y2 - head * Math.sin(ang - 0.42));
  ctx.lineTo(x2 - head * Math.cos(ang + 0.42), y2 - head * Math.sin(ang + 0.42));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawDimBracket(ctx, x1, y1, x2, y2, label, color = '#0071e3', offsetY = 0) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  // End ticks
  const ang = Math.atan2(y2 - y1, x2 - x1) + Math.PI * 0.5;
  for (const [px, py] of [[x1, y1], [x2, y2]]) {
    ctx.beginPath();
    ctx.moveTo(px - 4 * Math.cos(ang), py - 4 * Math.sin(ang));
    ctx.lineTo(px + 4 * Math.cos(ang), py + 4 * Math.sin(ang));
    ctx.stroke();
  }
  ctx.font = `600 10.5px ${MONO_FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText(label, (x1 + x2) * 0.5, (y1 + y2) * 0.5 + offsetY);
  ctx.restore();
}

function drawCard(ctx, x, y, w, h, title, subtitle = '') {
  ctx.save();
  roundRect(ctx, x, y, w, h, 12);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#e5e5eb';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#1d1d1f';
  ctx.font = `600 12px ${SYS_FONT}`;
  ctx.fillText(title, x + 12, y + 20);
  if (subtitle) {
    ctx.fillStyle = '#86868b';
    ctx.font = `10.5px ${SYS_FONT}`;
    ctx.fillText(subtitle, x + 12, y + 36);
  }
  ctx.restore();
}

// =============================================================================
// CHAPTER 2: 4-Step Decomposed Optical Modeling Lab (Intrinsics K & Distortion)
// =============================================================================
export function mountUr5CameraCalibration(container) {
  const wrap = el('div', 'ib-root');

  const st = {
    step: 'pinhole', // 'pinhole' | 'radial' | 'tangential' | 'grasp'
    fx: 520,
    cxOff: 0,      // pixel shift from center (-60..+60)
    zc: 0.45,      // object depth Zc (0.30..0.75 m)
    xc: 0.14,      // object lateral offset Xc (-0.22..+0.22 m)
    k1: -0.38,
    k2: 0.10,
    p1: 0.045,
    p2: -0.035,
    rectified: false,
  };

  function distort(x, y, s) {
    const r2 = x * x + y * y;
    const r4 = r2 * r2;
    const rad = 1 + s.k1 * r2 + s.k2 * r4;
    return [
      x * rad + 2 * s.p1 * x * y + s.p2 * (r2 + 2 * x * x),
      y * rad + s.p1 * (r2 + 2 * y * y) + 2 * s.p2 * x * y,
    ];
  }

  // Step switcher bar
  const stepBar = el('div', 'ib-actions');
  const stepBtns = {};
  const stepDefs = [
    ['pinhole', '① 针孔光路与内参 K 建模'],
    ['radial', '② 镜片弯曲与径向畸变 (k1, k2)'],
    ['tangential', '③ 芯片倾斜与切向畸变 (p1, p2)'],
    ['grasp', '④ 桌面反投影与机械臂抓偏对照'],
  ];

  const canvasWrap = el('div', 'ib-canvas-wrap');
  const canvas = document.createElement('canvas');
  canvasWrap.append(canvas);

  const captionBox = el('div', '');
  captionBox.style.cssText =
    'padding:11px 16px;background:#fbfbfd;border-top:1px solid #ececf0;font-size:12px;color:#353539;line-height:1.65';

  const sliderArea = el('div', 'ib-controls');
  sliderArea.style.cssText =
    'display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px;padding:12px 14px;border-top:1px solid #ececf0;background:#fff';

  // Sliders (shown selectively per step so every step stays focused & clean!)
  const sFx = makeSlider('焦距 fx = fy (px)', 360, 740, 10, st.fx, (v) => `${v} px`);
  const sCx = makeSlider('主点偏移 Δcx (px)', -60, 60, 2, st.cxOff, (v) => `${320 + Number(v)} px`);
  const sZc = makeSlider('物距 Zc (m)', 0.30, 0.72, 0.01, st.zc, (v) => `${Number(v).toFixed(2)} m`);
  const sXc = makeSlider('物点横向位置 Xc (m)', -0.20, 0.20, 0.01, st.xc, (v) => `${Number(v).toFixed(2)} m`);
  const sK1 = makeSlider('径向畸变 k1（负桶形 / 正枕形）', -0.55, 0.45, 0.01, st.k1, (v) => Number(v).toFixed(2));
  const sK2 = makeSlider('高阶径向 k2', -0.25, 0.25, 0.01, st.k2, (v) => Number(v).toFixed(2));
  const sP1 = makeSlider('切向倾角 p1（上下倾斜）', -0.09, 0.09, 0.005, st.p1, (v) => Number(v).toFixed(3));
  const sP2 = makeSlider('切向倾角 p2（左右倾斜）', -0.09, 0.09, 0.005, st.p2, (v) => Number(v).toFixed(3));

  const rectBtnWrap = el('div', '');
  rectBtnWrap.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap';
  const btnRaw = el('button', 'ib-pill active', '未矫正（畸变直出）');
  const btnRect = el('button', 'ib-pill', '应用张正友标定去畸变');
  btnRaw.type = 'button';
  btnRect.type = 'button';
  btnRaw.onclick = () => { st.rectified = false; btnRaw.classList.add('active'); btnRect.classList.remove('active'); render(); };
  btnRect.onclick = () => { st.rectified = true; btnRect.classList.add('active'); btnRaw.classList.remove('active'); render(); };
  rectBtnWrap.append(btnRaw, btnRect);

  const wire = (sl, key) => {
    sl.input.oninput = () => {
      st[key] = Number(sl.input.value);
      sl.val.textContent = sl.fmt(st[key]);
      render();
    };
  };
  wire(sFx, 'fx'); wire(sCx, 'cxOff'); wire(sZc, 'zc'); wire(sXc, 'xc');
  wire(sK1, 'k1'); wire(sK2, 'k2'); wire(sP1, 'p1'); wire(sP2, 'p2');

  function rebuildControls() {
    sliderArea.replaceChildren();
    if (st.step === 'pinhole') {
      sliderArea.append(sFx.row, sCx.row, sZc.row, sXc.row);
    } else if (st.step === 'radial') {
      sliderArea.append(sK1.row, sK2.row);
    } else if (st.step === 'tangential') {
      sliderArea.append(sP1.row, sP2.row);
    } else {
      sliderArea.append(rectBtnWrap, sK1.row, sXc.row, sZc.row);
    }
  }

  for (const [key, label] of stepDefs) {
    const b = el('button', key === st.step ? 'ib-pill active' : 'ib-pill', label);
    b.type = 'button';
    b.onclick = () => {
      st.step = key;
      Object.entries(stepBtns).forEach(([k, btn]) => btn.classList.toggle('active', k === key));
      rebuildControls();
      render();
    };
    stepBtns[key] = b;
    stepBar.append(b);
  }

  // ---- STEP 1: Pinhole Optical Geometry + Similar Triangles + Pixel Grid ----
  function renderStepPinhole(ctx, w, h) {
    const pad = 12, gap = 12;
    const lw = Math.floor((w - pad * 2 - gap) * 0.57);
    const rw = w - pad * 2 - gap - lw;
    const ph = h - pad * 2;

    // LEFT: Side-view physical pinhole optical bench
    drawCard(ctx, pad, pad, lw, ph, '物理光路剖面建模（侧视图 · 相似三角形）', '拖动焦距 f 与物距 Zc，观察成像平面移动与像点缩放');
    const ox = pad + 42;
    const axisY = pad + ph * 0.56;
    const fPx = 56 + ((st.fx - 360) / 380) * 68; // visual focal distance
    const zPx = 140 + ((st.zc - 0.30) / 0.42) * Math.min(180, lw - 220);
    const imgX = ox + fPx;
    const objX = ox + zPx;
    const objH = -(st.xc / 0.22) * (ph * 0.28); // pixel height in diagram
    const imgH = (objH * fPx) / zPx;

    // Optical axis Zc
    ctx.save();
    ctx.strokeStyle = '#94a3b8';
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(ox - 18, axisY);
    ctx.lineTo(pad + lw - 18, axisY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#64748b';
    ctx.font = `10px ${MONO_FONT}`;
    ctx.fillText('光轴 Zc', pad + lw - 56, axisY - 6);

    // Similar triangles subtle fill
    ctx.fillStyle = '#0071e314';
    ctx.beginPath();
    ctx.moveTo(ox, axisY);
    ctx.lineTo(objX, axisY);
    ctx.lineTo(objX, axisY + objH);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#15803d22';
    ctx.beginPath();
    ctx.moveTo(ox, axisY);
    ctx.lineTo(imgX, axisY);
    ctx.lineTo(imgX, axisY + imgH);
    ctx.closePath();
    ctx.fill();

    // FOV boundary lines
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1;
    const fovSlope = (ph * 0.26) / fPx;
    for (const sgn of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(ox, axisY);
      ctx.lineTo(pad + lw - 20, axisY + sgn * fovSlope * (pad + lw - 20 - ox));
      ctx.stroke();
    }

    // Virtual image plane (at +f in front of Oc, standard computer vision convention)
    ctx.strokeStyle = '#0071e3';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(imgX, axisY - ph * 0.27);
    ctx.lineTo(imgX, axisY + ph * 0.27);
    ctx.stroke();
    ctx.fillStyle = '#0071e3';
    ctx.font = `600 10.5px ${SYS_FONT}`;
    ctx.fillText('虚拟成像平面', imgX - 30, axisY - ph * 0.29);

    // Optical center Oc (pinhole aperture)
    ctx.fillStyle = '#1d1d1f';
    ctx.beginPath();
    ctx.arc(ox, axisY, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillText('光心 Oc', ox - 18, axisY + 20);

    // 3D Target Block P(Xc, Zc)
    ctx.fillStyle = '#15803d';
    ctx.fillRect(objX - 9, axisY + objH - 9, 18, 18);
    ctx.strokeStyle = '#15803d';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(objX, axisY);
    ctx.lineTo(objX, axisY + objH);
    ctx.stroke();
    ctx.font = `600 10.5px ${MONO_FONT}`;
    ctx.fillText(`物点 P(Xc=${st.xc.toFixed(2)}m)`, objX - 58, axisY + objH + (objH < 0 ? -14 : 22));

    // Chief ray from P through image plane to Oc
    drawArrow(ctx, objX, axisY + objH, ox, axisY, '#0071e3', 1.8, 7);

    // Projected point p on image plane
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.arc(imgX, axisY + imgH, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = `600 10px ${MONO_FONT}`;
    ctx.fillText('像点 p', imgX + 6, axisY + imgH + (imgH < 0 ? -4 : 12));

    // Dimension brackets: focal length f and depth Zc
    drawDimBracket(ctx, ox, axisY + ph * 0.31, imgX, axisY + ph * 0.31, `焦距 f (${st.fx}px)`, '#0071e3', 14);
    drawDimBracket(ctx, ox, axisY + ph * 0.39, objX, axisY + ph * 0.39, `物距 Zc = ${st.zc.toFixed(2)} m`, '#475569', 14);
    ctx.restore();

    // RIGHT: Pixel sensor plane + K matrix color breakdown
    const rx = pad + lw + gap;
    drawCard(ctx, rx, pad, rw, ph, 'CMOS 像素坐标系与内参矩阵 K', '像素原点在左上角 (0,0)，主点 (cx, cy) 将归一化坐标平移到像素系');

    const sx = rx + 26, sy = pad + 56;
    const sw = rw - 52, sh = ph * 0.48;
    ctx.save();
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(sx, sy, sw, sh);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(sx, sy, sw, sh);

    // Pixel grid
    ctx.strokeStyle = '#e8ecf2';
    ctx.lineWidth = 0.8;
    for (let i = 1; i < 8; i++) {
      ctx.beginPath(); ctx.moveTo(sx + (sw * i) / 8, sy); ctx.lineTo(sx + (sw * i) / 8, sy + sh); ctx.stroke();
    }
    for (let j = 1; j < 6; j++) {
      ctx.beginPath(); ctx.moveTo(sx, sy + (sh * j) / 6); ctx.lineTo(sx + sw, sy + (sh * j) / 6); ctx.stroke();
    }

    // Origin (0,0) axes at top-left
    drawArrow(ctx, sx, sy, sx + 48, sy, '#1d1d1f', 1.6, 6);
    drawArrow(ctx, sx, sy, sx, sy + 42, '#1d1d1f', 1.6, 6);
    ctx.fillStyle = '#1d1d1f';
    ctx.font = `600 10px ${MONO_FONT}`;
    ctx.fillText('(0,0)', sx - 2, sy - 6);
    ctx.fillText('u', sx + 52, sy + 3);
    ctx.fillText('v', sx - 12, sy + 46);

    // Principal point (cx, cy)
    const cxVal = 320 + st.cxOff;
    const cyVal = 240;
    const pcx = sx + (cxVal / 640) * sw;
    const pcy = sy + (cyVal / 480) * sh;
    ctx.strokeStyle = '#d97706';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(sx, pcy); ctx.lineTo(pcx, pcy);
    ctx.moveTo(pcx, sy); ctx.lineTo(pcx, pcy);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#d97706';
    ctx.beginPath(); ctx.arc(pcx, pcy, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillText(`主点 (${cxVal}, 240)`, pcx - 36, pcy + 16);

    // Projected pixel u
    const uVal = st.fx * (st.xc / st.zc) + cxVal;
    const vVal = cyVal - 22;
    const pu = Math.max(sx + 6, Math.min(sx + sw - 6, sx + (uVal / 640) * sw));
    const pv = sy + (vVal / 480) * sh;
    ctx.fillStyle = '#dc2626';
    ctx.beginPath(); ctx.arc(pu, pv, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillText(`u=${uVal.toFixed(0)}px`, pu - 24, pv - 9);

    // Color-coded K Matrix box below grid
    const my = sy + sh + 18;
    ctx.fillStyle = '#f5f5f7';
    roundRect(ctx, sx, my, sw, ph - (my - pad) - 12, 10);
    ctx.fill();
    ctx.font = `600 11px ${MONO_FONT}`;
    ctx.fillStyle = '#1d1d1f';
    ctx.fillText('K = [', sx + 10, my + 22);
    ctx.fillStyle = '#0071e3';
    ctx.fillText(`${st.fx.toFixed(0)}`, sx + 50, my + 22);
    ctx.fillStyle = '#64748b';
    ctx.fillText('   0  ', sx + 78, my + 22);
    ctx.fillStyle = '#d97706';
    ctx.fillText(`${cxVal}`, sx + 122, my + 22);
    ctx.fillStyle = '#1d1d1f';
    ctx.fillText(']', sx + 154, my + 22);

    ctx.fillText('    [', sx + 10, my + 39);
    ctx.fillStyle = '#64748b';
    ctx.fillText('  0  ', sx + 48, my + 39);
    ctx.fillStyle = '#0071e3';
    ctx.fillText(`${st.fx.toFixed(0)}`, sx + 86, my + 39);
    ctx.fillStyle = '#d97706';
    ctx.fillText(' 240', sx + 118, my + 39);
    ctx.fillStyle = '#1d1d1f';
    ctx.fillText(']', sx + 154, my + 39);

    ctx.fillText('    [  0    0     1 ]', sx + 10, my + 56);

    ctx.fillStyle = '#0071e3';
    ctx.font = `600 10px ${MONO_FONT}`;
    ctx.fillText(`u = fx·(Xc/Zc) + cx`, sx + 10, my + 74);
    ctx.fillStyle = '#353539';
    ctx.fillText(`  = ${st.fx}×(${st.xc.toFixed(2)}/${st.zc.toFixed(2)})+${cxVal} = ${uVal.toFixed(1)}px`, sx + 10, my + 89);
    ctx.restore();

    captionBox.textContent =
      `拆解要点（内参 K）：内参只描述相机自身几何属性，与机械臂位置无关。焦距 fx 控制相似三角形比例（拉大 fx 等价于推远像平面、放大目标）；主点 cx 把光轴中心对齐到左上角为 (0,0) 的像素网格。`;
  }

  // ---- STEP 2: Convex Lens Refraction + Radial Distortion Vector Field (k1, k2) ----
  function renderStepRadial(ctx, w, h) {
    const pad = 12, gap = 12;
    const lw = Math.floor((w - pad * 2 - gap) * 0.5);
    const rw = w - pad * 2 - gap - lw;
    const ph = h - pad * 2;
    const isBarrel = st.k1 < 0;

    // LEFT: Physical optical lens refraction profile
    drawCard(
      ctx, pad, pad, lw, ph,
      `镜片边缘折射建模（${Math.abs(st.k1) < 0.02 ? '无明显径向畸变' : isBarrel ? 'k1 < 0 桶形畸变：边缘光线向内收' : 'k1 > 0 枕形畸变：边缘光线向外扩'}）`,
      '近轴光线几乎无偏折，越靠近镜片边缘（r 越大）偏折误差按 r³ 急剧放大'
    );

    const lensX = pad + lw * 0.56;
    const sensorX = pad + 42;
    const rightX = pad + lw - 24;
    const cy = pad + ph * 0.56;
    const lensH = ph * 0.34;

    ctx.save();
    // Sensor plane on left
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(sensorX, cy - lensH);
    ctx.lineTo(sensorX, cy + lensH);
    ctx.stroke();
    ctx.fillStyle = '#334155';
    ctx.font = `600 10.5px ${SYS_FONT}`;
    ctx.fillText('CMOS 芯片', sensorX - 24, cy - lensH - 8);

    // Physical convex glass lens
    const grad = ctx.createLinearGradient(lensX - 18, cy, lensX + 18, cy);
    grad.addColorStop(0, '#bfdbfeaa');
    grad.addColorStop(0.5, '#eff6ffdd');
    grad.addColorStop(1, '#93c5fdaa');
    ctx.fillStyle = grad;
    ctx.strokeStyle = '#0071e3';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(lensX, cy - lensH);
    ctx.quadraticCurveTo(lensX + 26, cy, lensX, cy + lensH);
    ctx.quadraticCurveTo(lensX - 26, cy, lensX, cy - lensH);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#0071e3';
    ctx.fillText('球面光学镜片', lensX - 32, cy - lensH - 8);

    // Optical axis
    ctx.strokeStyle = '#94a3b8';
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(sensorX - 10, cy); ctx.lineTo(rightX, cy); ctx.stroke();
    ctx.setLineDash([]);

    // Draw 3 rays: paraxial (center), mid, marginal (edge)
    const rays = [
      { r: 0.22, label: '近轴光线 (r 小，几乎无畸变)', col: '#15803d' },
      { r: 0.85, label: '边缘光线 (r 大，偏折 Δr ∝ k1·r³)', col: '#dc2626' },
    ];
    for (const ray of rays) {
      const yIn = cy - ray.r * lensH * 0.82;
      const yIdeal = cy + ray.r * lensH * 0.72;
      const factor = 1 + st.k1 * ray.r * ray.r + st.k2 * Math.pow(ray.r, 4);
      const yDist = cy + (yIdeal - cy) * Math.max(0.35, Math.min(1.45, factor));

      // Incoming ray
      ctx.strokeStyle = ray.col;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(rightX, yIn);
      ctx.lineTo(lensX, yIn);
      ctx.stroke();

      // Ideal pinhole ray (dashed green)
      ctx.strokeStyle = '#15803d99';
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(lensX, yIn);
      ctx.lineTo(sensorX, yIdeal);
      ctx.stroke();
      ctx.setLineDash([]);

      // Actual refracted distorted ray
      drawArrow(ctx, lensX, yIn, sensorX + 2, yDist, ray.col, 1.8, 6);

      // Show Δr displacement bracket on sensor for marginal ray
      if (ray.r > 0.5 && Math.abs(yDist - yIdeal) > 3) {
        drawArrow(ctx, sensorX + 12, yIdeal, sensorX + 12, yDist, '#dc2626', 2, 6);
        ctx.fillStyle = '#dc2626';
        ctx.font = `600 10.5px ${MONO_FONT}`;
        ctx.fillText(`Δr (${isBarrel ? '向心收缩' : '离心拉伸'})`, sensorX + 18, (yIdeal + yDist) * 0.5 + 4);
      }
    }
    ctx.fillStyle = '#15803d';
    ctx.font = `10px ${SYS_FONT}`;
    ctx.fillText('绿虚线：理想针孔落点', pad + 14, pad + ph - 14);
    ctx.fillStyle = '#dc2626';
    ctx.fillText('红实线：边缘镜片实际落点', pad + 150, pad + ph - 14);
    ctx.restore();

    // RIGHT: Radial distortion vector field on sensor
    const rx = pad + lw + gap;
    drawCard(ctx, rx, pad, rw, ph, 'CMOS 径向位移矢量场（同心半径 r 标尺）', '红箭头显示每个像素点偏离理想针孔网格的方向与幅度');
    const rcx = rx + rw * 0.5, rcy = pad + ph * 0.56;
    const sc = Math.min(rw, ph) * 0.34;

    ctx.save();
    // Concentric radius circles
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    for (const rad of [0.35, 0.70, 1.0]) {
      ctx.beginPath();
      ctx.arc(rcx, rcy, rad * sc, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.font = `9.5px ${MONO_FONT}`;
      ctx.fillText(`r=${rad.toFixed(1)}`, rcx + rad * sc - 16, rcy - 4);
    }

    // Distorted grid + radial arrows
    const sOnlyRad = { k1: st.k1, k2: st.k2, p1: 0, p2: 0 };
    const N = 6;
    ctx.strokeStyle = '#0071e355';
    ctx.lineWidth = 1.2;
    for (let i = -N / 2; i <= N / 2; i++) {
      ctx.beginPath();
      for (let j = -20; j <= 20; j++) {
        const nx = (i / (N / 2)) * 0.82, ny = (j / 20) * 0.82;
        const [dx, dy] = distort(nx, ny, sOnlyRad);
        const px = rcx + dx * sc, py = rcy + dy * sc;
        if (j === -20) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.beginPath();
      for (let j = -20; j <= 20; j++) {
        const ny = (i / (N / 2)) * 0.82, nx = (j / 20) * 0.82;
        const [dx, dy] = distort(nx, ny, sOnlyRad);
        const px = rcx + dx * sc, py = rcy + dy * sc;
        if (j === -20) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // Vector arrows at grid nodes
    for (let ix = -2; ix <= 2; ix++) {
      for (let iy = -2; iy <= 2; iy++) {
        const nx = ix * 0.36, ny = iy * 0.36;
        const [dx, dy] = distort(nx, ny, sOnlyRad);
        const x0 = rcx + nx * sc, y0 = rcy + ny * sc;
        const x1 = rcx + dx * sc, y1 = rcy + dy * sc;
        if (Math.hypot(x1 - x0, y1 - y0) > 2.5) {
          drawArrow(ctx, x0, y0, x1, y1, '#dc2626', 1.4, 5);
        }
      }
    }
    ctx.fillStyle = '#0071e3';
    ctx.beginPath(); ctx.arc(rcx, rcy, 3.5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    captionBox.textContent =
      `拆解要点（径向畸变 k1=${st.k1.toFixed(2)}, k2=${st.k2.toFixed(2)}）：画面正中心 (r=0) 径向畸变为 0；越靠近四角，位移按 r³ 急剧增大。广角深度相机多呈桶形畸变（k1<0），四角直线向内弯曲。`;
  }

  // ---- STEP 3: Tilted CMOS Sensor Assembly & Tangential Distortion (p1, p2) ----
  function renderStepTangential(ctx, w, h) {
    const pad = 12, gap = 12;
    const lw = Math.floor((w - pad * 2 - gap) * 0.5);
    const rw = w - pad * 2 - gap - lw;
    const ph = h - pad * 2;

    drawCard(ctx, pad, pad, lw, ph, '物理装配倾斜建模（镜片平面与 CMOS 芯片不平行）', '镜组与芯片存在微小装配倾角，一侧焦距变近、另一侧变远，产生梯形偏斜');

    const lensX = pad + lw * 0.58;
    const sensorX = pad + 72;
    const cy = pad + ph * 0.56;
    const halfH = ph * 0.31;
    const tiltRad = st.p1 * 3.8; // exaggerated visual angle

    ctx.save();
    // Ideal vertical sensor reference (dashed)
    ctx.strokeStyle = '#94a3b8';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(sensorX, cy - halfH);
    ctx.lineTo(sensorX, cy + halfH);
    ctx.stroke();
    ctx.setLineDash([]);

    // Actually tilted CMOS chip
    const topX = sensorX + Math.sin(tiltRad) * halfH;
    const topY = cy - Math.cos(tiltRad) * halfH;
    const botX = sensorX - Math.sin(tiltRad) * halfH;
    const botY = cy + Math.cos(tiltRad) * halfH;
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(topX, topY);
    ctx.lineTo(botX, botY);
    ctx.stroke();

    // Lens plane (vertical)
    ctx.fillStyle = '#bfdbfe99';
    ctx.strokeStyle = '#0071e3';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(lensX, cy - halfH);
    ctx.quadraticCurveTo(lensX + 18, cy, lensX, cy + halfH);
    ctx.quadraticCurveTo(lensX - 18, cy, lensX, cy - halfH);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Symmetric rays from top/bottom hitting tilted chip at unequal heights!
    for (const sgn of [-1, 1]) {
      const yAtIdeal = cy + sgn * halfH * 0.72;
      // Intersection of ray from (lensX, cy) through (sensorX, yAtIdeal) with tilted line
      const dx = sensorX - lensX;
      const dy = yAtIdeal - cy;
      // Parametric ray: (lensX + t*dx, cy + t*dy); tilted plane normal: (cos(tilt), sin(tilt))
      const nx = Math.cos(tiltRad), ny = Math.sin(tiltRad);
      const t = ((sensorX - lensX) * nx) / (dx * nx + dy * ny);
      const hitX = lensX + t * dx;
      const hitY = cy + t * dy;

      ctx.strokeStyle = '#0071e3';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(lensX, cy);
      ctx.lineTo(hitX, hitY);
      ctx.stroke();
      ctx.fillStyle = '#dc2626';
      ctx.beginPath(); ctx.arc(hitX, hitY, 4, 0, Math.PI * 2); ctx.fill();
    }

    ctx.fillStyle = '#dc2626';
    ctx.font = `600 10.5px ${SYS_FONT}`;
    ctx.fillText('倾斜的 CMOS 芯片', sensorX - 46, cy - halfH - 8);
    ctx.fillStyle = '#0071e3';
    ctx.fillText('光学镜片平面', lensX - 30, cy - halfH - 8);
    ctx.fillStyle = '#475569';
    ctx.font = `10px ${MONO_FONT}`;
    ctx.fillText(`倾角效应: p1=${st.p1.toFixed(3)}, p2=${st.p2.toFixed(3)}`, pad + 14, pad + ph - 14);
    ctx.restore();

    // RIGHT: Tangential shear vector field
    const rx = pad + lw + gap;
    drawCard(ctx, rx, pad, rw, ph, '切向畸变非对称偏斜矢量场', '对称正方形在传感器上被拉扯成非对称梯形，整体向倾斜侧漂移');
    const rcx = rx + rw * 0.5, rcy = pad + ph * 0.56;
    const sc = Math.min(rw, ph) * 0.34;
    const sOnlyTan = { k1: 0, k2: 0, p1: st.p1, p2: st.p2 };

    ctx.save();
    // Reference square (green dashed)
    ctx.strokeStyle = '#15803d88';
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(rcx - 0.78 * sc, rcy - 0.78 * sc, 1.56 * sc, 1.56 * sc);
    ctx.setLineDash([]);

    // Warped grid
    ctx.strokeStyle = '#0071e366';
    ctx.lineWidth = 1.3;
    const N = 4;
    for (let i = -N / 2; i <= N / 2; i++) {
      ctx.beginPath();
      for (let j = -16; j <= 16; j++) {
        const nx = (i / (N / 2)) * 0.78, ny = (j / 16) * 0.78;
        const [dx, dy] = distort(nx, ny, sOnlyTan);
        const px = rcx + dx * sc, py = rcy + dy * sc;
        if (j === -16) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.beginPath();
      for (let j = -16; j <= 16; j++) {
        const ny = (i / (N / 2)) * 0.78, nx = (j / 16) * 0.78;
        const [dx, dy] = distort(nx, ny, sOnlyTan);
        const px = rcx + dx * sc, py = rcy + dy * sc;
        if (j === -16) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    for (let ix = -2; ix <= 2; ix++) {
      for (let iy = -2; iy <= 2; iy++) {
        const nx = ix * 0.38, ny = iy * 0.38;
        const [dx, dy] = distort(nx, ny, sOnlyTan);
        const x0 = rcx + nx * sc, y0 = rcy + ny * sc;
        const x1 = rcx + dx * sc, y1 = rcy + dy * sc;
        if (Math.hypot(x1 - x0, y1 - y0) > 1.5) {
          drawArrow(ctx, x0, y0, x1, y1, '#dc2626', 1.4, 5);
        }
      }
    }
    ctx.restore();

    captionBox.textContent =
      `拆解要点（切向畸变 p1=${st.p1.toFixed(3)}, p2=${st.p2.toFixed(3)}）：由镜头光轴与 CMOS 传感器粘贴不完全垂直引起。它破坏了图像中心对称性，在标定中与径向畸变一同写入 camera_info 的 5 维向量 D=[k1,k2,p1,p2,k3]。`;
  }

  // ---- STEP 4: Full Back-Projection & Robotiq Gripper Grasp Impact ----
  function renderStepGrasp(ctx, w, h) {
    const pad = 12, gap = 12;
    const lw = Math.floor((w - pad * 2 - gap) * 0.48);
    const rw = w - pad * 2 - gap - lw;
    const ph = h - pad * 2;

    const nx = st.xc / st.zc;
    const ny = -0.18;
    const [dx, dy] = distort(nx, ny, st);
    const estXc = st.rectified ? st.xc : dx * st.zc;
    const errMm = (estXc - st.xc) * 1000;
    const absErr = Math.abs(errMm);
    const pxErr = Math.hypot((dx - nx) * st.fx, (dy - ny) * st.fx);

    // LEFT: Camera View (Raw vs Rectified)
    drawCard(
      ctx, pad, pad, lw, ph,
      st.rectified ? '去畸变矫正后图像（Rectified）' : '未矫正畸变图像（Raw · 边缘目标偏移）',
      st.rectified ? '像素已还原至理想针孔网格，重投影误差 < 0.3 px' : `ArUco 中心偏移 ${pxErr.toFixed(1)} px（红点为畸变观测，绿点为真实投影）`
    );
    const cx = pad + lw * 0.5, cy = pad + ph * 0.58;
    const sc = Math.min(lw, ph) * 0.36;
    const sEff = st.rectified ? { k1: 0, k2: 0, p1: 0, p2: 0 } : st;

    ctx.save();
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 8; c++) {
        const x0 = -0.88 + (c / 8) * 1.76, x1 = -0.88 + ((c + 1) / 8) * 1.76;
        const y0 = -0.64 + (r / 6) * 1.28, y1 = -0.64 + ((r + 1) / 6) * 1.28;
        const pts = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([a, b]) => {
          const [da, db] = distort(a, b, sEff);
          return [cx + da * sc, cy + db * sc];
        });
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        pts.slice(1).forEach((p) => ctx.lineTo(p[0], p[1]));
        ctx.closePath();
        ctx.fillStyle = (r + c) % 2 === 0 ? '#eef2f7' : '#fff';
        ctx.fill();
        ctx.strokeStyle = '#d1d8e0';
        ctx.lineWidth = 0.7;
        ctx.stroke();
      }
    }
    const trueU = cx + nx * sc, trueV = cy + ny * sc;
    const [oxn, oyn] = distort(nx, ny, sEff);
    const obsU = cx + oxn * sc, obsV = cy + oyn * sc;
    ctx.strokeStyle = '#0071e3';
    ctx.lineWidth = 2;
    ctx.strokeRect(obsU - 14, obsV - 14, 28, 28);
    ctx.fillStyle = '#15803d';
    ctx.beginPath(); ctx.arc(trueU, trueV, 4.5, 0, Math.PI * 2); ctx.fill();
    if (!st.rectified && Math.hypot(obsU - trueU, obsV - trueV) > 2) {
      drawArrow(ctx, trueU, trueV, obsU, obsV, '#dc2626', 1.8, 6);
    }
    ctx.restore();

    // RIGHT: Tabletop Back-Projection & Robotiq 2F-85 Gripper Alignment Profile
    const rx = pad + lw + gap;
    drawCard(
      ctx, rx, pad, rw, ph,
      '桌面反投影剖面与 Robotiq 夹爪对准结果',
      absErr > 12 ? `反投影偏差 ${absErr.toFixed(1)} mm → 夹爪下探撞偏或抓空！` : `反投影偏差 ${absErr.toFixed(1)} mm → 夹爪居中精准夹住 50 mm 物块`
    );

    const camX = rx + rw * 0.42;
    const camY = pad + 64;
    const tableY = pad + ph - 48;
    const mToPx = rw * 1.15; // 1m -> px scale along tabletop

    ctx.save();
    // Tabletop line
    ctx.fillStyle = '#e9ecf2';
    ctx.fillRect(rx + 18, tableY, rw - 36, 12);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(rx + 18, tableY); ctx.lineTo(rx + rw - 18, tableY); ctx.stroke();

    // Overhead Camera Box
    ctx.fillStyle = '#1d1d1f';
    roundRect(ctx, camX - 20, camY - 12, 40, 22, 5);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = `600 9.5px ${MONO_FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('CAM', camX, camY + 3);

    // Physical 50mm ArUco block on table
    const realBx = Math.max(rx + 46, Math.min(rx + rw - 46, camX + st.xc * mToPx));
    const blkW = 0.052 * mToPx;
    ctx.fillStyle = '#0071e3';
    ctx.fillRect(realBx - blkW * 0.5, tableY - blkW, blkW, blkW);
    ctx.fillStyle = '#1d1d1f';
    ctx.font = `600 10px ${SYS_FONT}`;
    ctx.fillText('真实物块 (50mm)', realBx, tableY + 26);

    // Estimated grasp center (from back-projected ray)
    const estBx = Math.max(rx + 42, Math.min(rx + rw - 42, camX + estXc * mToPx));

    // True green optical ray
    ctx.strokeStyle = '#15803d';
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(camX, camY + 10); ctx.lineTo(realBx, tableY - blkW); ctx.stroke();

    // Distorted misprojected red ray (when unrectified)
    if (!st.rectified && absErr > 1) {
      ctx.strokeStyle = '#dc2626';
      ctx.setLineDash([5, 3]);
      ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(camX, camY + 10); ctx.lineTo(estBx, tableY - blkW); ctx.stroke();
      ctx.setLineDash([]);
    }

    // Draw Robotiq 2F-85 gripper descending above `estBx`
    const gripTopY = tableY - blkW - 46;
    const jawGap = blkW * 0.72;
    ctx.strokeStyle = absErr > 12 ? '#dc2626' : '#15803d';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(estBx, gripTopY - 14);
    ctx.lineTo(estBx, gripTopY);
    ctx.moveTo(estBx - jawGap, gripTopY);
    ctx.lineTo(estBx + jawGap, gripTopY);
    ctx.moveTo(estBx - jawGap, gripTopY);
    ctx.lineTo(estBx - jawGap, tableY - blkW * 0.35);
    ctx.moveTo(estBx + jawGap, gripTopY);
    ctx.lineTo(estBx + jawGap, tableY - blkW * 0.35);
    ctx.stroke();

    // Error callout pill cleanly above gripper bar (zero overlap!)
    if (absErr > 2) {
      drawDimBracket(ctx, realBx, tableY - blkW - 8, estBx, tableY - blkW - 8, '', '#dc2626', 0);
      const pillTxt = `抓偏 ${absErr.toFixed(1)} mm`;
      const pillW = 86;
      const pillX = Math.max(rx + 12, Math.min(rx + rw - pillW - 12, (realBx + estBx) * 0.5 - pillW * 0.5));
      const pillY = gripTopY - 34;
      ctx.fillStyle = '#fee2e2';
      roundRect(ctx, pillX, pillY, pillW, 19, 6);
      ctx.fill();
      ctx.strokeStyle = '#fca5a5';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#b91c1c';
      ctx.font = `600 10.5px ${SYS_FONT}`;
      ctx.fillText(pillTxt, pillX + pillW * 0.5, pillY + 13);
    } else {
      ctx.fillStyle = '#15803d';
      ctx.font = `600 11px ${SYS_FONT}`;
      ctx.fillText('夹爪居中对准 · 抓取成功', estBx, gripTopY - 22);
    }
    ctx.restore();

    captionBox.textContent = st.rectified
      ? `去畸变完成：应用标定参数 K 与 D=[k1,k2,p1,p2,k3] 后，反投影光线与真实物块重合，Robotiq 夹爪对准误差 < 0.5 mm。`
      : `未矫正后果：仅 ${pxErr.toFixed(1)} px 的径向畸变像点偏移，经 Zc=${st.zc.toFixed(2)}m 反投影后就放大为 ${absErr.toFixed(1)} mm 的桌面抓取误差，导致夹爪偏离 50 mm 物块中心。`;
  }

  function render() {
    const { ctx, w, h } = prepCanvas2D(canvas, canvasWrap, 365);
    if (st.step === 'pinhole') renderStepPinhole(ctx, w, h);
    else if (st.step === 'radial') renderStepRadial(ctx, w, h);
    else if (st.step === 'tangential') renderStepTangential(ctx, w, h);
    else renderStepGrasp(ctx, w, h);
  }

  wrap.append(stepBar, canvasWrap, captionBox, sliderArea);
  container.append(wrap);
  rebuildControls();

  const ro = new ResizeObserver(render);
  ro.observe(canvasWrap);
  requestAnimationFrame(render);
  return () => ro.disconnect();
}

// =============================================================================
// CHAPTER 4: 3-Step Interactive MoveIt2 & ArUco Grasp Planning Lab
// =============================================================================
export function mountUr5MoveitPlanning(container) {
  const wrap = el('div', 'ib-root');

  const st = {
    step: 'tcp', // 'tcp' | 'cartesian' | 'workspace'
    addTcpOffset: true,
    planMode: 'cartesian', // 'cartesian' | 'ptp'
    targetX: 0.48,
    targetY: 0.14,
    targetYaw: 0.52,
    animT: 0,
    playing: true,
  };

  const stepBar = el('div', 'ib-actions');
  const stepBtns = {};
  const stepDefs = [
    ['tcp', '① ArUco 偏航对齐与 +0.20m 工具偏置'],
    ['cartesian', '② 关节空间 PTP 弧线 vs 笛卡尔直线下探'],
    ['workspace', '③ 工作空间与奇异点诊断 (fraction < 0.9)'],
  ];

  const bodyGrid = el('div', '');
  bodyGrid.style.cssText = 'display:grid;grid-template-columns:minmax(0,1.25fr) minmax(260px,0.95fr);border-bottom:1px solid #ececf0';

  const stageBox = el('div', 'ib-stage');
  stageBox.style.height = '375px';
  const hud = el('div', 'ib-hud', '观察末端法兰 tool0 与夹爪指尖 TCP 的几何偏置与规划路径');
  stageBox.append(hud);

  const diagWrap = el('div', '');
  diagWrap.style.cssText = 'background:#fff;border-left:1px solid #ececf0;display:flex;flex-direction:column';
  const diagCanvas = document.createElement('canvas');
  diagWrap.append(diagCanvas);
  bodyGrid.append(stageBox, diagWrap);

  const studio = createMiniStudio(stageBox, { yaw: -0.78, pitch: 0.48, distance: 1.72, tx: 0.28, ty: 0.0, tz: 0.22 });
  studio.renderer.domElement.style.cssText = 'width:100%;height:100%;display:block';

  // Tabletop + grid
  const top = new THREE.Mesh(
    new THREE.BoxGeometry(1.45, 1.15, 0.04),
    new THREE.MeshStandardMaterial({ color: 0xe9ecf2, roughness: 0.72 })
  );
  top.position.set(0.32, 0, -0.02);
  const grid = new THREE.GridHelper(1.4, 14, 0xcbd2dc, 0xdfe4ec);
  grid.rotation.x = Math.PI * 0.5;
  grid.position.set(0.32, 0, 0.001);
  studio.scene.add(top, grid);

  // Reachable workspace ring (R = 0.76 m safe tabletop envelope)
  const reachRing = new THREE.Mesh(
    new THREE.RingGeometry(0.73, 0.75, 64),
    new THREE.MeshBasicMaterial({ color: 0x0071e3, transparent: true, opacity: 0.35, side: THREE.DoubleSide })
  );
  reachRing.position.set(0, 0, 0.003);
  reachRing.visible = false;
  const innerSingRing = new THREE.Mesh(
    new THREE.RingGeometry(0.14, 0.16, 48),
    new THREE.MeshBasicMaterial({ color: 0xdc2626, transparent: true, opacity: 0.4, side: THREE.DoubleSide })
  );
  innerSingRing.position.set(0, 0, 0.003);
  innerSingRing.visible = false;
  studio.scene.add(reachRing, innerSingRing);

  const arm = buildUr5Robot({ withEyeInHandCam: true });
  arm.setVisibleFrames(['base_link', 'tool0']);
  studio.scene.add(arm.root);

  // ArUco target block
  const blockMatSide = new THREE.MeshStandardMaterial({ color: 0x0071e3, roughness: 0.4 });
  const blockMatTop = new THREE.MeshStandardMaterial({ map: createArucoTexture(582), roughness: 0.45 });
  const blockMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.052, 0.052, 0.052),
    [blockMatSide, blockMatSide, blockMatSide, blockMatSide, blockMatTop, blockMatSide]
  );
  const blockGroup = new THREE.Group();
  blockGroup.add(blockMesh, makeTfTriad(0.08, 0.003));
  studio.scene.add(blockGroup);

  // Side obstacle cylinder next to block (to prove why PTP arc knocks it over while Cartesian vertical descent avoids it!)
  const neighborObs = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.034, 0.14, 20),
    new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.45, transparent: true, opacity: 0.75 })
  );
  neighborObs.rotation.x = Math.PI * 0.5;
  studio.scene.add(neighborObs);

  const pathGroup = new THREE.Group();
  studio.scene.add(pathGroup);

  const controlsRow = el('div', 'ib-actions');
  controlsRow.style.background = '#fff';
  const sliderRow = el('div', 'ib-controls');
  sliderRow.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px;padding:10px 14px;background:#fbfbfd';

  const sX = makeSlider('目标位置 X (m)', 0.10, 0.88, 0.02, st.targetX, (v) => `${Number(v).toFixed(2)} m`);
  const sY = makeSlider('目标位置 Y (m)', -0.35, 0.45, 0.02, st.targetY, (v) => `${Number(v).toFixed(2)} m`);
  const sYaw = makeSlider('物块偏航角 yaw', -80, 80, 2, Math.round(st.targetYaw * DEG), (v) => `${v}°`);
  sX.input.oninput = () => { st.targetX = Number(sX.input.value); sX.val.textContent = sX.fmt(st.targetX); rebuildPath(); };
  sY.input.oninput = () => { st.targetY = Number(sY.input.value); sY.val.textContent = sY.fmt(st.targetY); rebuildPath(); };
  sYaw.input.oninput = () => { st.targetYaw = Number(sYaw.input.value) * RAD; sYaw.val.textContent = sYaw.fmt(sYaw.input.value); rebuildPath(); };

  let waypoints = [];
  let fraction = 1.0;

  function rebuildPath() {
    pathGroup.clear();
    blockGroup.position.set(st.targetX, st.targetY, 0.026);
    blockGroup.rotation.z = st.targetYaw;
    neighborObs.position.set(st.targetX - 0.085, st.targetY - 0.02, 0.07);
    neighborObs.visible = st.step === 'cartesian';
    reachRing.visible = st.step === 'workspace';
    innerSingRing.visible = st.step === 'workspace';

    waypoints = [];
    const startP = { x: 0.34, y: -0.18, z: 0.32, yaw: 0 };
    const preP = { x: st.targetX, y: st.targetY, z: 0.155, yaw: st.targetYaw };
    const graspZ = st.step === 'tcp' && !st.addTcpOffset ? -0.05 : 0.028;
    const endP = { x: st.targetX, y: st.targetY, z: graspZ, yaw: st.targetYaw };

    const pts3d = [];
    let feasibleCount = 0;

    if (st.step === 'cartesian' && st.planMode === 'ptp') {
      // Joint-space linear interpolation curves laterally across the table!
      const qStart = solveUr5IK(startP.x, startP.y, startP.z, startP.yaw).joints;
      const qEnd = solveUr5IK(endP.x, endP.y, endP.z, endP.yaw).joints;
      const tmpArm = buildUr5Robot({ withEyeInHandCam: false });
      for (let i = 0; i <= 28; i++) {
        const u = i / 28;
        const q = qStart.map((v, idx) => v + (qEnd[idx] - v) * u);
        tmpArm.setJoints(q);
        const p = tmpArm.getTcpWorldPosition();
        waypoints.push({ joints: q, pos: p.clone(), ok: true });
        pts3d.push(p.clone());
        feasibleCount++;
      }
      fraction = 1.0;
    } else {
      // Two-stage Cartesian path: start -> pre_grasp (z+0.12m) -> straight vertical descend!
      const segs = [
        [startP, preP, 16],
        [preP, endP, 12],
      ];
      for (const [a, b, n] of segs) {
        for (let i = 0; i <= n; i++) {
          const u = i / n;
          const px = a.x + (b.x - a.x) * u;
          const py = a.y + (b.y - a.y) * u;
          const pz = a.z + (b.z - a.z) * u;
          const pyaw = a.yaw + (b.yaw - a.yaw) * u;
          const sol = solveUr5IK(px, py, Math.max(0.01, pz), pyaw);
          const ok = sol.reachable && pz >= 0.015;
          if (ok) feasibleCount++;
          waypoints.push({ joints: sol.joints, pos: new THREE.Vector3(px, py, pz), ok });
          pts3d.push(new THREE.Vector3(px, py, Math.max(0.01, pz)));
        }
      }
      fraction = feasibleCount / Math.max(1, waypoints.length);
    }

    const col = st.step === 'cartesian' && st.planMode === 'ptp' ? 0x9333ea : fraction >= 0.9 ? 0x0071e3 : 0xdc2626;
    if (pts3d.length > 1) {
      pathGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts3d), new THREE.LineBasicMaterial({ color: col })));
    }
    // Render discrete Cartesian waypoint dots (step_size = 0.01m visualization)
    const dotGeo = new THREE.SphereGeometry(0.006, 10, 8);
    waypoints.forEach((wp, idx) => {
      if (idx % 2 !== 0) return;
      const m = new THREE.Mesh(dotGeo, new THREE.MeshBasicMaterial({ color: wp.ok ? col : 0xdc2626 }));
      m.position.copy(wp.pos);
      pathGroup.add(m);
    });
    st.animT = 0;
    drawDiag();
  }

  function drawDiag() {
    const { ctx, w, h } = prepCanvas2D(diagCanvas, diagWrap, 375);
    const pad = 12;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);

    if (st.step === 'tcp') {
      ctx.fillStyle = '#1d1d1f';
      ctx.font = `600 12.5px ${SYS_FONT}`;
      ctx.fillText('① 工具中心点 TCP 偏置剖面 (+0.20 m)', pad, 24);
      const cx = w * 0.5;
      const flY = 85;
      const tipY = st.addTcpOffset ? 195 : 250;
      const blkY = 205;

      // Flange tool0
      ctx.fillStyle = '#334155';
      ctx.fillRect(cx - 28, flY - 12, 56, 16);
      ctx.fillStyle = '#1d1d1f';
      ctx.font = `600 10.5px ${MONO_FONT}`;
      ctx.fillText('tool0 法兰面', cx + 36, flY);

      // Gripper body + fingers
      ctx.strokeStyle = st.addTcpOffset ? '#0071e3' : '#dc2626';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx, flY + 4); ctx.lineTo(cx, flY + 46);
      ctx.moveTo(cx - 26, flY + 46); ctx.lineTo(cx + 26, flY + 46);
      ctx.moveTo(cx - 26, flY + 46); ctx.lineTo(cx - 26, tipY);
      ctx.moveTo(cx + 26, flY + 46); ctx.lineTo(cx + 26, tipY);
      ctx.stroke();

      // Target block
      ctx.fillStyle = '#0071e330';
      ctx.strokeStyle = '#0071e3';
      ctx.lineWidth = 1.6;
      ctx.fillRect(cx - 20, blkY - 20, 40, 40);
      ctx.strokeRect(cx - 20, blkY - 20, 40, 40);
      ctx.fillStyle = '#1d1d1f';
      ctx.fillText('ArUco 物块', cx + 30, blkY + 4);

      // Table
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(24, blkY + 20); ctx.lineTo(w - 24, blkY + 20); ctx.stroke();

      drawDimBracket(ctx, cx - 54, flY, cx - 54, tipY, '+0.20m', st.addTcpOffset ? '#0071e3' : '#dc2626', 0);

      ctx.fillStyle = st.addTcpOffset ? '#15803d' : '#dc2626';
      ctx.font = `600 11.5px ${SYS_FONT}`;
      ctx.fillText(
        st.addTcpOffset ? '已加 target_pose.z += 0.20：指尖精准夹住物块中线' : '漏加 +0.20m 偏置：规划器把法兰直接压向桌面发生撞击！',
        pad, 286
      );
      ctx.fillStyle = '#475569';
      ctx.font = `10.5px ${MONO_FONT}`;
      ctx.fillText(`偏航角对齐: wrist_3 同步 yaw = ${Math.round(st.targetYaw * DEG)}°`, pad, 314);
      ctx.fillText('end_effector_quat.setRPY(π, 0, marker_yaw)', pad, 334);
    } else if (st.step === 'cartesian') {
      ctx.fillStyle = '#1d1d1f';
      ctx.font = `600 12.5px ${SYS_FONT}`;
      ctx.fillText(st.planMode === 'cartesian' ? '② 笛卡尔直线路径 (computeCartesianPath)' : '② 关节空间规划 (PTP · 弧线侧扫风险)', pad, 24);

      // Draw joint trajectory curves q1..q4 over path
      const px = 16, py = 46, pw = w - 32, ph = 180;
      ctx.fillStyle = '#f5f5f7';
      roundRect(ctx, px, py, pw, ph, 10);
      ctx.fill();
      const cols = ['#0071e3', '#15803d', '#d97706', '#9333ea'];
      const names = ['J1 pan', 'J2 lift', 'J3 elbow', 'J4 wrist1'];
      for (let j = 0; j < 4; j++) {
        ctx.strokeStyle = cols[j];
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        waypoints.forEach((wp, i) => {
          const gx = px + 10 + (i / Math.max(1, waypoints.length - 1)) * (pw - 20);
          const gy = py + ph * 0.5 - (wp.joints[j] / Math.PI) * (ph * 0.42);
          if (i === 0) ctx.moveTo(gx, gy); else ctx.lineTo(gx, gy);
        });
        ctx.stroke();
        ctx.fillStyle = cols[j];
        ctx.font = `10px ${MONO_FONT}`;
        ctx.fillText(names[j], px + 12 + j * 64, py + 16);
      }

      ctx.fillStyle = st.planMode === 'cartesian' ? '#15803d' : '#9333ea';
      ctx.font = `600 11.5px ${SYS_FONT}`;
      ctx.fillText(
        st.planMode === 'cartesian'
          ? '笛卡尔路径：先到正上方 +0.12m，再竖直下探避开旁侧立柱'
          : '关节空间 PTP：各关节匀速插值，末端走弧线易扫翻旁侧障碍',
        pad, 254
      );
      ctx.fillStyle = '#475569';
      ctx.font = `10.5px ${MONO_FONT}`;
      ctx.fillText(`插值点数量: ${waypoints.length}  |  step_size = 0.01 m`, pad, 282);
      ctx.fillText(`路径可达率 fraction = ${fraction.toFixed(2)} (门槛 >= 0.90)`, pad, 304);
    } else {
      ctx.fillStyle = '#1d1d1f';
      ctx.font = `600 12.5px ${SYS_FONT}`;
      ctx.fillText('③ 工作空间与奇异点诊断 (fraction 校验)', pad, 24);
      const r = Math.hypot(st.targetX, st.targetY);
      const ok = fraction >= 0.9;
      ctx.fillStyle = ok ? '#f0fdf4' : '#fef2f2';
      roundRect(ctx, pad, 44, w - pad * 2, 104, 12);
      ctx.fill();
      ctx.fillStyle = ok ? '#15803d' : '#dc2626';
      ctx.font = `600 22px ${MONO_FONT}`;
      ctx.fillText(`fraction = ${fraction.toFixed(2)}`, pad + 14, 82);
      ctx.font = `600 12px ${SYS_FONT}`;
      ctx.fillText(
        ok ? '规划通过：全部笛卡尔插值点在 UR5 可达包络内'
          : r > 0.74 ? '规划失败：目标超出 UR5 臂展外边界 (R > 0.75 m)'
          : '规划失败：目标过近基座奇异区 (r < 0.16 m)',
        pad + 14, 114
      );
      ctx.fillStyle = '#475569';
      ctx.font = `11px ${MONO_FONT}`;
      ctx.fillText(`当前目标水平半径: r = ${r.toFixed(3)} m`, pad, 180);
      ctx.fillText('安全抓取区间: 0.18 m <= r <= 0.74 m', pad, 202);
      ctx.fillText('MoveIt2 代码保护逻辑:', pad, 236);
      ctx.fillText('  double frac = arm.computeCartesianPath(...);', pad, 256);
      ctx.fillText('  if (frac < 0.9) { ROS_WARN("Abort!"); }', pad, 276);
    }
  }

  function rebuildSubControls() {
    controlsRow.replaceChildren();
    sliderRow.replaceChildren();
    if (st.step === 'tcp') {
      const b1 = el('button', st.addTcpOffset ? 'ib-pill active' : 'ib-pill', '正确：叠加 +0.20m 夹爪偏置');
      const b2 = el('button', !st.addTcpOffset ? 'ib-pill active' : 'ib-pill', '错误对照：漏加偏置（法兰撞桌）');
      b1.type = 'button'; b2.type = 'button';
      b1.onclick = () => { st.addTcpOffset = true; b1.classList.add('active'); b2.classList.remove('active'); rebuildPath(); };
      b2.onclick = () => { st.addTcpOffset = false; b2.classList.add('active'); b1.classList.remove('active'); rebuildPath(); };
      controlsRow.append(b1, b2);
      sliderRow.append(sYaw.row);
    } else if (st.step === 'cartesian') {
      const b1 = el('button', st.planMode === 'cartesian' ? 'ib-pill active' : 'ib-pill', '笛卡尔竖直下探 (computeCartesianPath)');
      const b2 = el('button', st.planMode === 'ptp' ? 'ib-pill active' : 'ib-pill', '对比：关节空间 PTP 弧线');
      b1.type = 'button'; b2.type = 'button';
      b1.onclick = () => { st.planMode = 'cartesian'; b1.classList.add('active'); b2.classList.remove('active'); rebuildPath(); };
      b2.onclick = () => { st.planMode = 'ptp'; b2.classList.add('active'); b1.classList.remove('active'); rebuildPath(); };
      controlsRow.append(b1, b2);
    } else {
      const bIn = el('button', 'ib-pill', '正常可达点 (0.48, 0.14)');
      const bOut = el('button', 'ib-pill', '触发超臂展失效 (0.86, 0.10)');
      const bSing = el('button', 'ib-pill', '触发基座奇异区 (0.11, 0.04)');
      [bIn, bOut, bSing].forEach((b) => (b.type = 'button'));
      const setXY = (x, y) => {
        st.targetX = x; st.targetY = y;
        sX.input.value = String(x); sX.val.textContent = sX.fmt(x);
        sY.input.value = String(y); sY.val.textContent = sY.fmt(y);
        rebuildPath();
      };
      bIn.onclick = () => setXY(0.48, 0.14);
      bOut.onclick = () => setXY(0.86, 0.10);
      bSing.onclick = () => setXY(0.11, 0.04);
      controlsRow.append(bIn, bOut, bSing);
      sliderRow.append(sX.row, sY.row);
    }
  }

  for (const [key, label] of stepDefs) {
    const b = el('button', key === st.step ? 'ib-pill active' : 'ib-pill', label);
    b.type = 'button';
    b.onclick = () => {
      st.step = key;
      Object.entries(stepBtns).forEach(([k, btn]) => btn.classList.toggle('active', k === key));
      rebuildSubControls();
      rebuildPath();
    };
    stepBtns[key] = b;
    stepBar.append(b);
  }

  wrap.append(stepBar, controlsRow, bodyGrid, sliderRow);
  container.append(wrap);
  rebuildSubControls();
  rebuildPath();

  const ro = new ResizeObserver(drawDiag);
  ro.observe(diagWrap);

  let raf = 0;
  let last = performance.now();
  const loop = (now) => {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    if (waypoints.length > 1) {
      st.animT = (st.animT + dt * 0.34) % 1.25;
      const u = Math.min(1, st.animT);
      const idx = Math.min(waypoints.length - 1, Math.floor(u * (waypoints.length - 1)));
      arm.setJoints(waypoints[idx].joints);
      arm.setGripper(u > 0.92 ? 0.15 : 1.0);
    }
    studio.renderer.render(studio.scene, studio.camera);
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  return () => {
    cancelAnimationFrame(raf);
    ro.disconnect();
    studio.dispose();
  };
}
