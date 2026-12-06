import * as THREE from '../three.module.min.js';
import { createContactShadow, createStudioEnvironment } from '../flight/quadrotor-model.mjs';
import { buildUavVariant } from '../flight/uav-variants.mjs';

const $ = (id) => document.getElementById(id);
const isStaticPages = location.hostname.endsWith('github.io') || location.protocol === 'file:';
const basePrefix = isStaticPages ? '../../' : '/';

let robots = [];
let activeRobot = null;
let selectedPartKey = null;
let showTf = false;
let showFov = false;
let spinRotors = false;

// 3D Detail Stage State
let scene, camera, renderer, droneHolder, activeModel = null, shadowMesh = null;
let camMode = 'orbit', drag = null, yaw = -0.82, pitch = 0.44, distance = 1.65;
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

function fixStaticNavLinks() {
  if (!isStaticPages) return;
  document.querySelectorAll('a[href="/home"]').forEach((a) => (a.href = '../../index.html'));
  document.querySelectorAll('a[href="/robots"]').forEach((a) => (a.href = './index.html'));
  document.querySelectorAll('a[href="/sim"]').forEach((a) => (a.href = '../sim/index.html'));
  $('login-link').hidden = true;
}

async function loadCatalog() {
  if (isStaticPages) {
    const res = await fetch('../../data/uav-catalog.json');
    const data = await res.json();
    return data.robots;
  }
  const res = await fetch('/api/uav/robots');
  const data = await res.json();
  return data.robots || [];
}

async function checkAuth() {
  if (isStaticPages) return;
  try {
    const me = await fetch('/api/auth/me').then((r) => r.json());
    if (me?.user) {
      $('account-label').textContent = me.user.name || me.user.username;
      $('account-label').hidden = false;
      $('login-link').hidden = true;
    }
  } catch {}
}

function renderCardThumbnail(container, robotId) {
  const s = new THREE.Scene();
  s.background = new THREE.Color('#f5f5f7');
  const cam = new THREE.PerspectiveCamera(36, 1.8, 0.05, 30);
  cam.up.set(0, 0, 1);
  cam.position.set(1.05, -1.25, 0.85);
  cam.lookAt(0, 0, 0.04);

  const r = new THREE.WebGLRenderer({ antialias: true });
  r.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 1.12;
  r.outputColorSpace = THREE.SRGBColorSpace;
  container.append(r.domElement);

  s.environment = createStudioEnvironment(r);
  s.add(new THREE.HemisphereLight(0xffffff, 0xd0d7e2, 1.45));
  const dir = new THREE.DirectionalLight(0xffffff, 1.5);
  dir.position.set(4, -5, 8);
  s.add(dir);

  const model = buildUavVariant(robotId, { baseScale: 0.92 });
  s.add(model.root);
  const sh = createContactShadow(0.62);
  sh.position.set(0, 0, -0.14);
  s.add(sh);

  const w = container.clientWidth || 360;
  const h = container.clientHeight || 168;
  r.setSize(w, h);
  cam.aspect = w / h;
  cam.updateProjectionMatrix();
  r.render(s, cam);

  // Convert to static crisp canvas image to save WebGL contexts!
  const img = new Image();
  img.src = r.domElement.toDataURL('image/png');
  img.alt = robotId;
  img.style.cssText = 'width:100%;height:100%;object-fit:contain;display:block';
  container.replaceChildren(img);
  r.dispose();
}

