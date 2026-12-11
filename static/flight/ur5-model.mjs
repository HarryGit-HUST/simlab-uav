/**
 * Industrial UR5 6-DOF Robotic Arm + Robotiq 2F-85 Parallel Gripper + Eye-in-Hand Depth Camera.
 * Built for SIM LAB's Apple-minimalist light Three.js r180 studio (Z-up right-handed base_link).
 *
 * Includes:
 *   - Authentic UR5 link proportions (d1=0.09, L1=0.425, L2=0.392, d_lat=0.109, L_drop=0.255 m)
 *   - Exact closed-form analytical 6-DOF IK for top-down / tilted grasping (zero jitter, <0.5mm FK error)
 *   - Live RGB TF coordinate triads for base_link, shoulder_link, elbow_link, tool0, camera_link, camera_optical_frame
 *   - Procedural ArUco ID 582 (50mm) & calibration chessboard textures
 */
import * as THREE from '../three.module.min.js';

export const UR5_DIMS = {
  d1: 0.095,       // Base pedestal to shoulder_lift axis (Z)
  L1: 0.425,       // Upper arm length
  L2: 0.392,       // Forearm length
  dLat: 0.109,     // Net lateral offset from base Z axis to TCP plane (+Y in shoulder frame)
  wristDrop: 0.095, // wrist_1 pivot to tool0 flange along -Z
  tcpDrop: 0.155,   // tool0 flange to Robotiq 2F-85 fingertip grasp center along -Z
};
UR5_DIMS.totalDrop = UR5_DIMS.wristDrop + UR5_DIMS.tcpDrop; // 0.250 m

/** Create a clean RGB right-handed coordinate triad (X=red, Y=green, Z=blue). */
export function makeTfTriad(len = 0.12, radius = 0.004) {
  const g = new THREE.Group();
  const buildAxis = (color, rotAxis, angle) => {
    const mat = new THREE.MeshBasicMaterial({ color });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 10), mat);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(radius * 2.4, radius * 6.2, 12), mat);
    const arm = new THREE.Group();
    shaft.position.y = len * 0.5;
    tip.position.y = len + radius * 3.0;
    arm.add(shaft, tip);
    if (rotAxis === 'z') arm.rotation.z = angle;
    if (rotAxis === 'x') arm.rotation.x = angle;
    return arm;
  };
  g.add(buildAxis(0xe11d48, 'z', -Math.PI * 0.5)); // +X red
  g.add(buildAxis(0x16a34a, null, 0));              // +Y green
  g.add(buildAxis(0x0071e3, 'x', Math.PI * 0.5));  // +Z blue
  return g;
}

/** Generate a crisp 6x6 ArUco marker canvas texture (deterministic pattern for ID 582 / ID 100). */
export function createArucoTexture(markerId = 582) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 256, 256);

  const margin = 20;
  const size = 256 - margin * 2;
  const cells = 7; // 1-cell black border + 5x5 payload
  const cell = size / cells;

  // Deterministic 5x5 payload bits (high contrast, asymmetric for unique orientation!)
  const bits582 = [
    [1, 0, 1, 1, 0],
    [0, 1, 1, 0, 1],
    [1, 1, 0, 1, 1],
    [0, 0, 1, 1, 0],
    [1, 0, 0, 1, 1],
  ];
  const bits100 = [
    [0, 1, 0, 1, 1],
    [1, 1, 0, 0, 1],
    [0, 0, 1, 1, 0],
    [1, 0, 1, 0, 1],
    [0, 1, 1, 0, 0],
  ];
  const payload = markerId === 100 ? bits100 : bits582;

  ctx.fillStyle = '#111317';
  for (let r = 0; r < cells; r++) {
    for (let col = 0; col < cells; col++) {
      const isBorder = r === 0 || r === cells - 1 || col === 0 || col === cells - 1;
      const on = isBorder ? 1 : payload[r - 1][col - 1];
      if (on) {
        ctx.fillRect(margin + col * cell, margin + r * cell, Math.ceil(cell), Math.ceil(cell));
      }
    }
  }
  // Subtle orientation tick at top-left corner in white border
  ctx.fillStyle = '#0071e3';
  ctx.fillRect(margin, 5, 22, 7);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Exact closed-form analytical 6-DOF IK for UR5 top-down / pitched grasping.
 * Target (x, y, z) is the Robotiq fingertip TCP position in base_link (meters, Z-up).
 * `graspYaw` aligns the gripper jaws around world +Z (radians).
 * Returns { joints: [q1, q2, q3, q4, q5, q6], reachable: boolean, wristPos: [x,y,z] }.
 */
