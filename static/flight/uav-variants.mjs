/**
 * Parameterized 4-variant AirHUST UAV 3D builder + dynamic/static TF axes & sensor FOV overlays.
 * Built cleanly on top of quadrotor-model.mjs so existing flight/interactive modules stay 100% compatible.
 */
import * as THREE from '../three.module.min.js';
import { buildQuadrotor } from './quadrotor-model.mjs';

const VARIANT_SCALES = {
  x500: 1.0,
  p450: 0.92,
  'magpie-360': 0.82,
  'aethereal-330': 0.74,
};

function makeAxisTriad(len = 0.22, radius = 0.0065) {
  const g = new THREE.Group();
  const makeArm = (color, rotAxis, rotAngle, offset) => {
    const mat = new THREE.MeshBasicMaterial({ color });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 10), mat);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(radius * 2.5, radius * 6.5, 12), mat);
    const holder = new THREE.Group();
    shaft.position.y = len * 0.5;
    tip.position.y = len + radius * 3.0;
    holder.add(shaft, tip);
    if (rotAxis === 'z') holder.rotation.z = rotAngle;
    if (rotAxis === 'x') holder.rotation.x = rotAngle;
    if (offset) holder.position.copy(offset);
    return holder;
  };
  // Three.js quadrotor local: +Y is Forward (ROS +X), +X is Right (ROS -Y), +Z is Up (ROS +Z)
  // Draw ROS FLU axes: Red = +X (Forward -> local +Y), Green = +Y (Left -> local -X), Blue = +Z (Up -> local +Z)
  g.add(makeArm(0xe11d48, null, 0));                   // Red: +X forward (local +Y)
  g.add(makeArm(0x16a34a, 'z', Math.PI * 0.5));        // Green: +Y left (local -X)
  g.add(makeArm(0x0071e3, 'x', Math.PI * 0.5));        // Blue: +Z up (local +Z)
  return g;
}

