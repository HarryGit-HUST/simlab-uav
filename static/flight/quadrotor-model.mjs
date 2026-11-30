/**
 * High-precision procedural PBR quadrotor assembly for SIM LAB (Three.js r180).
 * Shared between the Chapter 1 hardware/motion interactive block, Chapter 2
 * coordinate/control interactive block, and the live PX4 simulation stage.
 *
 * Local coordinate convention of the returned root group (Three.js right-handed):
 *   +Y = Nose / Forward (maps to North when yaw = 0 in Three.js Z-up stage)
 *   +X = Right / Starboard (maps to East)
 *   +Z = Up
 */
import * as THREE from '../three.module.min.js';

export const PART_SPECS = [
  {
    key: 'gps',
    name: 'GPS 与磁力计模块',
    role: '定位与航向基准',
    desc: '通过碳纤维立杆支高以远离电调大电流产生的磁场干扰，为飞控提供全局位置与磁北航向参考。',
  },
  {
    key: 'fc',
    name: 'PX4 飞控核心板（IMU / 气压计）',
    role: '感知姿态与实时闭环计算',
    desc: '通过减震球安装在机架中心，内置高频陀螺仪、加速度计与气压计，每秒数百次估计机体姿态并解算四个电机的控制量。',
  },
  {
    key: 'esc',
    name: '四合一电调板（4-in-1 ESC）',
    role: '功率放大与三相逆变驱动',
    desc: '把飞控输出的微弱控制信号转换为大电流三相交变驱动，精确控制四只无刷电机的瞬时转速。',
  },
  {
    key: 'motors',
    name: '无刷外转子电机 × 4',
    role: '电能转机械扭矩',
    desc: '内部为紫铜定子绕组、外部为带永磁钢的转子外壳，响应极快，四只电机转速差直接决定整机姿态变化。',
  },
  {
    key: 'props',
    name: '正反螺旋桨（CW / CCW）',
    role: '产生升力与抵消反扭矩',
    desc: '相邻两桨旋转方向相反、对角两桨同向；悬停时四桨反扭力矩相互抵消，差速时即可产生偏航转向力矩。',
  },
  {
    key: 'frame',
    name: '碳纤维 X 型机架',
    role: '轻量化承力与隔振结构',
    desc: '上下碳板通过铝合金立柱紧固，兼顾高刚度与低重量，把四臂推力汇总到机体中心并抑制共振。',
  },
  {
    key: 'battery',
    name: '动力锂电池与底部测距传感器',
    role: '能量供给与近地定高观测',
    desc: '高倍率动力电池为整机供电；底部集成光流与激光测距模组，用于在近地阶段精确测量离地高度与水平速度。',
  },
];

/** Create a soft studio PMREM environment map for crisp metallic/carbon reflections. */
export function createStudioEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0xeef1f5);

  const panelMat = (color, intensity = 1) =>
    new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity) });

  // Overhead primary softbox
  const topBox = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), panelMat(0xffffff, 2.2));
  topBox.position.set(0, 0, 8);
  topBox.lookAt(0, 0, 0);
  envScene.add(topBox);

  // Cool key softbox
  const keyBox = new THREE.Mesh(new THREE.PlaneGeometry(10, 8), panelMat(0xdcebff, 1.8));
  keyBox.position.set(8, -7, 4);
  keyBox.lookAt(0, 0, 0);
  envScene.add(keyBox);

  // Subtle warm rim softbox
  const rimBox = new THREE.Mesh(new THREE.PlaneGeometry(10, 7), panelMat(0xfff4e6, 1.4));
  rimBox.position.set(-8, 7, 3);
  rimBox.lookAt(0, 0, 0);
  envScene.add(rimBox);

  // Clean light bounce floor
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(24, 24), panelMat(0xdbe0e8, 0.9));
  floor.position.set(0, 0, -6);
  floor.lookAt(0, 0, 0);
  envScene.add(floor);

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  return rt.texture;
}

/** Generate a subtle woven carbon-fiber canvas texture (procedural, zero external files). */
let _carbonTexture = null;
function carbonTexture() {
  if (_carbonTexture) return _carbonTexture;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#1f2329';
  g.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 8) {
    for (let x = 0; x < 64; x += 8) {
      const alt = ((x + y) / 8) % 2 === 0;
      g.fillStyle = alt ? '#2a3038' : '#181c22';
      g.fillRect(x, y, 7, 7);
      g.fillStyle = alt ? '#353c47' : '#22272f';
      g.fillRect(x, y, 7, 3);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  tex.colorSpace = THREE.SRGBColorSpace;
  _carbonTexture = tex;
  return tex;
}

/** Generate a soft radial contact shadow disc for grounding the drone. */
export function createContactShadow(radius = 0.85) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(20, 28, 42, 0.24)');
  grad.addColorStop(0.55, 'rgba(20, 28, 42, 0.09)');
  grad.addColorStop(1, 'rgba(20, 28, 42, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2, radius * 2),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })
  );
  mesh.position.z = 0.004;
  return mesh;
}

