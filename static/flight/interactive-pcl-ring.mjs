/**
 * Chapter 7 Vivid Point-Cloud & Ring-Crossing Visualizers:
 * 1. mountPclPipeline ('airhust-pcl-pipeline'):
 *    - Translucent 3D VoxelGrid cube lattice + glowing 3D CropBox laser floor-slicer + red floor-conduction lightning links when z_min=0!
 * 2. mountRingMatching ('airhust-ring-matching'):
 *    - 3D Virtual White Projection Screen ("手电筒正交投幕布") behind tilted ring + 2D morphological closing blue gap-healing + 3D traversal
 */
import * as THREE from '../three.module.min.js';
import { buildQuadrotor } from './quadrotor-model.mjs';
import { el, makeSlider, roundRect, prepCanvas2D, createMiniStudio, startLoop, SYS_FONT, MONO_FONT } from './interactive-studio.mjs';

/* ============================================================================
 * 1. Chapter 7A — 3D Voxel Lattice + Laser Floor-Slicer + Euclidean Clustering
 * ============================================================================ */
export function mountPclPipeline(host) {
  const wrap = el('div', 'ib-card');
  const stageBox = el('div', 'ib-stage');
  const legend = el('div', 'ib-legend');
  legend.innerHTML =
    '<span><i style="background:#06b6d4"></i>体素网格 / 激光切地刀面</span>' +
    '<span><i style="background:#ef4444"></i>噪点 / 地板粘连闪电</span>' +
    '<span><i style="background:#0071e3"></i>独立障碍簇 1~3 包围盒</span>';
  stageBox.append(legend);

  const statCard = el('div', 'ib-part-card');
  const stTitle = el('strong', '', 'PCL 点云流水线几何透视');
  const stRole = el('span', 'ib-part-role');
  const stDesc = el('p');
  statCard.append(stTitle, stRole, stDesc);
  stageBox.append(statCard);

  const controls = el('div', 'ib-controls');
  const stepRow = el('div', 'ib-chip-row');
  const sliderGrid = el('div', 'ib-sliders');
  const sLeaf = makeSlider('VoxelGrid 体素方格边长 leaf', 0.12, 0.38, 0.04, 0.22, (v) => `${Number(v).toFixed(2)} m`);
  const sZmin = makeSlider('激光切地板高度 z_min', 0.0, 0.40, 0.05, 0.20, (v) => `${Number(v).toFixed(2)} m`);
  const sTol = makeSlider('欧氏聚类连通半径 tolerance', 0.15, 0.95, 0.05, 0.35, (v) => `${Number(v).toFixed(2)} m`);
  const btnGlueBug = el('button', 'ib-reset-btn', '一键实验：放下激光刀 z_min=0 看地板粘连！');
  sliderGrid.append(sLeaf.row, sZmin.row, sTol.row, btnGlueBug);
  const caption = el('p', 'ib-caption');
  controls.append(stepRow, sliderGrid, caption);

  wrap.append(stageBox, controls);
  host.append(wrap);

  let seed = 202607;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const RAW_PTS = [];
  for (let x = 1.6; x <= 6.6; x += 0.24) {
    for (let y = 1.0; y <= 5.0; y += 0.24) {
      RAW_PTS.push({ x, y, z: 0.02 + (rnd() - 0.5) * 0.02, kind: 'floor' });
    }
  }
  for (let x = 0.6; x <= 7.6; x += 0.34) {
    for (let z = 0.2; z <= 2.3; z += 0.34) RAW_PTS.push({ x, y: 0.3, z, kind: 'wall' });
  }
  for (let y = 0.4; y <= 5.6; y += 0.34) {
    for (let z = 0.2; z <= 2.3; z += 0.34) RAW_PTS.push({ x: 7.6, y, z, kind: 'wall' });
  }
  // Table at (2.6, 3.1)
  for (let x = 2.05; x <= 3.15; x += 0.09) {
    for (let y = 2.65; y <= 3.55; y += 0.09) {
      RAW_PTS.push({ x, y, z: 0.75 + (rnd() - 0.5) * 0.015, kind: 'table' });
      RAW_PTS.push({ x: x + 0.005, y: y - 0.004, z: 0.75, kind: 'table' });
    }
  }
  for (const [lx, ly] of [[2.1, 2.7], [3.1, 2.7], [2.1, 3.5], [3.1, 3.5]]) {
    for (let z = 0.04; z <= 0.74; z += 0.09) RAW_PTS.push({ x: lx, y: ly, z, kind: 'table' });
  }
  // Pillars at (5.5, 4.3, r=0.35) & (5.5, 1.5, r=0.24)
  for (const [px, py, pr, tag] of [[5.5, 4.3, 0.35, 'pil1'], [5.5, 1.5, 0.24, 'pil2']]) {
    for (let z = 0.04; z <= 2.3; z += 0.12) {
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
        const x = px + Math.cos(a) * pr, y = py + Math.sin(a) * pr;
        RAW_PTS.push({ x, y, z, kind: tag });
        RAW_PTS.push({ x: x + 0.004, y: y + 0.004, z: z + 0.003, kind: tag });
      }
    }
  }
  for (let i = 0; i < 190; i++) {
    RAW_PTS.push({ x: 1.2 + rnd() * 5.8, y: 0.7 + rnd() * 4.4, z: 0.35 + rnd() * 1.9, kind: 'noise' });
  }

  const STEPS = [
    { id: 0, label: '1. 原始扫描杂乱点云' },
    { id: 1, label: '2. VoxelGrid 立方体晶格聚点' },
    { id: 2, label: '3. SOR 剔除悬空灰尘噪点' },
    { id: 3, label: '4. CropBox 激光刀面切地板' },
    { id: 4, label: '5. 欧氏聚类分出独立障碍物' },
  ];
  let curStep = 4;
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

  btnGlueBug.onclick = () => {
    curStep = 4;
    stepBtns.forEach((btn, idx) => btn.classList.toggle('active', idx === 4));
    const isGlued = Number(sZmin.input.value) < 0.06;
    sZmin.input.value = isGlued ? '0.20' : '0.00';
    btnGlueBug.classList.toggle('active', !isGlued);
    btnGlueBug.textContent = !isGlued ? '抬起激光刀 z_min=0.20m 切断粘连！' : '一键实验：放下激光刀 z_min=0 看地板粘连！';
    rebuildCloud();
  };

  const studio = createMiniStudio(stageBox, { yaw: -2.22, pitch: 0.54, distance: 9.4, tx: 3.0, ty: 4.1, tz: 0.9 });
  const grid = new THREE.GridHelper(12, 12, 0xcbd2dc, 0xe4e8ef);
  grid.rotation.x = Math.PI / 2;
  grid.position.set(3.0, 4.0, 0);
  studio.scene.add(grid);

  const cloudGroup = new THREE.Group();
  const boxGroup = new THREE.Group();
  studio.scene.add(cloudGroup, boxGroup);

  const PALETTE = [
    [0.0, 0.44, 0.89],
    [0.09, 0.64, 0.29],
    [0.85, 0.47, 0.02],
    [0.58, 0.2, 0.92],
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
    // Step 1+: VoxelGrid centroid downsampling + optional 3D Voxel Cube Lattice visualization!
    if (curStep >= 1) {
      const buckets = new Map();
      for (const p of pts) {
        const gx = Math.floor(p.x / leaf), gy = Math.floor(p.y / leaf), gz = Math.floor(p.z / leaf);
        const k = `${gx},${gy},${gz}`;
        let b = buckets.get(k);
        if (!b) { b = { sx: 0, sy: 0, sz: 0, n: 0, noise: 0, gx, gy, gz }; buckets.set(k, b); }
        b.sx += p.x; b.sy += p.y; b.sz += p.z; b.n++;
        if (p.kind === 'noise') b.noise++;
      }
      pts = [];
      const voxelVerts = [];
      const hs = leaf * 0.48;
      const cubeEdges = [
        [-1,-1,-1],[1,-1,-1], [1,-1,-1],[1,1,-1], [1,1,-1],[-1,1,-1], [-1,1,-1],[-1,-1,-1],
        [-1,-1,1],[1,-1,1],   [1,-1,1],[1,1,1],   [1,1,1],[-1,1,1],   [-1,1,1],[-1,-1,1],
        [-1,-1,-1],[-1,-1,1], [1,-1,-1],[1,-1,1], [1,1,-1],[1,1,1],   [-1,1,-1],[-1,1,1],
      ];
      for (const b of buckets.values()) {
        const cx = b.sx / b.n, cy = b.sy / b.n, cz = b.sz / b.n;
        pts.push({ x: cx, y: cy, z: cz, kind: b.noise === b.n ? 'noise' : 'surf' });
        // In Step 1 (VoxelGrid view), draw crisp 3D translucent cyan cubes around object voxels!
        if (curStep === 1 && cz > 0.16 && b.noise < b.n && voxelVerts.length < 3600) {
          const vx = (b.gy + 0.5) * leaf, vy = (b.gx + 0.5) * leaf, vz = (b.gz + 0.5) * leaf;
          for (const [ex, ey, ez] of cubeEdges) {
            voxelVerts.push(new THREE.Vector3(vx + ex * hs, vy + ey * hs, vz + ez * hs));
          }
        }
      }
      if (curStep === 1 && voxelVerts.length > 0) {
        boxGroup.add(
          new THREE.LineSegments(
            new THREE.BufferGeometry().setFromPoints(voxelVerts),
            new THREE.LineBasicMaterial({ color: 0x06b6d4, transparent: true, opacity: 0.42 })
          )
        );
      }
    }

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

    // Glowing 3D Laser Slicing Plane at z = zMin for Steps 3 & 4!
    if (curStep >= 3) {
      const sliceSheet = new THREE.Mesh(
        new THREE.PlaneGeometry(4.6, 5.6),
        new THREE.MeshBasicMaterial({
          color: zMin < 0.06 ? 0xef4444 : 0x06b6d4,
          transparent: true,
          opacity: 0.13,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      sliceSheet.position.set(3.0, 4.1, zMin);
      const sliceBorder = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.PlaneGeometry(4.6, 5.6)),
        new THREE.LineBasicMaterial({ color: zMin < 0.06 ? 0xef4444 : 0x0891b2 })
      );
      sliceBorder.position.copy(sliceSheet.position);
      boxGroup.add(sliceSheet, sliceBorder);

      // Show discarded floor points in faint translucent grey below the laser plane so the cut is visible!
      const floorCut = pts.filter((p) => p.x >= 1.4 && p.x <= 6.8 && p.y >= 0.8 && p.y <= 5.2 && p.z < zMin);
      if (floorCut.length > 0) {
        const fArr = new Float32Array(floorCut.length * 3);
        floorCut.forEach((p, i) => { fArr[i * 3] = p.y; fArr[i * 3 + 1] = p.x; fArr[i * 3 + 2] = p.z; });
        const fGeo = new THREE.BufferGeometry();
        fGeo.setAttribute('position', new THREE.BufferAttribute(fArr, 3));
        cloudGroup.add(new THREE.Points(fGeo, new THREE.PointsMaterial({ color: 0xcbd5e1, size: 0.045 })));
      }

      pts = pts.filter((p) => p.x >= 1.4 && p.x <= 6.8 && p.y >= 0.8 && p.y <= 5.2 && p.z >= zMin && p.z <= 2.4);
    }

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
          const pu = pts[q[h]];
          for (let v = 0; v < pts.length; v++) {
            if (visited[v]) continue;
            const pv = pts[v];
            if ((pu.x - pv.x) ** 2 + (pu.y - pv.y) ** 2 + (pu.z - pv.z) ** 2 <= tol2) {
              visited[v] = 1;
              q.push(v);
            }
          }
        }
        if (q.length >= 12) clusters.push(q);
      }
      clusters.sort((a, b) => b.length - a.length);
      const glued = clusters.length === 1 && zMin < 0.06;

      clusters.forEach((inds, cid) => {
        for (const idx of inds) clusterOf[idx] = cid;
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
        const rgb = glued ? [0.93, 0.22, 0.22] : PALETTE[cid % PALETTE.length];
        const hex = new THREE.Color(rgb[0], rgb[1], rgb[2]).getHex();
        const bGeo = new THREE.BoxGeometry(Math.max(0.1, y1 - y0), Math.max(0.1, x1 - x0), Math.max(0.1, z1 - z0));
        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(bGeo), new THREE.LineBasicMaterial({ color: hex }));
        edges.position.set((y0 + y1) / 2, (x0 + x1) / 2, (z0 + z1) / 2);
        const centerDot = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 12), new THREE.MeshBasicMaterial({ color: hex }));
        centerDot.position.set(cy, cx, cz);
        boxGroup.add(edges, centerDot);
      });

      // Vivid Floor-Conduction Lightning Bridge when z_min < 0.06m!
      if (glued) {
        const bridgePts = [
          new THREE.Vector3(3.1, 2.6, 0.05),
          new THREE.Vector3(3.8, 4.1, 0.05),
          new THREE.Vector3(4.3, 5.5, 0.05),
          new THREE.Vector3(3.1, 2.6, 0.05),
          new THREE.Vector3(2.2, 4.1, 0.05),
          new THREE.Vector3(1.5, 5.5, 0.05),
        ];
        boxGroup.add(
          new THREE.LineSegments(
            new THREE.BufferGeometry().setFromPoints(bridgePts),
            new THREE.LineBasicMaterial({ color: 0xef4444 })
          )
        );
      }
    }

    const glued = curStep === 4 && clusters.length === 1 && zMin < 0.06;
    const posArr = new Float32Array(pts.length * 3);
    const colArr = new Float32Array(pts.length * 3);
    pts.forEach((p, i) => {
      posArr[i * 3] = p.y; posArr[i * 3 + 1] = p.x; posArr[i * 3 + 2] = p.z;
      let r = 0.39, g = 0.45, b = 0.55;
      if (curStep === 4) {
        const cid = clusterOf[i];
        if (glued) [r, g, b] = [0.93, 0.25, 0.25];
        else if (cid >= 0) [r, g, b] = PALETTE[cid % PALETTE.length];
        else [r, g, b] = [0.75, 0.78, 0.82];
      } else if (p.kind === 'noise') {
        [r, g, b] = [0.94, 0.27, 0.27];
      } else if (curStep >= 1) {
        [r, g, b] = [0.0, 0.44, 0.89];
      }
      colArr[i * 3] = r; colArr[i * 3 + 1] = g; colArr[i * 3 + 2] = b;
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    cloudGroup.add(new THREE.Points(geo, new THREE.PointsMaterial({ size: curStep === 1 ? 0.095 : 0.075, vertexColors: true })));

    stRole.textContent =
      curStep === 4
        ? `当前保留 ${pts.length} 点 · 提取出 ${clusters.length} 个独立障碍簇`
        : `步骤 ${curStep + 1}/5 · 点云规模：${pts.length} / ${RAW_PTS.length} 点`;
    stRole.style.color = glued ? '#dc2626' : '#0071e3';
    stDesc.textContent =
      glued
        ? '⚡ 地板粘连发生了！激光刀降到地板下（z_min=0），桌腿与两根立柱顺着红线地板连通合并成 1 个巨型红框！点按钮抬高激光刀立即切开！'
        : curStep === 1
          ? '看青色三维体素晶格！每个小立方体把内部挤成一团的重复扫描点浓缩为一颗饱满的重心球，后续建树速度飙升数倍。'
          : '青色半透明激光刀面（z_min=0.20m）干净削掉灰色地板，将桌子（黄）与两根立柱（蓝/绿）精准分离为 3 个障碍包围盒。';

    caption.textContent =
      '依次点击步骤 2（看三维体素方格聚点）与右侧“一键实验：放下激光刀 z_min=0 看地板粘连”，三维激光切割面会直观演出来为什么要先去地面再聚类！';
  }

  for (const s of [sLeaf, sZmin, sTol]) s.input.oninput = rebuildCloud;
  rebuildCloud();

  return startLoop(wrap, () => studio.renderer.render(studio.scene, studio.camera), () => studio.dispose());
}