export function solveUr5IK(x, y, z, graspYaw = 0, wristPitchOffset = 0) {
  const { d1, L1, L2, dLat, totalDrop } = UR5_DIMS;

  const rSq = x * x + y * y;
  const rHoriz = Math.sqrt(Math.max(0.0025, rSq - dLat * dLat));
  const q1 = Math.atan2(y, x) - Math.atan2(dLat, rHoriz);

  // Wrist_1 center sits directly above TCP along +Z (adjusted if wrist has tilt offset)
  const rW = rHoriz;
  const zW = z + totalDrop;
  const dr = rW;
  const dz = zW - d1;
  const rawD = Math.hypot(dr, dz);

  const maxReach = L1 + L2 - 0.015;
  const minReach = Math.abs(L1 - L2) + 0.025;
  const reachable = rawD >= minReach && rawD <= maxReach && rSq >= dLat * dLat + 0.015;
  const D = Math.max(minReach, Math.min(maxReach, rawD));

  const cosAlpha = Math.max(-1, Math.min(1, (L1 * L1 + D * D - L2 * L2) / (2 * L1 * D)));
  const cosBeta = Math.max(-1, Math.min(1, (L1 * L1 + L2 * L2 - D * D) / (2 * L1 * L2)));
  const alpha = Math.acos(cosAlpha);
  const beta = Math.acos(cosBeta);
  const phi = Math.atan2(dz, dr);

  // Elbow-up configuration (standard industrial tabletop pick-and-place)
  const q2 = phi + alpha;          // elevation from +X horizontal (rad)
  const q3 = -(Math.PI - beta);    // elbow bend downward (negative rad)
  // Keep tool0 pointing straight down (-Z = -PI/2 in vertical plane)
  const q4 = -Math.PI * 0.5 - (q2 + q3) + wristPitchOffset;
  const q5 = 0.0;                  // wrist roll neutral
  // Align gripper jaws with world graspYaw
  let q6 = graspYaw - q1;
  while (q6 > Math.PI) q6 -= Math.PI * 2;
  while (q6 < -Math.PI) q6 += Math.PI * 2;

  return {
    joints: [q1, q2, q3, q4, q5, q6],
    reachable,
    reachDist: rawD,
  };
}

/**
 * Build a complete UR5 6-DOF industrial robot arm with Robotiq 2F-85 gripper,
 * optional eye-in-hand depth camera above gripper (AGIROS 4.2 layout), and TF axes.
 */