function roundedPlateShape(w, h, r) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

/** Build a single realistic two-blade twisted airfoil propeller mesh. */
function buildPropeller(cw, isFront, matBlade, matTip, matHub) {
  const prop = new THREE.Group();
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.024, 24), matHub);
  hub.rotation.x = Math.PI / 2;
  prop.add(hub);
  const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.022, 20), matHub);
  spinner.rotation.x = Math.PI / 2;
  spinner.position.z = 0.02;
  prop.add(spinner);

  // Airfoil blade silhouette
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(0.02, -0.012);
  bladeShape.quadraticCurveTo(0.11, -0.026, 0.215, -0.015);
  bladeShape.quadraticCurveTo(0.245, -0.008, 0.248, 0.004);
  bladeShape.quadraticCurveTo(0.242, 0.018, 0.205, 0.021);
  bladeShape.quadraticCurveTo(0.105, 0.024, 0.02, 0.012);
  bladeShape.closePath();

  const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
    depth: 0.0045,
    bevelEnabled: true,
    bevelThickness: 0.0012,
    bevelSize: 0.0012,
    bevelSegments: 2,
  });
  bladeGeo.translate(0, 0, -0.0022);

  const pitch = cw ? 0.24 : -0.24;
  for (let i = 0; i < 2; i++) {
    const arm = new THREE.Group();
    arm.rotation.z = i * Math.PI;
    const blade = new THREE.Mesh(bladeGeo, matBlade);
    blade.rotation.x = pitch;
    arm.add(blade);

    if (isFront) {
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.028, 0.0065), matTip);
      tip.position.set(0.22, 0.002, 0);
      tip.rotation.x = pitch;
      arm.add(tip);
    }
    prop.add(arm);
  }
  return prop;
}

/**
 * Build the complete 7-subassembly PBR quadrotor.
 * @param {object} [opts]
 * @param {number} [opts.scale=1]
 * @param {boolean} [opts.withVectors=false] Include subtle per-motor thrust vector arrows.
 */
