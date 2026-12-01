/**
 * Chapter 7 Point-Cloud & Ring-Crossing Visualizers aligned with AirHUST PCL Tutorial & Special Topic 5:
 * 1. mountPclPipeline ('airhust-pcl-pipeline'): 8x6x2.6m demo_room_noisy 5-stage VoxelGrid / SOR / CropBox / KdTree Euclidean Clustering
 * 2. mountRingMatching ('airhust-ring-matching'): MID-360 Accumulation -> RANSAC Plane -> 2D Normal Projection + Closing -> Template Match -> 3D Waypoints
 */
import * as THREE from '../three.module.min.js';
import { buildQuadrotor } from './quadrotor-model.mjs';
import { el, makeSlider, roundRect, prepCanvas2D, createMiniStudio, startLoop, SYS_FONT, MONO_FONT } from './interactive-studio.mjs';

/* ============================================================================
 * 1. Chapter 7A — 3D Room Point-Cloud 5-Stage Filtering & Euclidean Clustering
 * ============================================================================ */
export function mountPclPipeline(host) {
  const wrap = el('div', 'ib-card');
  const stageBox = el('div', 'ib-stage');
  const legend = el('div', 'ib-legend');
  legend.innerHTML =
    '<span><i style="background:#64748b"></i>墙地背景点</span>' +
    '<span><i style="background:#ef4444"></i>离群噪点 / 簇 0</span>' +
    '<span><i style="background:#0071e3"></i>簇 1 + 质心包围盒</span>' +
    '<span><i style="background:#16a34a"></i>簇 2 + 质心包围盒</span>';
  stageBox.append(legend);

  const statCard = el('div', 'ib-part-card');
  const stTitle = el('strong', '', 'PCL 在线流水线统计');
  const stRole = el('span', 'ib-part-role');
  const stDesc = el('p');
  statCard.append(stTitle, stRole, stDesc);
  stageBox.append(statCard);

  const controls = el('div', 'ib-controls');
  const stepRow = el('div', 'ib-chip-row');
  const sliderGrid = el('div', 'ib-sliders');
  const sLeaf = makeSlider('VoxelGrid 体素边长 leaf', 0.08, 0.36, 0.04, 0.14, (v) => `${Number(v).toFixed(2)} m`);
  const sZmin = makeSlider('CropBox 地面裁剪下限 z_min', 0.0, 0.40, 0.05, 0.20, (v) => `${Number(v).toFixed(2)} m`);
  const sTol = makeSlider('欧氏聚类容差 tolerance', 0.15, 0.95, 0.05, 0.35, (v) => `${Number(v).toFixed(2)} m`);
  sliderGrid.append(sLeaf.row, sZmin.row, sTol.row);
  const caption = el('p', 'ib-caption');
  controls.append(stepRow, sliderGrid, caption);

  wrap.append(stageBox, controls);
  host.append(wrap);

  // Deterministic pseudo-random generator so room cloud is reproducible
  let seed = 202607;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Generate 8m x 6m x 2.6m demo_room_noisy (centered around [0..8, 0..6, 0..2.6])
  const RAW_PTS = []; // {x, y, z, kind: 'floor'|'wall'|'table'|'pil1'|'pil2'|'noise'}
  // Floor
  for (let x = 0.4; x <= 7.6; x += 0.26) {
    for (let y = 0.4; y <= 5.6; y += 0.26) {
      RAW_PTS.push({ x, y, z: 0.02 + (rnd() - 0.5) * 0.02, kind: 'floor' });
    }
  }
  // Two walls (back x=7.8, side y=0.2) for spatial context
  for (let x = 0.4; x <= 7.8; x += 0.32) {
    for (let z = 0.2; z <= 2.4; z += 0.32) RAW_PTS.push({ x, y: 0.2, z, kind: 'wall' });
  }
  for (let y = 0.4; y <= 5.6; y += 0.32) {
    for (let z = 0.2; z <= 2.4; z += 0.32) RAW_PTS.push({ x: 7.8, y, z, kind: 'wall' });
  }
  // Table at (2.6, 3.1), top z=0.75 (1.1 x 0.9m) + 4 legs touching z=0 + 2 small parts on top
  for (let x = 2.05; x <= 3.15; x += 0.09) {
    for (let y = 2.65; y <= 3.55; y += 0.09) {
      RAW_PTS.push({ x, y, z: 0.75 + (rnd() - 0.5) * 0.015, kind: 'table' });
      // Redundant scan copy (~6mm jitter)
      RAW_PTS.push({ x: x + 0.005, y: y - 0.004, z: 0.75, kind: 'table' });
    }
  }
  for (const [lx, ly] of [[2.1, 2.7], [3.1, 2.7], [2.1, 3.5], [3.1, 3.5]]) {
    for (let z = 0.04; z <= 0.74; z += 0.1) RAW_PTS.push({ x: lx, y: ly, z, kind: 'table' });
  }
  // Pillar 1 at (5.5, 4.3, r=0.35) & Pillar 2 at (5.5, 1.5, r=0.24) — exact coordinates from 05-cluster.md!
  for (const [px, py, pr, tag] of [[5.5, 4.3, 0.35, 'pil1'], [5.5, 1.5, 0.24, 'pil2']]) {
    for (let z = 0.05; z <= 2.35; z += 0.13) {
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
        const x = px + Math.cos(a) * pr, y = py + Math.sin(a) * pr;
        RAW_PTS.push({ x, y, z, kind: tag });
        RAW_PTS.push({ x: x + 0.004, y: y + 0.004, z: z + 0.003, kind: tag });
      }
    }
  }
  // Floating dust / propeller outlier points (removed by SOR!)
  for (let i = 0; i < 190; i++) {
    RAW_PTS.push({
      x: 1.0 + rnd() * 6.2,
      y: 0.6 + rnd() * 4.8,
      z: 0.35 + rnd() * 2.0,
      kind: 'noise',
    });
  }

  const STEPS = [
    { id: 0, label: '1. 原始带噪点云 (Raw)' },
    { id: 1, label: '2. VoxelGrid 降采样' },
    { id: 2, label: '3. SOR 统计去噪' },
    { id: 3, label: '4. CropBox 裁区域去地面' },
    { id: 4, label: '5. 欧氏聚类分簇染色' },
  ];
  let curStep = 4; // Start on Stage 5 Colored Clusters for instant visual wow!
  const stepBtns = STEPS.map((s) => {
    const b = el('button', s.id === curStep ? 'active' : '', s.label);
    b.onclick = () => {
      curStep = s.id;
      stepBtns.forEach((btn, idx) => btn.classList.toggle('active', idx === curStep));
      rebuildCloud();
    };
    stepRow.append(b);
    return b;
  });

  const studio = createMiniStudio(stageBox, { yaw: -2.25, pitch: 0.56, distance: 9.8, tx: 3.0, ty: 4.1, tz: 0.9 });
  const grid = new THREE.GridHelper(12, 12, 0xcbd2dc, 0xe4e8ef);
  grid.rotation.x = Math.PI / 2;
  grid.position.set(3.0, 4.0, 0);
  studio.scene.add(grid);

  const cloudGroup = new THREE.Group();
  const boxGroup = new THREE.Group();
  studio.scene.add(cloudGroup, boxGroup);

  const PALETTE = [
    [0.0, 0.44, 0.89], // #0071e3 Blue
    [0.09, 0.64, 0.29], // #16a34a Green
    [0.85, 0.47, 0.02], // #d97706 Amber
    [0.58, 0.2, 0.92],  // Purple
    [0.93, 0.26, 0.26], // Red
  ];

  function rebuildCloud() {
    const leaf = Number(sLeaf.input.value);
    const zMin = Number(sZmin.input.value);
    const tol = Number(sTol.input.value);
    sLeaf.val.textContent = sLeaf.fmt(leaf);
    sZmin.val.textContent = sZmin.fmt(zMin);
    sTol.val.textContent = sTol.fmt(tol);

    cloudGroup.clear();
    boxGroup.clear();

    let pts = RAW_PTS;
    // Step 1+: VoxelGrid centroid downsampling
    if (curStep >= 1) {
      const buckets = new Map();
      for (const p of pts) {
        const k = `${Math.floor(p.x / leaf)},${Math.floor(p.y / leaf)},${Math.floor(p.z / leaf)}`;
        let b = buckets.get(k);
        if (!b) { b = { sx: 0, sy: 0, sz: 0, n: 0, noise: 0 }; buckets.set(k, b); }
        b.sx += p.x; b.sy += p.y; b.sz += p.z; b.n++;
        if (p.kind === 'noise') b.noise++;
      }
      pts = [];
      for (const b of buckets.values()) {
        pts.push({ x: b.sx / b.n, y: b.sy / b.n, z: b.sz / b.n, kind: b.noise === b.n ? 'noise' : 'surf' });
      }
    }

    // Step 2+: Statistical Outlier Removal (remove isolated points with < 3 neighbors within 0.34m)
    if (curStep >= 2) {
      pts = pts.filter((p) => {
        if (p.kind !== 'noise') return true;
        let nb = 0;
        for (let i = 0; i < pts.length && nb < 3; i++) {
          const q = pts[i];
          if (p !== q && Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < 0.32) nb++;
        }
        return nb >= 3;
      });
    }

    // Step 3+: CropBox x in [1.4, 6.8], y in [0.8, 5.2], z in [zMin, 2.4]
    if (curStep >= 3) {
      pts = pts.filter((p) => p.x >= 1.4 && p.x <= 6.8 && p.y >= 0.8 && p.y <= 5.2 && p.z >= zMin && p.z <= 2.4);
    }

    // Step 4: Euclidean Cluster Extraction via BFS with tolerance `tol`
    let clusters = [];
    const clusterOf = new Int32Array(pts.length).fill(-1);
    if (curStep === 4) {
      const visited = new Uint8Array(pts.length);
      const tol2 = tol * tol;
      for (let i = 0; i < pts.length; i++) {
        if (visited[i]) continue;
        visited[i] = 1;
        const q = [i];
        for (let h = 0; h < q.length; h++) {
          const u = q[h];
          const pu = pts[u];
          for (let v = 0; v < pts.length; v++) {
            if (visited[v]) continue;
            const pv = pts[v];
            const d2 = (pu.x - pv.x) ** 2 + (pu.y - pv.y) ** 2 + (pu.z - pv.z) ** 2;
            if (d2 <= tol2) {
              visited[v] = 1;
              q.push(v);
            }
          }
        }
        if (q.length >= 12) clusters.push(q);
      }
      clusters.sort((a, b) => b.length - a.length);
      clusters.forEach((inds, cid) => {
        for (const idx of inds) clusterOf[idx] = cid;
        // Draw 3D AABB bounding box + centroid sphere per cluster!
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        let cx = 0, cy = 0, cz = 0;
        for (const idx of inds) {
          const p = pts[idx];
          x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
          y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
          z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z);
          cx += p.x; cy += p.y; cz += p.z;
        }
        cx /= inds.length; cy /= inds.length; cz /= inds.length;
        const rgb = PALETTE[cid % PALETTE.length];
        const hex = new THREE.Color(rgb[0], rgb[1], rgb[2]).getHex();
        const bGeo = new THREE.BoxGeometry(Math.max(0.1, y1 - y0), Math.max(0.1, x1 - x0), Math.max(0.1, z1 - z0));
        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(bGeo), new THREE.LineBasicMaterial({ color: hex }));
        edges.position.set((y0 + y1) / 2, (x0 + x1) / 2, (z0 + z1) / 2);
        const centerDot = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10), new THREE.MeshBasicMaterial({ color: hex }));
        centerDot.position.set(cy, cx, cz);
        boxGroup.add(edges, centerDot);
      });
    }

    const posArr = new Float32Array(pts.length * 3);
    const colArr = new Float32Array(pts.length * 3);
    pts.forEach((p, i) => {
      posArr[i * 3] = p.y;
      posArr[i * 3 + 1] = p.x;
      posArr[i * 3 + 2] = p.z;
      let r = 0.39, g = 0.45, b = 0.55;
      if (curStep === 4) {
        const cid = clusterOf[i];
        if (cid >= 0) [r, g, b] = PALETTE[cid % PALETTE.length];
        else [r, g, b] = [0.75, 0.78, 0.82];
      } else if (p.kind === 'noise') {
        [r, g, b] = [0.94, 0.27, 0.27];
      } else if (curStep >= 3) {
        [r, g, b] = [0.0, 0.44, 0.89];
      }
      colArr[i * 3] = r; colArr[i * 3 + 1] = g; colArr[i * 3 + 2] = b;
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    cloudGroup.add(new THREE.Points(geo, new THREE.PointsMaterial({ size: curStep === 0 ? 0.055 : 0.075, vertexColors: true })));

    stRole.textContent =
      curStep === 4
        ? `当前保留 ${pts.length} 点 · 提取出 ${clusters.length} 个独立障碍簇`
        : `阶段 ${curStep + 1}/5 · 当前点云规模：${pts.length} / ${RAW_PTS.length} 点`;
    stRole.style.color = curStep === 4 && clusters.length === 1 && zMin < 0.06 ? '#dc2626' : '#0071e3';
    stDesc.textContent =
      curStep === 4 && zMin < 0.06
        ? '⚠ 地面未裁除（z_min≈0）：桌腿与两根立柱通过地面点全部连通粘连成了 1 个巨型簇！把 z_min 调回 0.20m 即可干净分离出桌子与两根立柱（3 簇）。'
        : curStep === 4 && tol > 0.75
          ? '⚠ ClusterTolerance 过大：相邻柱子与桌子跨越空隙被合并进同一簇！'
          : '对应 03_filter.cpp 与 05_cluster.cpp：先 VoxelGrid 压缩点数让 KdTree 建树提速数倍，再 SOR 去噪、CropBox 去地面，最后欧氏聚类求 compute3DCentroid。';

    caption.textContent =
      '可拖拽三维视角观察房间内部（1 张 0.75m 桌子 + 2 根立柱）：试试在“5. 欧氏聚类”下把 z_min 拉到 0.00 m，亲眼验证讲义 3.5 节“地面把所有物体连成一片”的现象！';
  }

  for (const s of [sLeaf, sZmin, sTol]) s.input.oninput = rebuildCloud;
  rebuildCloud();

  return startLoop(wrap, () => studio.renderer.render(studio.scene, studio.camera), () => studio.dispose());
}