function renderCatalogList() {
  const grid = $('robot-grid');
  grid.replaceChildren();
  for (const r of robots) {
    const card = document.createElement('article');
    card.className = 'robot-card';

    const head = document.createElement('div');
    head.className = 'robot-card-head';
    const h2 = document.createElement('h2');
    h2.textContent = r.name;
    const ser = document.createElement('span');
    ser.className = 'robot-series';
    ser.textContent = r.series;
    head.append(h2, ser);

    const thumb = document.createElement('div');
    thumb.className = 'robot-thumb';

    const kv = document.createElement('dl');
    kv.className = 'kv-grid';
    for (const [k, v] of [
      ['轴距', `${r.wheelbase_mm} mm`],
      ['整备质量', `${r.mass_kg.toFixed(2)} kg`],
      ['推重比', r.thrust_weight_ratio],
    ]) {
      const cell = document.createElement('div');
      cell.className = 'kv-cell';
      const dt = document.createElement('dt');
      dt.textContent = k;
      const dd = document.createElement('dd');
      dd.textContent = v;
      cell.append(dt, dd);
      kv.append(cell);
    }

    const tags = document.createElement('div');
    tags.className = 'sensor-tags';
    for (const s of r.sensor_labels) {
      const sp = document.createElement('span');
      sp.className = 'sensor-tag';
      sp.textContent = s;
      tags.append(sp);
    }

    const actions = document.createElement('div');
    actions.className = 'card-actions';
    const inspectBtn = document.createElement('button');
    inspectBtn.type = 'button';
    inspectBtn.className = 'primary';
    inspectBtn.textContent = '拆解与详情';
    inspectBtn.onclick = () => openDetail(r.id, true);

    const simLink = document.createElement('a');
    simLink.className = 'secondary-link';
    const targetWorld = (r.recommended_worlds && r.recommended_worlds[0]) || 'open-field';
    simLink.href = isStaticPages
      ? `../sim/workbench.html?world=${encodeURIComponent(targetWorld)}&robot=${encodeURIComponent(r.id)}`
      : `/sim/workbench?world=${encodeURIComponent(targetWorld)}&robot=${encodeURIComponent(r.id)}`;
    simLink.textContent = '在仿真库加载';

    actions.append(inspectBtn, simLink);
    card.append(head, thumb, kv, tags, actions);
    grid.append(card);

    requestAnimationFrame(() => renderCardThumbnail(thumb, r.id));
  }
}

function initDetailStage() {
  if (renderer) return;
  scene = new THREE.Scene();
  scene.background = new THREE.Color('#f5f5f7');
  camera = new THREE.PerspectiveCamera(40, 1, 0.05, 50);
  camera.up.set(0, 0, 1);

  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  $('stage').append(renderer.domElement);

  scene.environment = createStudioEnvironment(renderer);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xd0d7e2, 1.45));
  const sun = new THREE.DirectionalLight(0xffffff, 1.55);
  sun.position.set(4, -6, 10);
  scene.add(sun);

  const grid = new THREE.GridHelper(6, 24, 0xd0d5dd, 0xe6e9ef);
  grid.rotation.x = Math.PI / 2;
  grid.position.z = -0.22;
  scene.add(grid);

  droneHolder = new THREE.Group();
  scene.add(droneHolder);

  shadowMesh = createContactShadow(0.75);
  shadowMesh.position.set(0, 0, -0.215);
  scene.add(shadowMesh);

  new ResizeObserver(() => {
    const w = $('stage').clientWidth;
    const h = $('stage').clientHeight;
    if (w && h) {
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderDetail();
    }
  }).observe($('stage'));

  let downPos = null;
  renderer.domElement.onpointerdown = (e) => {
    drag = [e.clientX, e.clientY];
    downPos = [e.clientX, e.clientY];
    renderer.domElement.setPointerCapture(e.pointerId);
  };
  renderer.domElement.onpointerup = (e) => {
    if (downPos && Math.hypot(e.clientX - downPos[0], e.clientY - downPos[1]) < 5) {
      pickPartAt(e);
    }
    drag = null;
    downPos = null;
  };
  renderer.domElement.onpointermove = (e) => {
    if (!drag) return;
    yaw -= (e.clientX - drag[0]) * 0.008;
    if (camMode === 'orbit') pitch = Math.max(-0.35, Math.min(1.42, pitch + (e.clientY - drag[1]) * 0.008));
    drag = [e.clientX, e.clientY];
    renderDetail();
  };
  renderer.domElement.onwheel = (e) => {
    e.preventDefault();
    distance = Math.max(0.85, Math.min(4.0, distance + e.deltaY * 0.0018));
    renderDetail();
  };

  let lastNow = performance.now();
  (function tick(now) {
    const dt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
    lastNow = now;
    if (activeModel && spinRotors) {
      activeModel.setRotorSpeeds([0.85, 0.85, 0.85, 0.85], dt, false);
      renderDetail();
    }
    requestAnimationFrame(tick);
  })(lastNow);
}

function applyDetailCamera() {
  if (!camera) return;
  if (camMode === 'top') {
    camera.position.set(0, -0.01, Math.max(1.5, distance * 1.15));
    camera.lookAt(0, 0, 0.05);
  } else if (camMode === 'side') {
    camera.position.set(distance * 1.1, 0, 0.12);
    camera.lookAt(0, 0, 0.08);
  } else {
    camera.position.set(
      distance * Math.cos(pitch) * Math.cos(yaw),
      distance * Math.cos(pitch) * Math.sin(yaw),
      distance * Math.sin(pitch) + 0.08
    );
    camera.lookAt(0, 0, 0.06);
  }
}