export function buildQuadrotor(opts = {}) {
  const scale = opts.scale ?? 1;
  const withVectors = !!opts.withVectors;
  const root = new THREE.Group();
  root.scale.setScalar(scale);

  // Material palette (Apple / DJI restrained industrial finishes)
  const matCarbon = new THREE.MeshPhysicalMaterial({
    map: carbonTexture(),
    color: 0x3b414c,
    roughness: 0.44,
    metalness: 0.12,
    clearcoat: 0.38,
    clearcoatRoughness: 0.32,
  });
  const matAlum = new THREE.MeshStandardMaterial({ color: 0xc8d0da, roughness: 0.28, metalness: 0.86 });
  const matDarkAlum = new THREE.MeshStandardMaterial({ color: 0x2d333d, roughness: 0.32, metalness: 0.78 });
  const matAccentBlue = new THREE.MeshStandardMaterial({ color: 0x0071e3, roughness: 0.34, metalness: 0.35 });
  const matCopper = new THREE.MeshStandardMaterial({ color: 0xc2713a, roughness: 0.32, metalness: 0.88 });
  const matPcb = new THREE.MeshStandardMaterial({ color: 0x1d4d3e, roughness: 0.42, metalness: 0.25 });
  const matCeramic = new THREE.MeshPhysicalMaterial({
    color: 0xf4f6f9,
    roughness: 0.22,
    metalness: 0.04,
    clearcoat: 0.6,
    clearcoatRoughness: 0.18,
  });
  const matBattery = new THREE.MeshStandardMaterial({ color: 0x232830, roughness: 0.62, metalness: 0.1 });
  const matYellow = new THREE.MeshStandardMaterial({ color: 0xd99b18, roughness: 0.42, metalness: 0.1 });
  const matProp = new THREE.MeshPhysicalMaterial({
    color: 0x303640,
    roughness: 0.3,
    metalness: 0.15,
    clearcoat: 0.45,
    transparent: true,
    opacity: 0.94,
  });
  const matLens = new THREE.MeshPhysicalMaterial({
    color: 0x0e2a47,
    roughness: 0.08,
    metalness: 0.15,
    clearcoat: 1.0,
  });

  // Track every mesh's original material so ghost/highlight dimming is lossless
  const parts = {};
  const partMeshes = {};
  function registerPart(key, explodeOffset) {
    const g = new THREE.Group();
    g.name = key;
    g.userData.partKey = key;
    g.userData.explodeOffset = explodeOffset.clone();
    root.add(g);
    parts[key] = g;
    partMeshes[key] = [];
    return g;
  }

  // Motor layout in body frame (+Y forward, +X right, +Z up)
  // Standard PX4 X-quad numbering:
  // M1: Front-Right (+X, +Y) CCW
  // M2: Rear-Left   (-X, -Y) CCW
  // M3: Front-Left  (-X, +Y) CW
  // M4: Rear-Right  (+X, -Y) CW
  const armDist = 0.42;
  const motorSpecs = [
    { id: 1, x:  armDist, y:  armDist, cw: false, front: true },
    { id: 2, x: -armDist, y: -armDist, cw: false, front: false },
    { id: 3, x: -armDist, y:  armDist, cw: true,  front: true },
    { id: 4, x:  armDist, y: -armDist, cw: true,  front: false },
  ];

  // 1. Carbon Fiber X-Frame
  const frame = registerPart('frame', new THREE.Vector3(0, 0, -0.02));
  const plateGeo = new THREE.ExtrudeGeometry(roundedPlateShape(0.24, 0.34, 0.045), {
    depth: 0.008,
    bevelEnabled: true,
    bevelThickness: 0.002,
    bevelSize: 0.002,
    bevelSegments: 2,
  });
  const bottomPlate = new THREE.Mesh(plateGeo, matCarbon);
  bottomPlate.position.z = -0.036;
  frame.add(bottomPlate);

  const topPlate = new THREE.Mesh(plateGeo, matCarbon);
  topPlate.position.z = 0.068;
  frame.add(topPlate);

  // Nose chevron accent on top plate so forward (+Y) is unmistakable
  const noseShape = new THREE.Shape();
  noseShape.moveTo(0, 0.145);
  noseShape.lineTo(0.038, 0.095);
  noseShape.lineTo(0, 0.112);
  noseShape.lineTo(-0.038, 0.095);
  noseShape.closePath();
  const noseMark = new THREE.Mesh(new THREE.ExtrudeGeometry(noseShape, { depth: 0.003, bevelEnabled: false }), matAccentBlue);
  noseMark.position.z = 0.077;
  frame.add(noseMark);

  // 6 Aluminum standoffs joining bottom & top carbon plates
  for (const sx of [-0.095, 0.095]) {
    for (const sy of [-0.135, 0, 0.135]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.104, 12), matAlum);
      post.rotation.x = Math.PI / 2;
      post.position.set(sx, sy, 0.02);
      frame.add(post);
    }
  }

  // 4 Carbon-fiber arms + motor mount pads + landing skids
  for (const m of motorSpecs) {
    const len = Math.hypot(m.x, m.y);
    const angle = Math.atan2(m.y, m.x);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(len, 0.044, 0.015), matCarbon);
    arm.position.set(m.x * 0.5, m.y * 0.5, -0.022);
    arm.rotation.z = angle;
    frame.add(arm);

    const mount = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.06, 0.014, 24), matCarbon);
    mount.rotation.x = Math.PI / 2;
    mount.position.set(m.x, m.y, -0.022);
    frame.add(mount);

    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.095, 12), matDarkAlum);
    foot.rotation.x = Math.PI / 2;
    foot.position.set(m.x * 0.88, m.y * 0.88, -0.072);
    frame.add(foot);
  }

  // 2. 4-in-1 ESC Power Distribution Board
  const esc = registerPart('esc', new THREE.Vector3(0, 0, -0.22));
  const escBoard = new THREE.Mesh(new THREE.BoxGeometry(0.155, 0.155, 0.01), matPcb);
  escBoard.position.z = -0.012;
  esc.add(escBoard);
  for (const sx of [-0.045, 0.045]) {
    for (const sy of [-0.045, 0.045]) {
      const fet = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.048, 0.014), matDarkAlum);
      fet.position.set(sx, sy, -0.002);
      esc.add(fet);
    }
  }
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.036, 16), matDarkAlum);
  cap.position.set(0, -0.095, -0.008);
  esc.add(cap);
  const xt60 = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.026, 0.016), matYellow);
  xt60.position.set(0.04, -0.095, -0.01);
  esc.add(xt60);

  // 3. PX4 Flight Controller Core (IMU + Barometer)
  const fc = registerPart('fc', new THREE.Vector3(0, 0, 0.25));
  for (const sx of [-0.052, 0.052]) {
    for (const sy of [-0.072, 0.072]) {
      const damper = new THREE.Mesh(new THREE.SphereGeometry(0.012, 12, 10), matAccentBlue);
      damper.position.set(sx, sy, 0.016);
      fc.add(damper);
    }
  }
  const fcCase = new THREE.Mesh(
    new THREE.ExtrudeGeometry(roundedPlateShape(0.125, 0.168, 0.016), {
      depth: 0.034,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.004,
      bevelSegments: 3,
    }),
    matDarkAlum
  );
  fcCase.position.z = 0.022;
  fc.add(fcCase);
  const fcTopTrim = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.11, 0.004), matAlum);
  fcTopTrim.position.z = 0.06;
  fc.add(fcTopTrim);
  const fcPort = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.01, 0.012), matAlum);
  fcPort.position.set(0, -0.084, 0.038);
  fc.add(fcPort);

  // 4. GPS + Compass Folding Mast
  const gps = registerPart('gps', new THREE.Vector3(0, -0.04, 0.56));
  const mastBase = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.022, 16), matAlum);
  mastBase.rotation.x = Math.PI / 2;
  mastBase.position.set(0, -0.045, 0.085);
  gps.add(mastBase);
  const mastRod = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.16, 12), matCarbon);
  mastRod.rotation.x = Math.PI / 2;
  mastRod.position.set(0, -0.045, 0.165);
  gps.add(mastRod);
  const gpsPuck = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.068, 0.024, 32), matCeramic);
  gpsPuck.rotation.x = Math.PI / 2;
  gpsPuck.position.set(0, -0.045, 0.25);
  gps.add(gpsPuck);
  const gpsRing = new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.0035, 10, 32), matAlum);
  gpsRing.position.set(0, -0.045, 0.25);
  gps.add(gpsRing);
  const gpsArrow = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.03, 3), matAccentBlue);
  gpsArrow.position.set(0, -0.018, 0.264);
  gps.add(gpsArrow);

  // 5. Brushless Motors × 4 (Visible Copper Stator + Anodized Bell)
  const motors = registerPart('motors', new THREE.Vector3(0, 0, 0.12));
  const motorGroups = [];
  for (const m of motorSpecs) {
    const mg = new THREE.Group();
    mg.position.set(m.x, m.y, 0.002);
    mg.userData.homePos = mg.position.clone();
    mg.userData.radialOffset = new THREE.Vector3(m.x * 0.42, m.y * 0.42, 0.12);

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.048, 0.012, 24), matAlum);
    base.rotation.x = Math.PI / 2;
    mg.add(base);

    // Inner copper stator windings
    const stator = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.028, 16), matCopper);
    stator.rotation.x = Math.PI / 2;
    stator.position.z = 0.018;
    mg.add(stator);

    // Outer slotted anodized rotor bell (ring-like open skirt so copper gleams through!)
    const bellTop = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.01, 24), matDarkAlum);
    bellTop.rotation.x = Math.PI / 2;
    bellTop.position.z = 0.036;
    mg.add(bellTop);

    const bellRim = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.012, 24, 1, true), matDarkAlum);
    bellRim.rotation.x = Math.PI / 2;
    bellRim.position.z = 0.025;
    mg.add(bellRim);

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.028, 14), matAlum);
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = 0.048;
    mg.add(shaft);

    motors.add(mg);
    motorGroups.push(mg);
  }

  // 6. Propellers × 4 (CW / CCW) + Optional Thrust Vectors
  const props = registerPart('props', new THREE.Vector3(0, 0, 0.34));
  const propSpinners = [];
  const thrustArrows = [];
  const matThrust = new THREE.MeshBasicMaterial({ color: 0x0071e3, transparent: true, opacity: 0.78 });
  for (const m of motorSpecs) {
    const pg = new THREE.Group();
    pg.position.set(m.x, m.y, 0.056);
    pg.userData.homePos = pg.position.clone();
    pg.userData.radialOffset = new THREE.Vector3(m.x * 0.42, m.y * 0.42, 0.34);

    const spinner = buildPropeller(m.cw, m.front, matProp, matAccentBlue, matAlum);
    spinner.userData.cw = m.cw;
    pg.add(spinner);
    propSpinners.push(spinner);

    if (withVectors) {
      const vec = new THREE.Group();
      vec.position.z = 0.035;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 1, 12), matThrust);
      shaft.rotation.x = Math.PI / 2;
      shaft.position.z = 0.5;
      const head = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.075, 16), matThrust);
      head.rotation.x = Math.PI / 2;
      head.position.z = 1.03;
      vec.add(shaft, head);
      vec.visible = false;
      pg.add(vec);
      thrustArrows.push({ group: vec, shaft, head });
    }

    props.add(pg);
  }

  // 7. LiPo Battery Pack + Underside Optical-Flow / LiDAR Rangefinder Pod
  const battery = registerPart('battery', new THREE.Vector3(0, 0, -0.42));
  const pack = new THREE.Mesh(
    new THREE.ExtrudeGeometry(roundedPlateShape(0.118, 0.255, 0.014), {
      depth: 0.068,
      bevelEnabled: true,
      bevelThickness: 0.005,
      bevelSize: 0.005,
      bevelSegments: 2,
    }),
    matBattery
  );
  pack.position.z = -0.108;
  battery.add(pack);
  const strap = new THREE.Mesh(new THREE.BoxGeometry(0.132, 0.042, 0.08), matAccentBlue);
  strap.position.set(0, 0, -0.072);
  battery.add(strap);

  // Optical flow / laser rangefinder module tucked at the front underside
  const optPod = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.056, 0.028), matDarkAlum);
  optPod.position.set(0, 0.142, -0.054);
  battery.add(optPod);
  const optLens = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.014, 20), matLens);
  optLens.rotation.x = Math.PI / 2;
  optLens.position.set(0, 0.142, -0.07);
  battery.add(optLens);

  // Clone material instances per part so ghost-focusing one part never dims another!
  for (const [key, group] of Object.entries(parts)) {
    group.traverse((obj) => {
      if (obj.isMesh) {
        obj.userData.partKey = key;
        obj.material = obj.material.clone();
        obj.userData.baseOpacity = obj.material.opacity;
        obj.userData.baseTransparent = obj.material.transparent;
        partMeshes[key].push(obj);
      }
    });
  }

  /** Smoothly position all 7 sub-assemblies for explode factor t in [0, 1]. */
  function setExplode(t) {
    const k = Math.max(0, Math.min(1, t));
    for (const key of ['gps', 'fc', 'esc', 'frame', 'battery']) {
      parts[key].position.copy(parts[key].userData.explodeOffset).multiplyScalar(k);
    }
    for (const mg of motorGroups) {
      mg.position.copy(mg.userData.homePos).addScaledVector(mg.userData.radialOffset, k);
    }
    for (let i = 0; i < propSpinners.length; i++) {
      const pg = propSpinners[i].parent;
      pg.position.copy(pg.userData.homePos).addScaledVector(pg.userData.radialOffset, k);
    }
  }

  /** Ghost-dim all parts except `activeKey` (pass null to restore full solidity). */
  function setHighlight(activeKey) {
    for (const [key, meshes] of Object.entries(partMeshes)) {
      const dim = activeKey !== null && key !== activeKey;
      for (const mesh of meshes) {
        mesh.material.transparent = dim ? true : mesh.userData.baseTransparent;
        mesh.material.opacity = dim ? 0.16 : mesh.userData.baseOpacity;
        mesh.material.depthWrite = !dim;
      }
    }
  }

  /**
   * Spin all 4 propellers (in M1..M4 order) and optionally scale thrust arrows.
   * @param {number[]} speeds Normalized thrust/RPM values in [0, 1.5]
   * @param {number} dt Seconds elapsed
   * @param {boolean} showArrows Show per-rotor thrust arrows
   */
  function setRotorSpeeds(speeds, dt, showArrows = false) {
    for (let i = 0; i < 4; i++) {
      const s = speeds[i] ?? 0;
      const dir = propSpinners[i].userData.cw ? -1 : 1;
      propSpinners[i].rotation.z += dir * s * 22 * dt;
      if (thrustArrows[i]) {
        const a = thrustArrows[i];
        a.group.visible = showArrows && s > 0.05;
        if (a.group.visible) {
          const len = Math.max(0.12, s * 0.30);
          a.shaft.scale.set(1, len, 1);
          a.shaft.position.z = len * 0.5;
          a.head.position.z = len + 0.032;
        }
      }
    }
  }

  /** Compute world-space bounding center of a sub-assembly (for camera focus). */
  function getPartCenter(key) {
    const g = parts[key];
    if (!g) return new THREE.Vector3();
    const box = new THREE.Box3().setFromObject(g);
    const out = new THREE.Vector3();
    box.getCenter(out);
    return out;
  }

  return { root, parts, setExplode, setHighlight, setRotorSpeeds, getPartCenter };
}