/* ============================================================================
 * 2. Chapter 7B — Special Topic 5: 3D LiDAR Plane Projection & Ring Template Match
 * ============================================================================ */
export function mountRingMatching(host) {
  const wrap = el('div', 'ib-card');
  const split = el('div', 'ib-split');

  // Left: 3D Stage (Drone + Sparse Ring/Frame PointCloud + RANSAC Plane + 3D Waypoints)
  const stageBox = el('div', 'ib-split-pane ib-stage ib-stage-compact');
  const legend = el('div', 'ib-legend');
  legend.innerHTML =
    '<span><i style="background:#0071e3"></i>累积点云 & 穿越航点</span>' +
    '<span><i style="background:#16a34a"></i>RANSAC 拟合平面与法向</span>';
  stageBox.append(legend);

  // Right: 2D Normal Projection + Morphological Closing + Sliding Template Match Canvas
  const projPane = el('div', 'ib-split-pane');
  const projCanvas = document.createElement('canvas');
  projCanvas.className = 'ib-bus-canvas';
  projPane.append(projCanvas);
  split.append(stageBox, projPane);

  const controls = el('div', 'ib-controls');
  const stepRow = el('div', 'ib-chip-row');
  const sliderGrid = el('div', 'ib-sliders');
  const sShape = el('button', 'ib-reset-btn active', '目标类型：方框 obs1 (1.04×0.76m)');
  const sPlaneYaw = makeSlider('环面偏转角 (法向自适应)', -35, 35, 5, 15, (v) => `${v}°`);
  const sClosing = makeSlider('闭运算核半径 (修补激光断孔)', 0, 2, 1, 1, (v) => (Number(v) === 0 ? '关闭 (保留孔洞)' : `${v} px 闭运算`));
  const sResErr = makeSlider('模板与投影分辨率偏差', 0, 35, 5, 0, (v) => (Number(v) === 0 ? '严格一致 (0%)' : `失配 +${v}%`));
  sliderGrid.append(sPlaneYaw.row, sClosing.row, sResErr.row, sShape);
  const caption = el('p', 'ib-caption');
  controls.append(stepRow, sliderGrid, caption);

  wrap.append(split, controls);
  host.append(wrap);

  const PIPE_STEPS = [
    '0. 多帧累积降采样',
    '1. RANSAC 垂直平面提取',
    '2. 沿法向 2D 正交投影',
    '3. 形态学闭运算补洞',
    '4. 模板滑动匹配 + Mask',
    '5. 反投影 3D 环心与穿环',
  ];
  let pipeIdx = 5;
  let isCircleRing = false;

  const pBtns = PIPE_STEPS.map((label, idx) => {
    const b = el('button', idx === pipeIdx ? 'active' : '', label);
    b.onclick = () => {
      pipeIdx = idx;
      pBtns.forEach((btn, j) => btn.classList.toggle('active', j === pipeIdx));
      rebuild3D();
    };
    stepRow.append(b);
    return b;
  });

  sShape.onclick = () => {
    isCircleRing = !isCircleRing;
    sShape.textContent = isCircleRing ? '目标类型：圆环 obs2 (内径 0.90m)' : '目标类型：方框 obs1 (1.04×0.76m)';
    rebuild3D();
  };

  const studio = createMiniStudio(stageBox, { yaw: -0.92, pitch: 0.44, distance: 5.8, tx: 0.0, ty: 2.3, tz: 1.15 });
  const grid = new THREE.GridHelper(8, 8, 0xcbd2dc, 0xe4e8ef);
  grid.rotation.x = Math.PI / 2;
  grid.position.set(0, 2.2, 0);
  studio.scene.add(grid);

  const quad = buildQuadrotor({ scale: 0.62 });
  studio.scene.add(quad.root);
  const ringGroup = new THREE.Group();
  studio.scene.add(ringGroup);

  let flyU = 0;
  let matchOk = true;
  let scoreVal = 0.91;

  function sampleTarget2D() {
    // Returns sparse 2D points (u in [-0.9..0.9], v in [-0.8..0.8]) with realistic MID-360 scan gaps
    const pts = [];
    if (!isCircleRing) {
      // Rectangular frame: outer 1.42x1.14, inner 1.04x0.76, plus two support legs below
      for (let u = -0.71; u <= 0.71; u += 0.055) {
        for (let v = -0.57; v <= 0.57; v += 0.055) {
          const inOuter = Math.abs(u) <= 0.71 && Math.abs(v) <= 0.57;
          const inInner = Math.abs(u) < 0.52 && Math.abs(v) < 0.38;
          // Create deterministic sparse scan gaps fixed by morphological closing!
          const gap = Math.sin(u * 19 + v * 23) > 0.58;
          if (inOuter && !inInner && !gap) pts.push([u, v]);
        }
      }
    } else {
      for (let a = 0; a < Math.PI * 2; a += 0.07) {
        for (const r of [0.46, 0.52, 0.58]) {
          if (Math.sin(a * 7 + r * 20) > 0.62) continue;
          pts.push([Math.cos(a) * r, Math.sin(a) * r]);
        }
      }
    }
    // Support legs (cropped/ignored above z threshold)
    for (let v = -1.15; v < -0.58; v += 0.08) {
      pts.push([-0.55, v], [0.55, v]);
    }
    return pts;
  }

  let waypoints3 = [];

  function rebuild3D() {
    const yawDeg = Number(sPlaneYaw.input.value);
    const closeR = Number(sClosing.input.value);
    const resErr = Number(sResErr.input.value);
    sPlaneYaw.val.textContent = sPlaneYaw.fmt(yawDeg);
    sClosing.val.textContent = sClosing.fmt(closeR);
    sResErr.val.textContent = sResErr.fmt(resErr);

    scoreVal = Math.max(0.28, (closeR > 0 ? 0.92 : 0.73) - resErr * 0.013);
    matchOk = scoreVal >= 0.65;

    ringGroup.clear();
    const yaw = (yawDeg * Math.PI) / 180;
    const center = { x: 2.5, y: 0.0, z: 1.25 }; // x=North, y=East, z=Up
    // Plane normal n = (-cos(yaw), -sin(yaw), 0); tangent uDir = (-sin(yaw), cos(yaw), 0)
    const nx = Math.cos(yaw), ny = Math.sin(yaw);
    const ux = -Math.sin(yaw), uy = Math.cos(yaw);

    const pts2 = sampleTarget2D();
    const posArr = new Float32Array(pts2.length * 3);
    pts2.forEach(([u, v], i) => {
      const wx = center.x + ux * u;
      const wy = center.y + uy * u;
      const wz = center.z + v;
      posArr[i * 3] = wy;
      posArr[i * 3 + 1] = wx;
      posArr[i * 3 + 2] = Math.max(0.02, wz);
    });
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    ringGroup.add(new THREE.Points(pGeo, new THREE.PointsMaterial({ color: 0x0071e3, size: 0.055 })));

    // Step 1+: RANSAC fitted vertical plane + normal arrow
    if (pipeIdx >= 1) {
      const planeMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1.75, 1.45),
        new THREE.MeshBasicMaterial({ color: 0x16a34a, side: THREE.DoubleSide, transparent: true, opacity: 0.14, depthWrite: false })
      );
      planeMesh.position.set(center.y, center.x, center.z);
      planeMesh.rotation.set(Math.PI / 2, yaw, 0, 'ZXY');
      // Use lookAt along normal in Three.js coords (X=East=y, Y=North=x, Z=Up=z)
      planeMesh.lookAt(center.y - ny, center.x - nx, center.z);
      ringGroup.add(planeMesh);

      const nArrow = new THREE.ArrowHelper(
        new THREE.Vector3(-ny, -nx, 0).normalize(),
        new THREE.Vector3(center.y, center.x, center.z),
        0.95,
        0x16a34a,
        0.16,
        0.08
      );
      ringGroup.add(nArrow);
    }

    // Step 5: Back-projected 3D center + Approach -> Center -> Exit waypoints
    waypoints3 = [];
    if (pipeIdx >= 5 && matchOk) {
      const seq = [
        [0.2, 0.0, 1.25],
        [center.x - nx * 1.15, center.y - ny * 1.15, center.z],
        [center.x, center.y, center.z],
        [center.x + nx * 1.15, center.y + ny * 1.15, center.z],
      ];
      waypoints3 = seq.map(([x, y, z]) => new THREE.Vector3(y, x, z));
      ringGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(waypoints3),
          new THREE.LineBasicMaterial({ color: 0x0071e3 })
        )
      );
      waypoints3.slice(1).forEach((v, idx) => {
        const sp = new THREE.Mesh(
          new THREE.SphereGeometry(idx === 1 ? 0.1 : 0.075, 14, 10),
          new THREE.MeshBasicMaterial({ color: idx === 1 ? 0x16a34a : 0x0071e3 })
        );
        sp.position.copy(v);
        ringGroup.add(sp);
      });
    }
  }

  function drawProj2D() {
    const closeR = Number(sClosing.input.value);
    const resErr = Number(sResErr.input.value);
    const { ctx: c, w, h } = prepCanvas2D(projCanvas, projPane, projPane.clientHeight || 380);

    c.fillStyle = '#1d1d1f'; c.font = `600 12px ${SYS_FONT}`;
    c.fillText('局部平面正交投影二值图 & 滑动窗口模板匹配', 18, 24);

    // Build 34x28 occupancy grid over u in [-0.85..0.85], v in [-0.7..0.7]
    const GW = 34, GH = 28;
    const gridRaw = Array.from({ length: GH }, () => new Uint8Array(GW));
    for (const [u, v] of sampleTarget2D()) {
      if (v < -0.62) continue; // plane ROI excludes legs below
      const gx = Math.floor(((u + 0.85) / 1.7) * GW);
      const gy = Math.floor(((0.7 - v) / 1.4) * GH);
      if (gx >= 0 && gx < GW && gy >= 0 && gy < GH) gridRaw[gy][gx] = 1;
    }

    // Morphological closing (dilation then erosion) if pipeIdx >= 3 and closeR > 0
    let gridShow = gridRaw;
    if (pipeIdx >= 3 && closeR > 0) {
      const dil = Array.from({ length: GH }, () => new Uint8Array(GW));
      for (let y = 0; y < GH; y++) {
        for (let x = 0; x < GW; x++) {
          let on = 0;
          for (let dy = -closeR; dy <= closeR; dy++) {
            for (let dx = -closeR; dx <= closeR; dx++) {
              if (gridRaw[y + dy]?.[x + dx]) on = 1;
            }
          }
          dil[y][x] = on;
        }
      }
      const ero = Array.from({ length: GH }, () => new Uint8Array(GW));
      for (let y = 0; y < GH; y++) {
        for (let x = 0; x < GW; x++) {
          let all = 1;
          for (let dy = -closeR; dy <= closeR; dy++) {
            for (let dx = -closeR; dx <= closeR; dx++) {
              const ny = y + dy, nx = x + dx;
              if (ny >= 0 && ny < GH && nx >= 0 && nx < GW && !dil[ny][nx]) all = 0;
            }
          }
          ero[y][x] = all;
        }
      }
      gridShow = ero;
    }

    const cell = Math.min((w - 44) / GW, 198 / GH);
    const ox = (w - GW * cell) / 2, oy = 38;
    c.fillStyle = '#eef2f6';
    c.strokeStyle = '#cbd5e1';
    c.lineWidth = 1.2;
    roundRect(c, ox - 6, oy - 6, GW * cell + 12, GH * cell + 12, 10);
    c.fill(); c.stroke();

    if (pipeIdx >= 2) {
      for (let y = 0; y < GH; y++) {
        for (let x = 0; x < GW; x++) {
          const isOcc = gridShow[y][x];
          const wasHealed = isOcc && !gridRaw[y][x];
          c.fillStyle = wasHealed ? '#3b82f6' : isOcc ? '#1d1d1f' : '#ffffff';
          c.fillRect(ox + x * cell + 0.5, oy + y * cell + 0.5, cell - 1, cell - 1);
        }
      }
    } else {
      c.fillStyle = '#64748b'; c.font = `12px ${SYS_FONT}`;
      c.fillText('切换到步骤 2~5 查看正交投影二值占据图', ox + 28, oy + (GH * cell) / 2);
    }

    // Step 4+: Overlay template sliding window & Mask
    if (pipeIdx >= 4) {
      const scale = 1 + resErr / 100;
      const tw = GW * 0.82 * scale, th = GH * 0.80 * scale;
      const tx = ox + (GW * cell - tw * cell) / 2;
      const ty = oy + (GH * cell - th * cell) / 2;
      c.strokeStyle = matchOk ? '#16a34a' : '#ef4444';
      c.lineWidth = 2.2;
      c.setLineDash(matchOk ? [] : [5, 4]);
      c.strokeRect(tx, ty, tw * cell, th * cell);
      c.setLineDash([]);

      // Detected 2D center crosshair
      if (matchOk) {
        const cx = ox + (GW * cell) / 2, cy = oy + (GH * cell) / 2;
        c.fillStyle = '#16a34a';
        c.beginPath(); c.arc(cx, cy, 5, 0, Math.PI * 2); c.fill();
      }
    }

    // Bottom status card
    const by = oy + GH * cell + 16;
    c.fillStyle = '#ffffff'; c.strokeStyle = '#e2e5ec'; c.lineWidth = 1.2;
    roundRect(c, 18, by, w - 36, h - by - 12, 10);
    c.fill(); c.stroke();

    c.fillStyle = matchOk ? '#16a34a' : '#dc2626';
    c.font = `600 11.5px ${SYS_FONT}`;
    c.fillText(
      matchOk
        ? `✓ 模板匹配得分 = ${scoreVal.toFixed(2)} (≥阈值 0.65) · 已生成 Mask 防重复`
        : `✕ 模板匹配失败：得分 = ${scoreVal.toFixed(2)} (<0.65) · 分辨率失配导致错位`,
      28,
      by + 22
    );
    c.fillStyle = '#515154'; c.font = `11px ${SYS_FONT}`;
    if (pipeIdx >= 5 && matchOk) {
      c.fillText('逆变换输出 Detection3DWithID · 沿平面法向自动解算：', 28, by + 42);
      c.fillStyle = '#0071e3';
      c.fillText('[环前对准点 → 3D 环心 → 环后安全穿出点]（蓝块=闭运算补洞）', 28, by + 60);
    } else {
      c.fillText('形态学闭运算（蓝色修补格）可有效桥接雷达单次扫描轮廓断点。', 28, by + 44);
    }

    caption.textContent =
      '对应《专题培训第5讲：模板匹配》全套 6 节点（map_accumulator → plane_extractor → point_projector → template_match → point_converter → generatePointsFromDetection）。试着把“模板与投影分辨率偏差”拉大，验证讲义思考题中分辨率不统一的后果！';
  }

  for (const s of [sPlaneYaw, sClosing, sResErr]) s.input.oninput = rebuild3D;
  rebuild3D();

  return startLoop(
    wrap,
    (dt) => {
      if (waypoints3.length >= 2) {
        flyU = (((flyU + dt * 0.24) % 1) + 1) % 1;
        const f = flyU * (waypoints3.length - 1);
        const i = Math.max(0, Math.min(waypoints3.length - 2, Math.floor(f)));
        const r = f - i;
        quad.root.position.lerpVectors(waypoints3[i], waypoints3[i + 1], r);
        const yawRad = (Number(sPlaneYaw.input.value) * Math.PI) / 180;
        quad.root.rotation.set(0, 0, -yawRad, 'ZYX');
      } else {
        quad.root.position.set(0, 0.3, 1.25);
      }
      quad.setRotorSpeeds([0.92, 0.92, 0.92, 0.92], dt, false);
      studio.renderer.render(studio.scene, studio.camera);
      drawProj2D();
    },
    () => studio.dispose()
  );
}