function renderDetail() {
  if (!renderer) return;
  applyDetailCamera();
  renderer.render(scene, camera);
}

function pickPartAt(e) {
  if (!activeModel || !renderer) return;
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(activeModel.root.children, true);
  const hit = hits.find((h) => h.object.visible && h.object.userData?.partKey);
  if (hit) {
    selectPart(hit.object.userData.partKey);
    switchTab('parts');
  } else {
    selectPart(null);
  }
}

function selectPart(key) {
  selectedPartKey = key;
  activeModel?.setHighlight(key);
  document.querySelectorAll('#part-pills button').forEach((b) => {
    b.classList.toggle('active', (b.dataset.part || '') === (key || ''));
  });
  document.querySelectorAll('#part-list .part-item').forEach((b) => {
    b.classList.toggle('active', b.dataset.part === key);
  });

  const spec = activeRobot?.parts.find((p) => p.key === key) || activeRobot?.parts[0];
  const hint = $('part-hint');
  if (key && spec) {
    hint.textContent = `${spec.name} · ${spec.spec}`;
    hint.hidden = false;
  } else {
    hint.hidden = true;
  }

  const card = $('part-focus-card');
  if (spec) {
    card.replaceChildren();
    const h4 = document.createElement('h4');
    h4.textContent = spec.name;
    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.textContent = `质量 ${spec.mass_g} g · 接口 ${spec.bus} · ${spec.role}`;
    const p = document.createElement('p');
    p.textContent = spec.principle;
    card.append(h4, meta, p);
  }
  renderDetail();
}