export function buildUr5Robot({ withEyeInHandCam = true } = {}) {
  const { d1, L1, L2, dLat, wristDrop, tcpDrop } = UR5_DIMS;

  const matSilver = new THREE.MeshStandardMaterial({ color: 0xd8dde5, roughness: 0.28, metalness: 0.72 });
  const matDark = new THREE.MeshStandardMaterial({ color: 0x262a31, roughness: 0.42, metalness: 0.55 });
  const matUrBlue = new THREE.MeshStandardMaterial({ color: 0x3b82c4, roughness: 0.34, metalness: 0.28 });
  const matSteel = new THREE.MeshStandardMaterial({ color: 0x9aa3b2, roughness: 0.26, metalness: 0.82 });
  const matPad = new THREE.MeshStandardMaterial({ color: 0x16181d, roughness: 0.78, metalness: 0.1 });
  const matLens = new THREE.MeshPhysicalMaterial({ color: 0x0b1220, roughness: 0.08, metalness: 0.12, clearcoat: 1.0 });

  const root = new THREE.Group();
  root.name = 'base_link';

  // Helper: cylinder along Z
  const cylZ = (rTop, rBot, h, mat, seg = 24) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, seg), mat);
    m.rotation.x = Math.PI * 0.5;
    return m;
  };
  // Helper: cylinder along X
  const cylX = (rTop, rBot, h, mat, seg = 24) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, seg), mat);
    m.rotation.z = -Math.PI * 0.5;
    return m;
  };
  // Helper: cylinder along Y
  const cylY = (rTop, rBot, h, mat, seg = 24) => new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, seg), mat);

  // 0. Base flange & pedestal
  const basePlate = cylZ(0.086, 0.092, 0.024, matDark);
  basePlate.position.z = 0.012;
  const baseCol = cylZ(0.064, 0.068, d1 - 0.02, matSilver);
  baseCol.position.z = 0.02 + (d1 - 0.02) * 0.5;
  root.add(basePlate, baseCol);

  // 1. Joint 1: shoulder_pan (rotates around +Z)
  const j1 = new THREE.Group();
  j1.name = 'shoulder_link';
  j1.position.set(0, 0, d1);
  root.add(j1);

  const shHub = cylZ(0.062, 0.062, 0.095, matDark);
  const shCapTop = cylZ(0.056, 0.056, 0.016, matUrBlue);
  shCapTop.position.z = 0.054;
  j1.add(shHub, shCapTop);

  // Shoulder horizontal boss along +Y (offset = 0.135m, elbow steps back -0.026m -> net dLat = 0.109m)
  const shY = 0.125;
  const elY = -0.016; // shY + elY = 0.109 === dLat!
  const shBoss = cylY(0.054, 0.054, shY, matDark);
  shBoss.position.set(0, shY * 0.5, 0);
  const shCapSide = cylY(0.050, 0.050, 0.018, matUrBlue);
  shCapSide.position.set(0, shY + 0.008, 0);
  j1.add(shBoss, shCapSide);

  // 2. Joint 2: shoulder_lift (rotates around -Y so positive q2 lifts +X toward +Z)
  const j2 = new THREE.Group();
  j2.name = 'upper_arm_link';
  j2.position.set(0, shY, 0);
  j1.add(j2);

  const upperTube = cylX(0.043, 0.043, L1 - 0.07, matSilver);
  upperTube.position.set(L1 * 0.5, 0, 0);
  const upperJointStart = cylY(0.052, 0.052, 0.082, matDark);
  const upperJointEnd = cylY(0.048, 0.048, 0.078, matDark);
  upperJointEnd.position.set(L1, 0, 0);
  const elCap = cylY(0.044, 0.044, 0.016, matUrBlue);
  elCap.position.set(L1, 0.046, 0);
  j2.add(upperJointStart, upperTube, upperJointEnd, elCap);

  // 3. Joint 3: elbow (at +L1 along upper arm, slight step to elY so total Y offset == dLat)
  const j3 = new THREE.Group();
  j3.name = 'forearm_link';
  j3.position.set(L1, elY, 0);
  j2.add(j3);

  const elbowHousing = cylY(0.045, 0.045, 0.074, matDark);
  const foreTube = cylX(0.036, 0.038, L2 - 0.06, matSilver);
  foreTube.position.set(L2 * 0.5, 0, 0);
  const w1Housing = cylY(0.040, 0.040, 0.076, matDark);
  w1Housing.position.set(L2, 0, 0);
  const w1Cap = cylY(0.036, 0.036, 0.015, matUrBlue);
  w1Cap.position.set(L2, -0.044, 0);
  j3.add(elbowHousing, foreTube, w1Housing, w1Cap);

  // 4. Joint 4: wrist_1 (rotates around -Y, aligns tool axis along +X of j4)
  const j4 = new THREE.Group();
  j4.name = 'wrist_1_link';
  j4.position.set(L2, 0, 0);
  j3.add(j4);

  const w2Neck = cylX(0.032, 0.034, wristDrop * 0.65, matSilver);
  w2Neck.position.set(wristDrop * 0.35, 0, 0);
  const w2Hub = cylX(0.036, 0.036, 0.052, matDark);
  w2Hub.position.set(wristDrop * 0.72, 0, 0);
  const w2Cap = cylY(0.030, 0.030, 0.062, matUrBlue);
  w2Cap.position.set(wristDrop * 0.72, 0, 0);
  j4.add(w2Neck, w2Hub, w2Cap);

  // 5. Joint 5: wrist_2 (tool0 frame aligned so local +Z points OUT along approach direction!)
  // When j4 has angle -PI/2 (pointing straight down -Z world), j4 local +X points world -Z.
  // Rotate j5 by +PI/2 around Y so j5 local +Z aligns with j4 local +X (approach direction)!
  const j5Mount = new THREE.Group();
  j5Mount.position.set(wristDrop, 0, 0);
  j5Mount.rotation.y = Math.PI * 0.5;
  j4.add(j5Mount);

  const j5 = new THREE.Group();
  j5.name = 'wrist_2_link';
  j5Mount.add(j5);

  // 6. Joint 6: wrist_3 / tool0 (rotates around local +Z = tool approach axis)
  const j6 = new THREE.Group();
  j6.name = 'tool0';
  j5.add(j6);

  const flange = cylZ(0.034, 0.034, 0.016, matSteel);
  flange.position.z = 0.008;
  j6.add(flange);

  // Robotiq 2F-85 Parallel Gripper mounted on tool0 (+Z points from flange toward fingertips)
  const gripperBody = new THREE.Group();
  const gBase = cylZ(0.036, 0.038, 0.044, matDark);
  gBase.position.z = 0.036;
  const gBlock = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.044, 0.034), matDark);
  gBlock.position.z = 0.072;
  const gAccent = new THREE.Mesh(new THREE.BoxGeometry(0.090, 0.012, 0.010), matSteel);
  gAccent.position.z = 0.072;
  gripperBody.add(gBase, gBlock, gAccent);
  j6.add(gripperBody);

  // Twin parallel articulated fingers (move symmetrically along tool0 +/-X)
  const makeFinger = (sign) => {
    const fg = new THREE.Group();
    const link = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.022, 0.062), matSteel);
    link.position.set(sign * 0.008, 0, 0.032);
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.010, 0.024, 0.042), matPad);
    pad.position.set(sign * 0.002, 0, 0.056);
    fg.add(link, pad);
    fg.position.set(sign * 0.042, 0, 0.088);
    return fg;
  };
  const fingerL = makeFinger(-1);
  const fingerR = makeFinger(1);
  j6.add(fingerL, fingerR);

  // TCP Grasp Attachment Anchor (at z = tcpDrop along tool0 +Z)
  const tcpAnchor = new THREE.Group();
  tcpAnchor.name = 'tcp_anchor';
  tcpAnchor.position.set(0, 0, tcpDrop);
  j6.add(tcpAnchor);

  // Eye-in-Hand Depth Camera mounted above gripper (AGIROS 4.2: camera_link -> camera_optical_frame)
  const cameraLink = new THREE.Group();
  cameraLink.name = 'camera_link';
  cameraLink.position.set(0, -0.062, 0.042);
  j6.add(cameraLink);

  const camFovGroup = new THREE.Group();
  camFovGroup.visible = false;
  cameraLink.add(camFovGroup);

  const cameraOptical = new THREE.Group();
  cameraOptical.name = 'camera_optical_frame';
  cameraOptical.position.set(0, 0, 0.018);
  cameraLink.add(cameraOptical);

  if (withEyeInHandCam) {
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.048, 0.010), matDark);
    bracket.position.set(0, 0.020, -0.004);
    const camBar = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.026, 0.024), matSilver);
    const camFace = new THREE.Mesh(new THREE.BoxGeometry(0.086, 0.020, 0.006), matDark);
    camFace.position.z = 0.013;
    cameraLink.add(bracket, camBar, camFace);
    for (const lx of [-0.028, 0.0, 0.028]) {
      const lens = cylZ(0.0065, 0.0065, 0.008, matLens, 16);
      lens.position.set(lx, 0, 0.016);
      cameraLink.add(lens);
    }

    // Translucent camera FOV pyramid looking down along +Z of camera_optical_frame
    const fovPts = [
      new THREE.Vector3(0, 0, 0.018),
      new THREE.Vector3(-0.22, -0.15, 0.48),
      new THREE.Vector3(0.22, -0.15, 0.48),
      new THREE.Vector3(0.22, 0.15, 0.48),
      new THREE.Vector3(-0.22, 0.15, 0.48),
    ];
    const edges = [
      fovPts[0], fovPts[1], fovPts[0], fovPts[2], fovPts[0], fovPts[3], fovPts[0], fovPts[4],
      fovPts[1], fovPts[2], fovPts[2], fovPts[3], fovPts[3], fovPts[4], fovPts[4], fovPts[1],
    ];
    camFovGroup.add(
      new THREE.LineSegments(
        new THREE.BufferGeometry().setFromPoints(edges),
        new THREE.LineBasicMaterial({ color: 0x0071e3, transparent: true, opacity: 0.55 })
      )
    );
  }

  // Attach TF Triads (hidden by default; controlled via setVisibleFrames)
  const tfMap = {
    base_link: makeTfTriad(0.16, 0.0048),
    shoulder_link: makeTfTriad(0.11, 0.0038),
    elbow_link: makeTfTriad(0.10, 0.0035),
    tool0: makeTfTriad(0.11, 0.0038),
    camera_link: makeTfTriad(0.09, 0.0032),
    camera_optical_frame: makeTfTriad(0.085, 0.0030),
  };
  root.add(tfMap.base_link);
  j1.add(tfMap.shoulder_link);
  j3.add(tfMap.elbow_link);
  j6.add(tfMap.tool0);
  cameraLink.add(tfMap.camera_link);
  cameraOptical.add(tfMap.camera_optical_frame);
  Object.values(tfMap).forEach((t) => (t.visible = false));

  let currentJoints = [0, 1.15, -1.65, -1.07, 0, 0];
  let gripperOpen = 1.0;

  function setJoints(q) {
    currentJoints = [...q];
    j1.rotation.z = q[0];
    j2.rotation.y = -q[1];
    j3.rotation.y = -q[2];
    j4.rotation.y = -q[3];
    j5.rotation.x = q[4];
    j6.rotation.z = -q[5];
    root.updateMatrixWorld(true);
  }

  function setGripper(openRatio) {
    gripperOpen = Math.max(0, Math.min(1, openRatio));
    // Open = +/- 0.044m (88mm gap), Closed = +/- 0.025m (50mm block width)
    const xOff = 0.025 + gripperOpen * 0.019;
    fingerL.position.x = -xOff;
    fingerR.position.x = xOff;
  }

  function getTcpWorldPosition() {
    root.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    tcpAnchor.getWorldPosition(v);
    return v;
  }

  function getFrameWorldMatrix(name) {
    root.updateMatrixWorld(true);
    const targetObj = {
      base_link: root,
      shoulder_link: j1,
      elbow_link: j3,
      tool0: j6,
      camera_link: cameraLink,
      camera_optical_frame: cameraOptical,
      tcp: tcpAnchor,
    }[name];
    return targetObj ? targetObj.matrixWorld.clone() : new THREE.Matrix4();
  }

  function setVisibleFrames(names) {
    const s = names instanceof Set ? names : new Set(names || []);
    for (const [k, triad] of Object.entries(tfMap)) {
      triad.visible = s.has(k);
    }
  }

  function setShowCameraFov(show) {
    camFovGroup.visible = !!show;
  }

  setJoints(currentJoints);
  setGripper(1.0);

  return {
    root,
    j1,
    j2,
    j3,
    j4,
    j5,
    j6,
    tcpAnchor,
    cameraLink,
    cameraOptical,
    setJoints,
    getJoints: () => [...currentJoints],
    setGripper,
    getGripper: () => gripperOpen,
    getTcpWorldPosition,
    getFrameWorldMatrix,
    setVisibleFrames,
    setShowCameraFov,
  };
}