/* ============================================================================
 * 2. Chapter 7B — 3D Ring "Flashlight Shadow on Screen" Projection & Match
 * ============================================================================ */
export function mountRingMatching(host) {
  const wrap = el('div', 'ib-card');
  const split = el('div', 'ib-split');

  const stageBox = el('div', 'ib-split-pane ib-stage ib-stage-compact');
  const legend = el('div', 'ib-legend');
  legend.innerHTML =
    '<span><i style="background:#0071e3"></i>3D 环框点云 & 穿环航线</span>' +
    '<span><i style="background:#16a34a"></i>RANSAC 平面 & 后方投影白幕</span>';
  stageBox.append(legend);

  const projPane = el('div', 'ib-split-pane');
  const projCanvas = document.createElement('canvas');
  projCanvas.className = 'ib-bus-canvas';
  projPane.append(projCanvas);
  split.append(stageBox, projPane);

  const controls = el('div', 'ib-controls');
  const stepRow = el('div', 'ib-chip-row');
  const sliderGrid = el('div', 'ib-sliders');
  const sShape = el('button', 'ib-reset-btn active', '切换靶型：方框 obs1 (1.04×0.76m)');
  const sPlaneYaw = makeSlider('环框任意摆放偏角 (法向自适应)', -35, 35, 5, 18, (v) => `${v}°`);
  const sClosing = makeSlider('闭运算补洞半径', 0, 2, 1, 1, (v) => (Number(v) === 0 ? '关闭 (保留裂缝)' : `${v} px 水滴补洞`));
  const sResErr = makeSlider('模板与幕布分辨率偏差', 0, 35, 5, 0, (v) => (Number(v) === 0 ? '严格一致 (0%)' : `失配 +${v}%`));
  sliderGrid.append(sPlaneYaw.row, sClosing.row, sResErr.row, sShape);
  const caption = el('p', 'ib-caption');
  controls.append(stepRow, sliderGrid, caption);

  wrap.append(split, controls);
  host.append(wrap);

  const PIPE_STEPS = [
    '0. 多帧点云攒齐轮廓',
    '1. RANSAC 找环面朝向',
    '2. 手电筒垂直投到白幕布',
    '3. 闭运算自动焊补断口',
    '4. 模具框滑过锁定环心',
    '5. 逆推 3D 航点丝滑穿环',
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
    sShape.textContent = isCircleRing ? '切换靶型：圆环 obs2 (内径 0.90m)' : '切换靶型：方框 obs1 (1.04×0.76m)';
    rebuild3D();
  };

  const studio = createMiniStudio(stageBox, { yaw: -0.96, pitch: 0.45, distance: 6.1, tx: 0.1, ty: 2.45, tz: 1.15 });
  const grid = new THREE.GridHelper(8, 8, 0xcbd2dc, 0xe4e8ef);
  grid.rotation.x = Math.PI / 2;
  grid.position.set(0, 2.4, 0);
  studio.scene.add(grid);

  const quad = buildQuadrotor({ scale: 0.6 });
  studio.scene.add(quad.root);
  const ringGroup = new THREE.Group();
  studio.scene.add(ringGroup);

  let flyU = 0;
  let matchOk = true;
  let scoreVal = 0.92;
  let waypoints3 = [];

  function sampleTarget2D() {
    const pts = [];
    if (!isCircleRing) {
      for (let u = -0.71; u <= 0.71; u += 0.055) {
        for (let v = -0.57; v <= 0.57; v += 0.055) {
          const inOuter = Math.abs(u) <= 0.71 && Math.abs(v) <= 0.57;
          const inInner = Math.abs(u) < 0.52 && Math.abs(v) < 0.38;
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
    for (let v = -1.15; v < -0.58; v += 0.08) pts.push([-0.55, v], [0.55, v]);
    return pts;
  }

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
    const center = { x: 2.35, y: 0.0, z: 1.25 };
    const nx = Math.cos(yaw), ny = Math.sin(yaw);
    const ux = -Math.sin(yaw), uy = Math.cos(yaw);

    const pts2 = sampleTarget2D();
    const posArr = new Float32Array(pts2.length * 3);
    const screenPtsArr = [];
    const projRayVerts = [];
    const screenDist = 1.05; // 3D Virtual White Projection Screen standing behind the ring!

    pts2.forEach(([u, v], i) => {
      const wx = center.x + ux * u;
      const wy = center.y + uy * u;
      const wz = Math.max(0.02, center.z + v);
      posArr[i * 3] = wy; posArr[i * 3 + 1] = wx; posArr[i * 3 + 2] = wz;

      if (v >= -0.62) {
        const sx = wx + nx * screenDist;
        const sy = wy + ny * screenDist;
        screenPtsArr.push(sy, sx, wz);
        if (i % 9 === 0) {
          projRayVerts.push(new THREE.Vector3(wy, wx, wz), new THREE.Vector3(sy, sx, wz));
        }
      }
    });

    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    ringGroup.add(new THREE.Points(pGeo, new THREE.PointsMaterial({ color: 0x0071e3, size: 0.058 })));

    // Step 1+: RANSAC fitted plane & normal arrow
    if (pipeIdx >= 1) {
      const planeMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1.65, 1.35),
        new THREE.MeshBasicMaterial({ color: 0x16a34a, side: THREE.DoubleSide, transparent: true, opacity: 0.14, depthWrite: false })
      );
      planeMesh.position.set(center.y, center.x, center.z);
      planeMesh.lookAt(center.y - ny, center.x - nx, center.z);
      ringGroup.add(planeMesh);

      ringGroup.add(
        new THREE.ArrowHelper(
          new THREE.Vector3(-ny, -nx, 0).normalize(),
          new THREE.Vector3(center.y, center.x, center.z),
          0.88,
          0x16a34a,
          0.16,
          0.08
        )
      );
    }

    // Step 2+: 3D Virtual White Wall Screen ("手电筒正交投幕布") behind the ring!
    if (pipeIdx >= 2) {
      const scrX = center.x + nx * screenDist, scrY = center.y + ny * screenDist;
      const screenBoard = new THREE.Mesh(
        new THREE.PlaneGeometry(1.75, 1.45),
        new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, transparent: true, opacity: 0.86 })
      );
      screenBoard.position.set(scrY, scrX, center.z);
      screenBoard.lookAt(center.y, center.x, center.z);
      const scrBorder = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.PlaneGeometry(1.75, 1.45)),
        new THREE.LineBasicMaterial({ color: 0x94a3b8 })
      );
      screenBoard.add(scrBorder);
      ringGroup.add(screenBoard);

      // Projected flat dark shadow dots on the 3D white screen!
      const sGeo = new THREE.BufferGeometry();
      sGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(screenPtsArr), 3));
      ringGroup.add(new THREE.Points(sGeo, new THREE.PointsMaterial({ color: 0x1e293b, size: 0.048 })));

      // Projection light rays shooting along normal from 3D ring onto white screen!
      const raySegs = new THREE.LineSegments(
        new THREE.BufferGeometry().setFromPoints(projRayVerts),
        new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.35 })
      );
      ringGroup.add(raySegs);
    }

    waypoints3 = [];
    if (pipeIdx >= 5 && matchOk) {
      const seq = [
        [0.2, 0.0, 1.25],
        [center.x - nx * 1.05, center.y - ny * 1.05, center.z],
        [center.x, center.y, center.z],
        [center.x + nx * 0.82, center.y + ny * 0.82, center.z],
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
          new THREE.SphereGeometry(idx === 1 ? 0.095 : 0.07, 14, 10),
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
    c.fillText('白幕布正面放大：2D 占据格 + 蓝格闭运算补洞 + 绿框匹配', 18, 24);

    const GW = 34, GH = 28;
    const gridRaw = Array.from({ length: GH }, () => new Uint8Array(GW));
    for (const [u, v] of sampleTarget2D()) {
      if (v < -0.62) continue;
      const gx = Math.floor(((u + 0.85) / 1.7) * GW);
      const gy = Math.floor(((0.7 - v) / 1.4) * GH);
      if (gx >= 0 && gx < GW && gy >= 0 && gy < GH) gridRaw[gy][gx] = 1;
    }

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

    const cell = Math.min((w - 44) / GW, 196 / GH);
    const ox = (w - GW * cell) / 2, oy = 38;
    c.fillStyle = '#eef2f6'; c.strokeStyle = '#cbd5e1'; c.lineWidth = 1.2;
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
      c.fillText('点下方步骤 2~5 打开三维手电筒正交投幕布', ox + 28, oy + (GH * cell) / 2);
    }

    if (pipeIdx >= 4) {
      const scale = 1 + resErr / 100;
      const tw = GW * 0.82 * scale, th = GH * 0.80 * scale;
      const tx = ox + (GW * cell - tw * cell) / 2;
      const ty = oy + (GH * cell - th * cell) / 2;
      c.strokeStyle = matchOk ? '#16a34a' : '#ef4444';
      c.lineWidth = 2.4;
      c.setLineDash(matchOk ? [] : [5, 4]);
      c.strokeRect(tx, ty, tw * cell, th * cell);
      c.setLineDash([]);

      if (matchOk) {
        const cx = ox + (GW * cell) / 2, cy = oy + (GH * cell) / 2;
        c.fillStyle = '#16a34a';
        c.beginPath(); c.arc(cx, cy, 5.5, 0, Math.PI * 2); c.fill();
      }
    }

    const by = oy + GH * cell + 16;
    c.fillStyle = '#ffffff'; c.strokeStyle = '#e2e5ec'; c.lineWidth = 1.2;
    roundRect(c, 18, by, w - 36, h - by - 12, 10);
    c.fill(); c.stroke();

    c.fillStyle = matchOk ? '#16a34a' : '#dc2626';
    c.font = `600 11.5px ${SYS_FONT}`;
    c.fillText(
      matchOk
        ? `✓ 纸板模具匹配成功（得分 ${scoreVal.toFixed(2)} ≥ 0.65）· 已盖章防重检`
        : `✕ 匹配失败（得分 ${scoreVal.toFixed(2)} < 0.65）：模具尺寸与幕布比例不一致！`,
      28,
      by + 22
    );
    c.fillStyle = '#515154'; c.font = `11px ${SYS_FONT}`;
    c.fillText('看左窗环后方的白幕布！把歪斜三维点顺着法向拍扁成二维影子，', 28, by + 42);
    c.fillStyle = '#0071e3';
    c.fillText('找准二维圆心后再沿法向逆推回 3D 空间生成 [对准→环心→穿出] 航线！', 28, by + 60);

    caption.textContent =
      '拖动“环框任意摆放偏角”观察左窗白幕布如何始终自动转到正对环面的方向接收影子——无论圆环怎么歪斜，拍到幕布上永远是正圆/正方框！';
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
      } else {
        quad.root.position.set(0, 0.2, 1.25);
      }
      quad.setRotorSpeeds([0.92, 0.92, 0.92, 0.92], dt, false);
      drawProj2D();
      studio.renderer.render(studio.scene, studio.camera);
    },
    () => studio.dispose()
  );
}