export function buildUavVariant(variantId = 'x500', { baseScale = 0.85, withVectors = false } = {}) {
  const id = VARIANT_SCALES[variantId] ? variantId : 'x500';
  const scale = baseScale * VARIANT_SCALES[id];
  const quad = buildQuadrotor({ scale, withVectors });
  const { root, parts } = quad;

  const extraParts = {};
  const extraMeshes = {};
  const sensorOverlay = new THREE.Group();
  sensorOverlay.visible = false;
  root.add(sensorOverlay);

  const matDark = new THREE.MeshStandardMaterial({ color: 0x1e2228, roughness: 0.36, metalness: 0.72 });
  const matAlum = new THREE.MeshStandardMaterial({ color: 0xcfd6e0, roughness: 0.25, metalness: 0.84 });
  const matBlue = new THREE.MeshStandardMaterial({ color: 0x0071e3, roughness: 0.32, metalness: 0.25 });
  const matLens = new THREE.MeshPhysicalMaterial({ color: 0x0f172a, roughness: 0.08, metalness: 0.1, clearcoat: 1.0 });
  const matBoard = new THREE.MeshStandardMaterial({ color: 0x166534, roughness: 0.45, metalness: 0.25 });
  const matFov = new THREE.MeshBasicMaterial({ color: 0x0071e3, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false });
  const matFovEdge = new THREE.LineBasicMaterial({ color: 0x0071e3, transparent: true, opacity: 0.48 });

  function addExtraPart(key, explodeOffset) {
    const g = new THREE.Group();
    g.name = 'part_' + key;
    g.userData.explodeOffset = explodeOffset.clone();
    root.add(g);
    extraParts[key] = g;
    parts[key] = g;
    extraMeshes[key] = [];
    return g;
  }

  // Non-X500 models replace the tall GPS mast with onboard computer + LiDAR/Camera payloads
  if (id !== 'x500' && parts.gps) {
    parts.gps.visible = false;
  }

  if (id === 'p450') {
    // Companion board
    const comp = addExtraPart('companion', new THREE.Vector3(0, -0.14, 0.28));
    const pcb = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.135, 0.018), matBoard);
    pcb.position.set(0, -0.02, 0.085);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.095, 0.016), matAlum);
    fin.position.set(0, -0.02, 0.102);
    comp.add(pcb, fin);

    // Top 2D RPLiDAR spinning turret
    const lidar = addExtraPart('lidar', new THREE.Vector3(0, 0, 0.56));
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.062, 0.024, 24), matDark);
    base.rotation.x = Math.PI / 2;
    base.position.set(0, 0, 0.145);
    const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.050, 0.036, 28), matDark);
    turret.rotation.x = Math.PI / 2;
    turret.position.set(0, 0, 0.174);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0505, 0.0505, 0.012, 28), matBlue);
    band.rotation.x = Math.PI / 2;
    band.position.set(0, 0, 0.174);
    lidar.add(base, turret, band);

    // Downward camera pod
    const cam = addExtraPart('camera', new THREE.Vector3(0, 0.30, -0.22));
    const pod = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.056, 0.032), matDark);
    pod.position.set(0, 0.105, -0.065);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.020, 0.014, 20), matLens);
    lens.rotation.x = Math.PI / 2;
    lens.position.set(0, 0.105, -0.085);
    cam.add(pod, lens);

    // Sensor FOV overlay: 360 deg horizontal scan ring + downward frustum
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.18, 1.35, 64), matFov);
    ring.position.set(0, 0, 0.174);
    sensorOverlay.add(ring);
    const downCone = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.72, 24, 1, true), matFov);
    downCone.rotation.x = Math.PI / 2;
    downCone.position.set(0, 0.105, -0.45);
    sensorOverlay.add(downCone);
  } else if (id === 'magpie-360') {
    // Jetson Orin NX aluminum heatsink unit
    const comp = addExtraPart('companion', new THREE.Vector3(0, -0.18, 0.26));
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.128, 0.032), matAlum);
    body.position.set(0, -0.02, 0.095);
    comp.add(body);
    for (let i = -3; i <= 3; i++) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.122, 0.012), matDark);
      rib.position.set(i * 0.014, -0.02, 0.115);
      comp.add(rib);
    }

    // Livox MID-360 conical dome LiDAR
    const lidar = addExtraPart('lidar', new THREE.Vector3(0, 0.08, 0.56));
    const mount = new THREE.Mesh(new THREE.BoxGeometry(0.086, 0.086, 0.022), matAlum);
    mount.position.set(0, 0.055, 0.135);
    const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.048, 0.062, 32), matDark);
    dome.rotation.x = Math.PI / 2;
    dome.position.set(0, 0.055, 0.176);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.034, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.5), matLens);
    cap.rotation.x = Math.PI / 2;
    cap.position.set(0, 0.055, 0.205);
    lidar.add(mount, dome, cap);

    // Front global-shutter camera
    const cam = addExtraPart('camera', new THREE.Vector3(0, 0.44, 0.04));
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.042, 0.042), matDark);
    housing.position.set(0, 0.195, 0.032);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.022, 20), matLens);
    lens.position.set(0, 0.222, 0.032);
    cam.add(housing, lens);

    // Sensor FOV overlay: MID-360 3D flared cone + front camera frustum
    const lidarCone = new THREE.Mesh(new THREE.ConeGeometry(1.15, 0.85, 48, 1, true), matFov);
    lidarCone.rotation.x = -Math.PI / 2;
    lidarCone.position.set(0, 0.055, 0.58);
    sensorOverlay.add(lidarCone);
    const camCone = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.05, 4, 1, true), matFov);
    camCone.rotation.z = Math.PI;
    camCone.rotation.y = Math.PI / 4;
    camCone.position.set(0, 0.74, 0.032);
    sensorOverlay.add(camCone);
  } else if (id === 'aethereal-330') {
    // Compact compute module
    const comp = addExtraPart('companion', new THREE.Vector3(0, -0.14, 0.26));
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.105, 0.022), matBoard);
    plate.position.set(0, -0.015, 0.088);
    const shield = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.078, 0.012), matAlum);
    shield.position.set(0, -0.015, 0.104);
    comp.add(plate, shield);

    // RealSense D435i stereo depth camera bar at nose
    const cam = addExtraPart('camera', new THREE.Vector3(0, 0.48, 0.05));
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.118, 0.036, 0.034), matAlum);
    bar.position.set(0, 0.195, 0.028);
    const face = new THREE.Mesh(new THREE.BoxGeometry(0.110, 0.008, 0.026), matDark);
    face.position.set(0, 0.214, 0.028);
    cam.add(bar, face);
    for (const lx of [-0.036, 0.0, 0.036]) {
      const l = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.010, 16), matLens);
      l.position.set(lx, 0.218, 0.028);
      cam.add(l);
    }

    // D435i 87-deg stereo frustum
    const pts = [
      new THREE.Vector3(0, 0.22, 0.028),
      new THREE.Vector3(-0.78, 1.28, 0.42),
      new THREE.Vector3(0.78, 1.28, 0.42),
      new THREE.Vector3(0.78, 1.28, -0.36),
      new THREE.Vector3(-0.78, 1.28, -0.36),
    ];
    const edgePts = [
      pts[0], pts[1], pts[0], pts[2], pts[0], pts[3], pts[0], pts[4],
      pts[1], pts[2], pts[2], pts[3], pts[3], pts[4], pts[4], pts[1],
    ];
    sensorOverlay.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(edgePts), matFovEdge));
  }

  // Register extra part meshes for raycast picking & ghost highlighting
  for (const [key, group] of Object.entries(extraParts)) {
    group.traverse((obj) => {
      if (obj.isMesh) {
        obj.userData.partKey = key;
        obj.material = obj.material.clone();
        obj.userData.baseOpacity = obj.material.opacity;
        obj.userData.baseTransparent = obj.material.transparent;
        extraMeshes[key].push(obj);
      }
    });
  }

  // Attach TF frame axes (all hidden by default; toggled via setVisibleFrames)
  const tfGroup = new THREE.Group();
  root.add(tfGroup);
  const tfAxes = {};
  const frameDefs = [
    ['base_link', [0, 0, 0], 0.34],
    ['imu_link', [0, 0, 0.045], 0.20],
    ['gps_link', [0, -0.05, 0.20], 0.18],
    ['lidar_link', [0, id === 'magpie-360' ? 0.055 : 0, 0.18], 0.24],
    ['camera_link', [0, id === 'p450' ? 0.105 : 0.20, id === 'p450' ? -0.07 : 0.03], 0.20],
    ['camera_optical_frame', [0, id === 'p450' ? 0.105 : 0.22, id === 'p450' ? -0.085 : 0.03], 0.18],
    ['rotor_0', [0.25, 0.25, 0.06], 0.15],
    ['rotor_1', [-0.25, -0.25, 0.06], 0.15],
    ['rotor_2', [-0.25, 0.25, 0.06], 0.15],
    ['rotor_3', [0.25, -0.25, 0.06], 0.15],
  ];
  for (const [name, pos, len] of frameDefs) {
    const triad = makeAxisTriad(len);
    triad.position.set(pos[0], pos[1], pos[2]);
    triad.visible = false;
    tfGroup.add(triad);
    tfAxes[name] = triad;
  }

  function setExplode(t) {
    const k = Math.max(0, Math.min(1, t));
    quad.setExplode(k);
    for (const g of Object.values(extraParts)) {
      g.position.copy(g.userData.explodeOffset).multiplyScalar(k);
    }
  }

  function setHighlight(activeKey) {
    quad.setHighlight(activeKey);
    for (const [key, meshes] of Object.entries(extraMeshes)) {
      const dim = activeKey !== null && key !== activeKey;
      for (const mesh of meshes) {
        mesh.material.transparent = dim ? true : mesh.userData.baseTransparent;
        mesh.material.opacity = dim ? 0.16 : mesh.userData.baseOpacity;
        mesh.material.depthWrite = !dim;
      }
    }
  }

  function setShowSensors(show) {
    sensorOverlay.visible = !!show;
  }

  function setVisibleFrames(names) {
    const set = names instanceof Set ? names : new Set(names || []);
    for (const [k, triad] of Object.entries(tfAxes)) {
      triad.visible = set.has(k);
    }
  }

  return {
    root,
    parts,
    setExplode,
    setHighlight,
    setRotorSpeeds: quad.setRotorSpeeds,
    getPartCenter: quad.getPartCenter,
    setShowSensors,
    setVisibleFrames,
  };
}
