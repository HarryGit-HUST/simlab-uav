import * as THREE from '../three.module.min.js';

const $ = (id) => document.getElementById(id);
const isStaticPages = location.hostname.endsWith('github.io') || location.protocol === 'file:';
const preselectedRobot = new URLSearchParams(location.search).get('robot') || '';

let worlds = [];
let robots = [];

function fixStaticLinks() {
  if (!isStaticPages) return;
  document.querySelectorAll('a[href="/home"]').forEach((a) => (a.href = '../../index.html'));
  document.querySelectorAll('a[href="/robots"]').forEach((a) => (a.href = '../robots/index.html'));
  document.querySelectorAll('a[href="/sim"]').forEach((a) => (a.href = './index.html'));
  $('login-link').hidden = true;
}

function workbenchUrl(worldId, robotId = '') {
  const q = new URLSearchParams({ world: worldId });
  if (robotId) q.set('robot', robotId);
  return (isStaticPages ? './workbench.html?' : '/sim/workbench?') + q.toString();
}

function renderWorldThumb(container, w) {
  const s = new THREE.Scene();
  s.background = new THREE.Color('#f5f5f7');
  const cam = new THREE.PerspectiveCamera(40, 1.9, 0.1, 80);
  cam.up.set(0, 0, 1);

  const cx = w.id === 'vision-arena' ? 5.6 : w.id === 'indoor-pillars' ? 4.0 : 1.0;
  cam.position.set(cx - 7.5, -9.5, 7.6);
  cam.lookAt(cx, 0, 0.6);

  const r = new THREE.WebGLRenderer({ antialias: true });
  r.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  const width = container.clientWidth || 320;
  const height = container.clientHeight || 160;
  r.setSize(width, height);
  cam.aspect = width / height;
  cam.updateProjectionMatrix();

  s.add(new THREE.HemisphereLight(0xffffff, 0xd0d7e2, 1.5));
  const sun = new THREE.DirectionalLight(0xffffff, 1.2);
  sun.position.set(6, -8, 14);
  s.add(sun);

  const grid = new THREE.GridHelper(22, 22, 0xcbd2dc, 0xe4e8ef);
  grid.rotation.x = Math.PI / 2;
  grid.position.set(cx, 0, 0);
  s.add(grid);

  const matObs = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.5, metalness: 0.12, transparent: true, opacity: 0.72 });
  for (const o of w.obstacles || []) {
    if (o.kind === 'cylinder') {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(o.radius, o.radius, o.height, 20), matObs);
      m.rotation.x = Math.PI / 2;
      m.position.set(o.x, o.y, o.height * 0.5);
      s.add(m);
    } else {
      const m = new THREE.Mesh(new THREE.BoxGeometry(o.sx, o.sy, o.height), matObs);
      m.position.set(o.x, o.y, o.height * 0.5);
      s.add(m);
    }
  }

  for (const rg of w.rings || []) {
    const torus = new THREE.Mesh(
      new THREE.TorusGeometry(rg.radius, 0.06, 12, 32),
      new THREE.MeshStandardMaterial({ color: rg.color || '#0071e3', roughness: 0.35 })
    );
    torus.rotation.y = Math.PI / 2;
    torus.rotation.z = rg.yaw || 0;
    torus.position.set(rg.x, rg.y, rg.z);
    s.add(torus);
  }

  for (const pad of w.landing_pads || []) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(pad.radius * 0.65, pad.radius, 28),
      new THREE.MeshBasicMaterial({ color: pad.id === 'home' ? 0x1d1d1f : 0x0071e3, side: THREE.DoubleSide })
    );
    ring.position.set(pad.x, pad.y, 0.02);
    s.add(ring);
  }

  r.render(s, cam);
  const img = new Image();
  img.src = r.domElement.toDataURL('image/png');
  img.alt = w.name;
  container.replaceChildren(img);
  r.dispose();
}

