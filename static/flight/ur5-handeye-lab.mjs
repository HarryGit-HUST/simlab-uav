/**
 * Chapter 3 Decomposed TF2 Coordinate Tree & Hand-Eye Calibration (AX = XB) Studio.
 * 4 interactive steps:
 *   1. Interactive TF2 Tree Topology linked 1-to-1 with 3D UR5 coordinate frames
 *   2. Eye-in-Hand (AGIROS 4.2) vs Eye-on-Base (AGIROS 4.1) setup & marker mounting contrast
 *   3. AX = XB 2-Pose Closed-Loop Geometry + 17-Sample Convergence vs Translation-Only Singularity
 *   4. Extrinsic Error Injection, RViz Drift & easy_handeye2 YAML Output
 */
import * as THREE from '../three.module.min.js';
import { el, makeSlider, prepCanvas2D, roundRect, createMiniStudio, SYS_FONT, MONO_FONT } from './interactive-studio.mjs';
import { buildUr5Robot, solveUr5IK, makeTfTriad, createArucoTexture } from './ur5-model.mjs';

const DEG = 180 / Math.PI;
const RAD = Math.PI / 180;

export function mountUr5HandEyeTf(container) {
  const wrap = el('div', 'ib-root');

  const st = {
    step: 'tree',       // 'tree' | 'configs' | 'axxb' | 'error'
    mount: 'eye_in_hand', // 'eye_in_hand' | 'eye_on_base'
    selectedEdge: 'tool0->camera_link',
    sampleCount: 6,
    degenerate: false,  // true = translation-only (cannot solve rotation!)
    errX: 28,
    errY: -18,
    errYaw: 8,
    armPoseIdx: 0,
  };

  const stepBar = el('div', 'ib-actions');
  const stepBtns = {};
  const stepDefs = [
    ['tree', '① TF2 坐标树与三种变换来源'],
    ['configs', '② 眼在手上 (4.2) vs 眼在手外 (4.1)'],
    ['axxb', '③ AX = XB 闭环原理与 17 位姿采样'],
    ['error', '④ 外参偏差诊断与 YAML 发布'],
  ];

  const subBar = el('div', 'ib-actions');
  subBar.style.background = '#fff';

  const bodyGrid = el('div', '');
  bodyGrid.style.cssText = 'display:grid;grid-template-columns:minmax(0,1.22fr) minmax(270px,0.98fr);border-bottom:1px solid #ececf0';

  const stageBox = el('div', 'ib-stage');
  stageBox.style.height = '390px';
  const hud = el('div', 'ib-hud', '点击右侧 TF2 树节点或切换步骤，三维坐标系与齐次变换同步高亮');
  stageBox.append(hud);

  const rightWrap = el('div', '');
  rightWrap.style.cssText = 'background:#fff;border-left:1px solid #ececf0;display:flex;flex-direction:column;min-width:0';
  const diagCanvas = document.createElement('canvas');
  rightWrap.append(diagCanvas);
  bodyGrid.append(stageBox, rightWrap);

  const captionBox = el('div', '');
  captionBox.style.cssText = 'padding:11px 16px;background:#fbfbfd;font-size:12px;color:#353539;line-height:1.65';

  const sliderArea = el('div', 'ib-controls');
  sliderArea.style.cssText =
    'display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px;padding:10px 14px;border-top:1px solid #ececf0;background:#fff';

  // ---- 3D Studio ----
  const studio = createMiniStudio(stageBox, { yaw: -0.82, pitch: 0.46, distance: 1.76, tx: 0.28, ty: 0.0, tz: 0.24 });
  studio.renderer.domElement.style.cssText = 'width:100%;height:100%;display:block';

  const top = new THREE.Mesh(
    new THREE.BoxGeometry(1.45, 1.15, 0.04),
    new THREE.MeshStandardMaterial({ color: 0xe9ecf2, roughness: 0.72 })
  );
  top.position.set(0.32, 0, -0.02);
  const grid = new THREE.GridHelper(1.4, 14, 0xcbd2dc, 0xdfe4ec);
  grid.rotation.x = Math.PI * 0.5;
  grid.position.set(0.32, 0, 0.001);
  studio.scene.add(top, grid);

  // Main UR5 arm
  const arm = buildUr5Robot({ withEyeInHandCam: true });
  studio.scene.add(arm.root);

  // Translucent Ghost UR5 arm for Step 3 (AX=XB Pose 1 vs Pose 2 visual comparison!)
  const ghostArm = buildUr5Robot({ withEyeInHandCam: false });
  ghostArm.root.traverse((o) => {
    if (o.isMesh) {
      o.material = new THREE.MeshBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.22, depthWrite: false });
    }
  });
  ghostArm.root.visible = false;
  studio.scene.add(ghostArm.root);

  // External Tripod Camera for Eye-on-Base (AGIROS 4.1)
  const extCam = new THREE.Group();
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.012, 0.016, 0.48, 16),
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5 })
  );
  pole.rotation.x = Math.PI * 0.5;
  pole.position.z = 0.24;
  const camBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.036, 0.11, 0.032),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35 })
  );
  camBody.position.set(0, 0, 0.49);
  const extTriad = makeTfTriad(0.11, 0.0036);
  extTriad.position.set(0, 0, 0.49);
  // FOV pyramid pointing toward table center (-X)
  const fPts = [
    new THREE.Vector3(-0.02, 0, 0.49),
    new THREE.Vector3(-0.56, -0.24, 0.02),
    new THREE.Vector3(-0.56, 0.24, 0.02),
    new THREE.Vector3(-0.56, 0.24, 0.38),
    new THREE.Vector3(-0.56, -0.24, 0.38),
  ];
  const fEdges = [fPts[0], fPts[1], fPts[0], fPts[2], fPts[0], fPts[3], fPts[0], fPts[4], fPts[1], fPts[2], fPts[2], fPts[3], fPts[3], fPts[4], fPts[4], fPts[1]];
  extCam.add(
    pole, camBody, extTriad,
    new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(fEdges), new THREE.LineBasicMaterial({ color: 0x0071e3, transparent: true, opacity: 0.45 }))
  );
  extCam.position.set(0.90, 0.0, 0.0);
  extCam.visible = false;
  studio.scene.add(extCam);

  // Tabletop ArUco ID 582 block
  const blkSide = new THREE.MeshStandardMaterial({ color: 0x0071e3, roughness: 0.4 });
  const blkTop = new THREE.MeshStandardMaterial({ map: createArucoTexture(582), roughness: 0.45 });
  const tableBlock = new THREE.Group();
  tableBlock.add(
    new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.056, 0.056), [blkSide, blkSide, blkSide, blkSide, blkTop, blkSide]),
    makeTfTriad(0.085, 0.0032)
  );
  const realPos = new THREE.Vector3(0.46, 0.06, 0.028);
  tableBlock.position.copy(realPos);
  tableBlock.rotation.z = 0.28;
  studio.scene.add(tableBlock);

  // Calibration Board ArUco ID 100 attached to gripper (for Eye-on-Base calibration!)
  const gripBoard = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.008, 0.08),
    new THREE.MeshStandardMaterial({ map: createArucoTexture(100), roughness: 0.4 })
  );
  gripBoard.position.set(0, -0.05, 0.09);
  gripBoard.visible = false;
  arm.j6.add(gripBoard);

  // Ghost estimated marker frame (for Error step)
  const estGeo = new THREE.BoxGeometry(0.06, 0.06, 0.06);
  const estMarker = new THREE.Group();
  estMarker.add(
    new THREE.Mesh(estGeo, new THREE.MeshBasicMaterial({ color: 0xdc2626, transparent: true, opacity: 0.18 })),
    new THREE.LineSegments(new THREE.EdgesGeometry(estGeo), new THREE.LineBasicMaterial({ color: 0xdc2626 })),
    makeTfTriad(0.095, 0.0034)
  );
  studio.scene.add(estMarker);

  // Connecting visual arrows (e.g. A motion between ghost pose 1 and current pose 2)
  const auxGroup = new THREE.Group();
  studio.scene.add(auxGroup);

  const calibPoses = [
    solveUr5IK(0.42, 0.00, 0.34, 0.0, 0.0).joints,
    solveUr5IK(0.48, 0.12, 0.30, 0.45, 0.22).joints,
    solveUr5IK(0.38, -0.14, 0.28, -0.50, -0.20).joints,
    solveUr5IK(0.50, -0.08, 0.35, 0.30, 0.18).joints,
    solveUr5IK(0.40, 0.15, 0.26, -0.35, -0.24).joints,
  ];
  const transOnlyPoses = [
    solveUr5IK(0.42, 0.00, 0.34, 0, 0).joints,
    solveUr5IK(0.49, 0.10, 0.34, 0, 0).joints,
    solveUr5IK(0.37, -0.10, 0.32, 0, 0).joints,
  ];

  // Sliders for Step 4
  const sx = makeSlider('外参误差 Δx (mm)', -45, 45, 1, st.errX, (v) => `${v} mm`);
  const sy = makeSlider('外参误差 Δy (mm)', -45, 45, 1, st.errY, (v) => `${v} mm`);
  const syaw = makeSlider('外参旋转误差 Δyaw (°)', -15, 15, 1, st.errYaw, (v) => `${v}°`);
  sx.input.oninput = () => { st.errX = Number(sx.input.value); sx.val.textContent = sx.fmt(st.errX); syncScene(); };
  sy.input.oninput = () => { st.errY = Number(sy.input.value); sy.val.textContent = sy.fmt(st.errY); syncScene(); };
  syaw.input.oninput = () => { st.errYaw = Number(syaw.input.value); syaw.val.textContent = syaw.fmt(st.errYaw); syncScene(); };

  // Residual error history for 1..17 samples
  function sampleErrorMm(n, deg) {
    if (deg) return 18.5 + 1.2 * Math.sin(n); // Translation-only NEVER converges rotation!
    return Math.max(0.4, 34.0 * Math.exp(-0.26 * (n - 1)));
  }

  function syncScene() {
    auxGroup.clear();
    const isEih = st.mount === 'eye_in_hand';
    extCam.visible = !isEih;
    arm.setShowCameraFov(isEih);
    gripBoard.visible = !isEih && (st.step === 'configs' || st.step === 'axxb');
    tableBlock.visible = isEih || st.step === 'tree' || st.step === 'error';
    ghostArm.root.visible = st.step === 'axxb';
    estMarker.visible = st.step === 'error';

    // Set arm joints
    const list = st.degenerate ? transOnlyPoses : calibPoses;
    const poseIdx = st.step === 'axxb' ? (st.sampleCount % list.length) : st.armPoseIdx % calibPoses.length;
    arm.setJoints(list[poseIdx]);
    ghostArm.setJoints(list[0]);

    // Highlight TF frames cleanly
    if (st.step === 'tree') {
      const fMap = {
        'base_link->tool0': ['base_link', 'shoulder_link', 'elbow_link', 'tool0'],
        'tool0->camera_link': ['tool0', 'camera_link'],
        'camera_link->optical': ['camera_link', 'camera_optical_frame'],
        'optical->marker': ['camera_optical_frame'],
      };
      arm.setVisibleFrames(fMap[st.selectedEdge] || ['base_link', 'tool0', 'camera_optical_frame']);
    } else {
      arm.setVisibleFrames(isEih ? ['base_link', 'tool0', 'camera_link', 'camera_optical_frame'] : ['base_link', 'tool0']);
    }

    // In Step 3 (AX=XB), draw motion vector A between Pose 1 TCP and Pose 2 TCP
    if (st.step === 'axxb') {
      const p1 = ghostArm.getTcpWorldPosition();
      const p2 = arm.getTcpWorldPosition();
      if (p1.distanceTo(p2) > 0.01) {
        auxGroup.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([p1, p2]),
            new THREE.LineBasicMaterial({ color: 0xd97706 })
          )
        );
      }
      const c1 = new THREE.Vector3().setFromMatrixPosition(ghostArm.getFrameWorldMatrix('camera_optical_frame'));
      const c2 = new THREE.Vector3().setFromMatrixPosition(arm.getFrameWorldMatrix('camera_optical_frame'));
      for (const cp of [c1, c2]) {
        auxGroup.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([cp, realPos]),
            new THREE.LineBasicMaterial({ color: 0x0071e3, transparent: true, opacity: 0.45 })
          )
        );
      }
    }

    // In Step 4, offset estimated marker
    if (st.step === 'error') {
      estMarker.position.set(realPos.x + st.errX / 1000, realPos.y + st.errY / 1000, realPos.z);
      estMarker.rotation.z = 0.28 + st.errYaw * RAD;
    }

    drawRightCanvas();
  }

  // Clickable TF tree hitboxes on right canvas (Step 1)
  let edgeHitboxes = [];
  diagCanvas.addEventListener('click', (e) => {
    if (st.step !== 'tree') return;
    const rect = diagCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const hit = edgeHitboxes.find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
    if (hit) {
      st.selectedEdge = hit.key;
      syncScene();
    }
  });

  function drawRightCanvas() {
    const { ctx, w, h } = prepCanvas2D(diagCanvas, rightWrap, 390);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    edgeHitboxes = [];
    const pad = 14;

    if (st.step === 'tree') {
      ctx.fillStyle = '#1d1d1f';
      ctx.font = `600 12.5px ${SYS_FONT}`;
      ctx.fillText('TF2 变换树拓扑（点击任意节点高亮 3D 坐标系）', pad, 24);

      const nodes = [
        { key: 'base_link->tool0', y: 46, parent: 'base_link', child: 'tool0', src: '动态 TF · UR5 正运动学 (50 Hz)', col: '#475569' },
        { key: 'tool0->camera_link', y: 122, parent: 'tool0', child: 'camera_link', src: '静态 TF · 手眼标定未知外参 X', col: '#0071e3' },
        { key: 'camera_link->optical', y: 198, parent: 'camera_link', child: 'camera_optical_frame', src: '静态 TF · 光学系固定旋转 (Z朝前)', col: '#d97706' },
        { key: 'optical->marker', y: 274, parent: 'camera_optical_frame', child: 'aruco_marker_frame', src: '动态 TF · aruco_ros PnP 观测', col: '#15803d' },
      ];

      for (const nd of nodes) {
        const active = st.selectedEdge === nd.key;
        const bx = pad, bw = w - pad * 2, bh = 56;
        roundRect(ctx, bx, nd.y, bw, bh, 11);
        ctx.fillStyle = active ? '#0071e312' : '#f8fafc';
        ctx.fill();
        ctx.strokeStyle = active ? '#0071e3' : '#e5e5eb';
        ctx.lineWidth = active ? 1.8 : 1;
        ctx.stroke();

        // Colored source dot
        ctx.fillStyle = nd.col;
        ctx.beginPath(); ctx.arc(bx + 14, nd.y + 20, 4.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#1d1d1f';
        ctx.font = `600 11.5px ${MONO_FONT}`;
        ctx.fillText(`${nd.parent} → ${nd.child}`, bx + 26, nd.y + 24);
        ctx.fillStyle = nd.col;
        ctx.font = `10.5px ${SYS_FONT}`;
        ctx.fillText(nd.src, bx + 26, nd.y + 43);

        edgeHitboxes.push({ key: nd.key, x: bx, y: nd.y, w: bw, h: bh });
      }
      ctx.fillStyle = '#64748b';
      ctx.font = `10.5px ${MONO_FONT}`;
      ctx.fillText('代码中一行查询自动连乘上述 4 条边:', pad, 354);
      ctx.fillStyle = '#0071e3';
      ctx.fillText('lookupTransform("base_link", "aruco_marker_frame")', pad, 372);

      captionBox.textContent =
        '拆解要点（TF2 树）：不要把所有矩阵混在一起。正运动学（灰）、光学系旋转（橙）和 ArUco 视觉观测（绿）都是已知实时发布的，唯一需要手眼标定求解的只是蓝色的静态外参边！';
    } else if (st.step === 'configs') {
      const isEih = st.mount === 'eye_in_hand';
      ctx.fillStyle = '#1d1d1f';
      ctx.font = `600 12.5px ${SYS_FONT}`;
      ctx.fillText(isEih ? '眼在手上（Eye-in-Hand · AGIROS 4.2 仿真）' : '眼在手外（Eye-on-Base · AGIROS 4.1 实体）', pad, 24);

      const rows = isEih
        ? [
            ['相机安装位置', '固连在 UR5 末端夹爪上方，随机械臂运动'],
            ['标定板放置', 'ArUco ID 100 标定板固定在桌面上不动'],
            ['待求手眼外参', 'tool0 → camera_link（^E T_C）'],
            ['抓取矩阵连乘', '^B T_O = ^B T_E(q) · ^E T_C · ^C T_O'],
            ['工程优缺点', '近距离精度高、无手臂遮挡；视野较小'],
          ]
        : [
            ['相机安装位置', '固定在桌面前方外部三脚架，静止不动'],
            ['标定板放置', 'ArUco ID 100 标定板贴在机械臂夹爪上'],
            ['待求手眼外参', 'base_link → camera_link（^B T_C）'],
            ['抓取矩阵连乘', '^B T_O = ^B T_C · ^C T_O（与关节角无关）'],
            ['工程优缺点', '全局视野大；但手臂伸入时易遮挡物块'],
          ];

      let y = 52;
      for (const [k, v] of rows) {
        roundRect(ctx, pad, y, w - pad * 2, 54, 10);
        ctx.fillStyle = '#f8fafc';
        ctx.fill();
        ctx.fillStyle = '#86868b';
        ctx.font = `10.5px ${SYS_FONT}`;
        ctx.fillText(k, pad + 12, y + 20);
        ctx.fillStyle = '#1d1d1f';
        ctx.font = `600 11.5px ${SYS_FONT}`;
        ctx.fillText(v, pad + 12, y + 40);
        y += 62;
      }

      captionBox.textContent = isEih
        ? '眼在手上（AGIROS 4.2）：观察左侧三维场景——切换不同观测位姿时相机跟着手臂动，但通过 TF 连乘算出的桌面物块在 base_link 中的坐标保持恒定！'
        : '眼在手外（AGIROS 4.1）：观察左侧三维场景——相机架在桌外不动，标定时把 ArUco ID 100 标定板贴在夹爪末端随手臂运动采样！';
    } else if (st.step === 'axxb') {
      ctx.fillStyle = '#1d1d1f';
      ctx.font = `600 12.5px ${SYS_FONT}`;
      ctx.fillText('AX = XB 闭环方程与 17 组位姿收敛曲线', pad, 24);

      ctx.fillStyle = '#f5f5f7';
      roundRect(ctx, pad, 38, w - pad * 2, 84, 10);
      ctx.fill();
      ctx.fillStyle = '#d97706';
      ctx.font = `600 11px ${MONO_FONT}`;
      ctx.fillText('A = (^B T_E1)^-1 · ^B T_E2  (橙线：位姿1→位姿2臂运动)', pad + 10, 60);
      ctx.fillStyle = '#0071e3';
      ctx.fillText('B = ^C1 T_O · (^C2 T_O)^-1  (蓝线：相机观测相对运动)', pad + 10, 82);
      ctx.fillStyle = '#1d1d1f';
      ctx.fillText('求解未知固定外参 X = ^E T_C  满足  A · X = X · B', pad + 10, 104);

      // Draw convergence chart 1..17 samples
      const gx = pad, gy = 138, gw = w - pad * 2, gh = 165;
      ctx.fillStyle = '#f8fafc';
      roundRect(ctx, gx, gy, gw, gh, 10);
      ctx.fill();
      ctx.strokeStyle = '#e5e5eb';
      ctx.stroke();

      ctx.fillStyle = '#64748b';
      ctx.font = `10px ${MONO_FONT}`;
      ctx.fillText('外参估计残差 (mm) vs easy_handeye2 采样次数 (1..17)', gx + 10, gy + 18);

      // Reference line 1 mm
      const y1mm = gy + gh - 22 - (1 / 36) * (gh - 48);
      ctx.strokeStyle = '#15803d66';
      ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.moveTo(gx + 10, y1mm); ctx.lineTo(gx + gw - 10, y1mm); ctx.stroke();
      ctx.setLineDash([]);

      // Plot curve up to st.sampleCount
      const col = st.degenerate ? '#dc2626' : '#0071e3';
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let k = 1; k <= st.sampleCount; k++) {
        const px = gx + 18 + ((k - 1) / 16) * (gw - 36);
        const err = sampleErrorMm(k, st.degenerate);
        const py = gy + gh - 22 - (Math.min(35, err) / 36) * (gh - 48);
        if (k === 1) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
      const curErr = sampleErrorMm(st.sampleCount, st.degenerate);
      ctx.fillStyle = col;
      ctx.font = `600 12px ${MONO_FONT}`;
      ctx.fillText(`当前已采集 ${st.sampleCount} / 17 组位姿 · 残差 ${curErr.toFixed(1)} mm`, pad, 328);
      ctx.fillStyle = st.degenerate ? '#dc2626' : '#15803d';
      ctx.font = `11px ${SYS_FONT}`;
      ctx.fillText(
        st.degenerate
          ? '警告：仅做纯平移运动时旋转轴未激励（矩阵退化），无法解出 X 的旋转！'
          : st.sampleCount >= 12
          ? '姿态旋转覆盖充分（俯仰+滚转+偏航），残差收敛至毫米以内。'
          : '请继续点击「采集下一组位姿」，需采集 17 组以上充分旋转姿态。',
        pad, 354
      );

      captionBox.textContent =
        '拆解要点（AX=XB）：图中灰色半透明机械臂为位姿 1、实体臂为位姿 2。至少需要两组旋转轴不平行的运动才能唯一解出 X；这就是 AGIROS 4.1 要求采集 17 组含 RPY 变化的位姿的原因。';
    } else {
      const totErr = Math.hypot(st.errX, st.errY);
      ctx.fillStyle = '#1d1d1f';
      ctx.font = `600 12.5px ${SYS_FONT}`;
      ctx.fillText('easy_handeye2 标定结果 YAML 与误差诊断', pad, 24);

      ctx.fillStyle = totErr > 10 ? '#fef2f2' : '#f0fdf4';
      roundRect(ctx, pad, 40, w - pad * 2, 68, 10);
      ctx.fill();
      ctx.fillStyle = totErr > 10 ? '#dc2626' : '#15803d';
      ctx.font = `600 16px ${MONO_FONT}`;
      ctx.fillText(`综合位置偏移: ${totErr.toFixed(1)} mm  |  Δyaw: ${st.errYaw}°`, pad + 12, 68);
      ctx.font = `11px ${SYS_FONT}`;
      ctx.fillText(
        totErr > 10 ? '红色估计框已明显偏离实体 ArUco 物块，需微调 YAML 或重标' : '估计框与真实物块重合，可直接用于 MoveIt2 抓取',
        pad + 12, 94
      );

      const yamlLines = [
        '# ~/.ros/easy_handeye2/calibrations/eye2hand_camera.yaml',
        'parameters:',
        `  calibration_type: ${st.mount}`,
        `  robot_base_frame: base_link`,
        `  robot_effector_frame: tool0`,
        `  tracking_base_frame: camera_link`,
        'transform:',
        `  translation: { x: ${(0.0 + st.errX / 1000).toFixed(4)}, y: ${(-0.062 + st.errY / 1000).toFixed(4)}, z: 0.0420 }`,
        `  rotation_yaw_err_deg: ${st.errYaw.toFixed(1)}`,
        '',
        '# 发布静态 TF 命令 (AGIROS 4.1.5):',
        'agiros launch easy_handeye2 publish.launch.py name:=eye2hand_camera',
      ];
      ctx.fillStyle = '#f5f5f7';
      roundRect(ctx, pad, 122, w - pad * 2, 248, 10);
      ctx.fill();
      ctx.fillStyle = '#353539';
      ctx.font = `10.5px ${MONO_FONT}`;
      yamlLines.forEach((ln, i) => ctx.fillText(ln, pad + 10, 146 + i * 18));

      captionBox.textContent =
        '拆解要点（误差排查）：在 RViz 中开启真实相机点云与 aruco_marker_frame，如果发现虚拟识别框相对真实物块偏了几厘米，即可对照本图排查是哪一轴外参偏移。';
    }
  }

  function rebuildSubControls() {
    subBar.replaceChildren();
    sliderArea.replaceChildren();

    if (st.step === 'tree') {
      const bMove = el('button', 'ib-pill', '切换机械臂姿态（观察动态 TF 实时更新）');
      bMove.type = 'button';
      bMove.onclick = () => { st.armPoseIdx = (st.armPoseIdx + 1) % calibPoses.length; syncScene(); };
      subBar.append(bMove);
    } else if (st.step === 'configs') {
      const b1 = el('button', st.mount === 'eye_in_hand' ? 'ib-pill active' : 'ib-pill', '眼在手上 (Eye-in-Hand · 4.2)');
      const b2 = el('button', st.mount === 'eye_on_base' ? 'ib-pill active' : 'ib-pill', '眼在手外 (Eye-on-Base · 4.1)');
      const b3 = el('button', 'ib-pill', '移动机械臂验证坐标不变性');
      [b1, b2, b3].forEach((b) => (b.type = 'button'));
      b1.onclick = () => { st.mount = 'eye_in_hand'; b1.classList.add('active'); b2.classList.remove('active'); syncScene(); };
      b2.onclick = () => { st.mount = 'eye_on_base'; b2.classList.add('active'); b1.classList.remove('active'); syncScene(); };
      b3.onclick = () => { st.armPoseIdx = (st.armPoseIdx + 1) % calibPoses.length; syncScene(); };
      subBar.append(b1, b2, b3);
    } else if (st.step === 'axxb') {
      const bTake = el('button', 'ib-pill active', '采集下一组位姿 (Take Sample)');
      const bAll = el('button', 'ib-pill', '一键完成 17 组充分旋转采样');
      const bDeg = el('button', st.degenerate ? 'ib-pill active' : 'ib-pill', '对比：仅平移不旋转（退化失效）');
      [bTake, bAll, bDeg].forEach((b) => (b.type = 'button'));
      bTake.onclick = () => { st.sampleCount = Math.min(17, st.sampleCount + 1); syncScene(); };
      bAll.onclick = () => { st.degenerate = false; st.sampleCount = 17; bDeg.classList.remove('active'); syncScene(); };
      bDeg.onclick = () => { st.degenerate = !st.degenerate; st.sampleCount = Math.max(5, st.sampleCount); bDeg.classList.toggle('active', st.degenerate); syncScene(); };
      subBar.append(bTake, bAll, bDeg);
    } else {
      const bZero = el('button', 'ib-pill active', '归零外参误差（标定完成）');
      const bErr = el('button', 'ib-pill', '注入 +30mm / +10° 偏差');
      [bZero, bErr].forEach((b) => (b.type = 'button'));
      const setE = (x, y, yw) => {
        st.errX = x; st.errY = y; st.errYaw = yw;
        sx.input.value = String(x); sx.val.textContent = sx.fmt(x);
        sy.input.value = String(y); sy.val.textContent = sy.fmt(y);
        syaw.input.value = String(yw); syaw.val.textContent = syaw.fmt(yw);
        syncScene();
      };
      bZero.onclick = () => setE(0, 0, 0);
      bErr.onclick = () => setE(30, -20, 10);
      subBar.append(bZero, bErr);
      sliderArea.append(sx.row, sy.row, syaw.row);
    }
  }

  for (const [key, label] of stepDefs) {
    const b = el('button', key === st.step ? 'ib-pill active' : 'ib-pill', label);
    b.type = 'button';
    b.onclick = () => {
      st.step = key;
      Object.entries(stepBtns).forEach(([k, btn]) => btn.classList.toggle('active', k === key));
      rebuildSubControls();
      syncScene();
    };
    stepBtns[key] = b;
    stepBar.append(b);
  }

  wrap.append(stepBar, subBar, bodyGrid, captionBox, sliderArea);
  container.append(wrap);
  rebuildSubControls();
  syncScene();

  const ro = new ResizeObserver(drawRightCanvas);
  ro.observe(rightWrap);

  let raf = 0;
  const loop = () => {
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