function switchTab(name) {
  document.querySelectorAll('.inspector-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  ['specs', 'parts', 'tf'].forEach((t) => ($(`tab-${t}`).hidden = t !== name));
}

function openDetail(robotId, pushState = false) {
  const r = robots.find((x) => x.id === robotId);
  if (!r) return;
  activeRobot = r;
  selectedPartKey = null;

  $('catalog-view').hidden = true;
  $('detail-view').hidden = false;
  $('detail-name').textContent = `${r.name} · ${r.wheelbase_mm} mm`;

  if (pushState && !isStaticPages) {
    history.replaceState(null, '', `/robots?model=${encodeURIComponent(r.id)}`);
  }

  initDetailStage();
  droneHolder.clear();
  activeModel = buildUavVariant(r.id, { baseScale: 1.0 });
  droneHolder.add(activeModel.root);

  $('explode-slider').value = '0';
  $('explode-val').textContent = '0%';
  showTf = false;
  showFov = false;
  spinRotors = false;
  $('toggle-tf').classList.remove('active');
  $('toggle-fov').classList.remove('active');
  $('toggle-spin').classList.remove('active');

  // Populate specs tab
  const st = $('spec-table');
  st.replaceChildren();
  const rows = [
    ['构型分类', r.series],
    ['对角轴距', `${r.wheelbase_mm} mm`],
    ['整备质量', `${r.mass_kg.toFixed(2)} kg`],
    ['转动惯量', `Jxx=${r.inertia.ixx} / Jyy=${r.inertia.iyy} / Jzz=${r.inertia.izz} kg·m²`],
    ['动力电机', r.motor],
    ['螺旋桨', r.propeller],
    ['推重比', r.thrust_weight_ratio],
    ['悬停油门', `${Math.round(r.hover_throttle * 100)}%`],
    ['飞控核心', r.flight_controller],
    ['机载算力', r.companion],
    ['电池系统', r.battery],
  ];
  for (const [k, v] of rows) {
    const dt = document.createElement('dt');
    dt.textContent = k;
    const dd = document.createElement('dd');
    dd.textContent = v;
    st.append(dt, dd);
  }

  const sl = $('sensor-list');
  sl.replaceChildren();
  for (const s of r.sensor_labels) {
    const li = document.createElement('li');
    li.textContent = s;
    sl.append(li);
  }

  const tl = $('topic-list');
  tl.replaceChildren();
  for (const t of r.ros_topics) {
    const code = document.createElement('code');
    code.textContent = t;
    tl.append(code);
  }

  // Populate part pills & part list
  const pills = $('part-pills');
  pills.replaceChildren();
  const allBtn = document.createElement('button');
  allBtn.type = 'button';
  allBtn.dataset.part = '';
  allBtn.textContent = '整机';
  allBtn.className = 'active';
  allBtn.onclick = () => selectPart(null);
  pills.append(allBtn);

  const plist = $('part-list');
  plist.replaceChildren();
  for (const p of r.parts) {
    const pb = document.createElement('button');
    pb.type = 'button';
    pb.dataset.part = p.key;
    pb.textContent = p.name.split('（')[0];
    pb.onclick = () => {
      selectPart(p.key);
      switchTab('parts');
    };
    pills.append(pb);

    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'part-item';
    item.dataset.part = p.key;
    const left = document.createElement('div');
    const strong = document.createElement('strong');
    strong.textContent = p.name;
    const sm = document.createElement('small');
    sm.textContent = `${p.role} · ${p.spec}`;
    left.append(strong, sm);
    const mass = document.createElement('small');
    mass.textContent = `${p.mass_g} g`;
    item.append(left, mass);
    item.onclick = () => selectPart(p.key);
    plist.append(item);
  }

  // Populate TF list & SDF preview
  const tfl = $('tf-list');
  tfl.replaceChildren();
  for (const f of r.tf_frames) {
    const div = document.createElement('div');
    div.className = 'tf-item';
    const edge = document.createElement('div');
    edge.className = 'edge';
    edge.textContent = `${f.parent} → ${f.child}${f.static ? ' (static)' : ` (${f.hz} Hz)`}`;
    const vals = document.createElement('div');
    vals.className = 'vals';
    vals.textContent = `xyz=[${f.xyz.map((n) => n.toFixed(3)).join(', ')}]  rpy=[${f.rpy.map((n) => n.toFixed(3)).join(', ')}]`;
    div.append(edge, vals);
    div.onclick = () => {
      const already = div.classList.contains('active');
      tfl.querySelectorAll('.tf-item').forEach((x) => x.classList.remove('active'));
      if (already) {
        activeModel.setVisibleFrames(showTf ? r.tf_frames.map((x) => x.child) : []);
      } else {
        div.classList.add('active');
        activeModel.setVisibleFrames([f.child]);
      }
      renderDetail();
    };
    tfl.append(div);
  }
  $('sdf-code').textContent = r.sdf || '';

  const targetWorld = (r.recommended_worlds && r.recommended_worlds[0]) || 'open-field';
  $('launch-sim-btn').href = isStaticPages
    ? `../sim/workbench.html?world=${encodeURIComponent(targetWorld)}&robot=${encodeURIComponent(r.id)}`
    : `/sim/workbench?world=${encodeURIComponent(targetWorld)}&robot=${encodeURIComponent(r.id)}`;

  selectPart(null);
  switchTab('specs');
  requestAnimationFrame(() => {
    const w = $('stage').clientWidth;
    const h = $('stage').clientHeight;
    if (w && h) {
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    renderDetail();
  });
}

// Controls wiring
$('back-list').onclick = () => {
  $('detail-view').hidden = true;
  $('catalog-view').hidden = false;
  if (!isStaticPages) history.replaceState(null, '', '/robots');
};

$('explode-slider').oninput = (e) => {
  const v = Number(e.target.value);
  $('explode-val').textContent = `${v}%`;
  activeModel?.setExplode(v / 100);
  renderDetail();
};

document.querySelectorAll('[data-cam]').forEach((b) => {
  b.onclick = () => {
    camMode = b.dataset.cam;
    document.querySelectorAll('[data-cam]').forEach((x) => x.classList.toggle('active', x === b));
    renderDetail();
  };
});

document.querySelectorAll('.inspector-tabs button').forEach((b) => {
  b.onclick = () => switchTab(b.dataset.tab);
});

$('toggle-tf').onclick = () => {
  showTf = !showTf;
  $('toggle-tf').classList.toggle('active', showTf);
  activeModel?.setVisibleFrames(showTf && activeRobot ? activeRobot.tf_frames.map((x) => x.child) : []);
  renderDetail();
};

$('toggle-fov').onclick = () => {
  showFov = !showFov;
  $('toggle-fov').classList.toggle('active', showFov);
  activeModel?.setShowSensors(showFov);
  renderDetail();
};

$('toggle-spin').onclick = () => {
  spinRotors = !spinRotors;
  $('toggle-spin').classList.toggle('active', spinRotors);
};

(async () => {
  fixStaticNavLinks();
  await checkAuth();
  robots = await loadCatalog();
  renderCatalogList();
  const initialModel = new URLSearchParams(location.search).get('model');
  if (initialModel && robots.some((r) => r.id === initialModel)) {
    openDetail(initialModel, false);
  }
})();