function openWorldDialog(w) {
  $('dlg-title').textContent = w.name;
  const dl = $('dlg-specs');
  dl.replaceChildren();
  for (const [k, v] of [
    ['物理引擎', w.engine],
    ['积分步长', `${w.step_ms} ms (${Math.round(1000 / w.step_ms)} Hz)`],
    ['坐标约定', w.coordinate_frame],
    ['容器配额', w.container_quota],
    ...(w.summary_specs || []).slice(2),
  ]) {
    const dt = document.createElement('dt');
    dt.textContent = k;
    const dd = document.createElement('dd');
    dd.textContent = v;
    dl.append(dt, dd);
  }

  const geo = $('dlg-geometry');
  geo.replaceChildren();
  const lines = [
    `起降/目标点位：${(w.landing_pads || []).map((p) => `${p.label} (${p.x}, ${p.y})`).join('、') || '无'}`,
    `障碍物数量：${(w.obstacles || []).length} 个`,
    `穿环门框：${(w.rings || []).length} 座`,
  ];
  for (const text of lines) {
    const li = document.createElement('li');
    li.textContent = text;
    geo.append(li);
  }

  const rbox = $('dlg-robots');
  rbox.replaceChildren();
  for (const rid of w.recommended_robots || []) {
    const rob = robots.find((x) => x.id === rid);
    const a = document.createElement('a');
    a.className = 'chip';
    a.textContent = rob ? rob.name : rid;
    a.href = workbenchUrl(w.id, rid);
    rbox.append(a);
  }

  $('dlg-open-btn').href = workbenchUrl(w.id, preselectedRobot);
  $('world-dialog').showModal();
}

function renderWorlds() {
  const grid = $('world-grid');
  grid.replaceChildren();
  for (const w of worlds) {
    const card = document.createElement('article');
    card.className = 'world-card';

    const h2 = document.createElement('h2');
    h2.textContent = w.name;
    const cat = document.createElement('div');
    cat.className = 'world-cat';
    cat.textContent = w.category;

    const thumb = document.createElement('div');
    thumb.className = 'world-thumb';

    const dl = document.createElement('dl');
    dl.className = 'mini-specs';
    const defRob = robots.find((x) => x.id === w.default_robot)?.name || w.default_robot;
    for (const [k, v] of [
      ['物理引擎', `PX4 SIH ${Math.round(1000 / w.step_ms)} Hz`],
      ['场地尺寸', `${w.size_m[0]} × ${w.size_m[1]} × ${w.size_m[2]} m`],
      ['推荐机型', defRob],
    ]) {
      const dt = document.createElement('dt');
      dt.textContent = k;
      const dd = document.createElement('dd');
      dd.textContent = v;
      dl.append(dt, dd);
    }

    const actions = document.createElement('div');
    actions.className = 'card-actions';
    const detailBtn = document.createElement('button');
    detailBtn.type = 'button';
    detailBtn.textContent = '查看属性';
    detailBtn.onclick = () => openWorldDialog(w);

    const openLink = document.createElement('a');
    openLink.className = 'primary-link';
    openLink.href = workbenchUrl(w.id, preselectedRobot);
    openLink.textContent = '打开仿真环境';

    actions.append(detailBtn, openLink);
    card.append(h2, cat, thumb, dl, actions);
    grid.append(card);

    requestAnimationFrame(() => renderWorldThumb(thumb, w));
  }
}

$('close-world-dialog').onclick = () => $('world-dialog').close();

(async () => {
  fixStaticLinks();
  if (!isStaticPages) {
    try {
      const me = await fetch('/api/auth/me').then((r) => r.json());
      if (me?.user) {
        $('account-label').textContent = me.user.name || me.user.username;
        $('account-label').hidden = false;
        $('login-link').hidden = true;
      }
    } catch {}
    const [wRes, rRes] = await Promise.all([
      fetch('/api/uav/worlds').then((r) => r.json()),
      fetch('/api/uav/robots').then((r) => r.json()),
    ]);
    worlds = wRes.worlds || [];
    robots = rRes.robots || [];
  } else {
    const data = await fetch('../../data/uav-catalog.json').then((r) => r.json());
    worlds = data.worlds || [];
    robots = data.robots || [];
  }
  renderWorlds();
})();
