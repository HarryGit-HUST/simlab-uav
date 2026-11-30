import { experiment, DEFAULTS } from './static/planning/core.mjs';
import { scene } from './static/planning/scenes.mjs';
import { renderWorld } from './static/planning/render.mjs';

const ALGS = [
  { id: 'astar', mode: 'path', label: 'A* 全局规划' },
  { id: 'rrtstar', mode: 'path', label: 'RRT* 采样规划' },
  { id: 'vff', mode: 'local', label: 'VFF 局部势场' },
  { id: 'dwa', mode: 'local', label: 'DWA 动态窗口' },
];

const SCENES = [
  { id: 'trap', label: 'U 形局部陷阱' },
  { id: 'detour', label: '大型遮挡' },
  { id: 'narrow', label: '窄通道' },
];

const STATUS_ZH = {
  ready: '就绪',
  running: '规划 / 执行中…',
  found: '找到全局无碰路径',
  arrived: '安全到达目标',
  stuck: '陷入局部极小值（停滞）',
  timeout: '超过步数上限',
  unreachable: '目标不可达',
};

function el(tag, cls = '', text = '') {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
}

export function mountPlanningSandbox(host, block) {
  const wrap = el('div', 'pg-card');
  const bar = el('div', 'pg-toolbar');
  const algRow = el('div', 'pg-chips');
  const sceneRow = el('div', 'pg-chips');
  const actRow = el('div', 'pg-actions');

  const btnRun = el('button', 'primary', '开始');
  const btnStep = el('button', '', '单步');
  const btnReset = el('button', '', '复位');
  actRow.append(btnStep, btnRun, btnReset);
  bar.append(algRow, sceneRow, actRow);

  const box = el('div', 'pg-canvas-box');
  const canvas = document.createElement('canvas');
  canvas.className = 'pg-canvas';
  canvas.width = 1000;
  canvas.height = 700;
  box.append(canvas);

  const foot = el('div', 'pg-foot');
  const statusEl = el('span', '', '点击“开始”观察算法搜索与避障过程');
  const statEl = el('span', '', '');
  foot.append(statusEl, statEl);

  wrap.append(bar, box, foot);
  host.append(wrap);

  let activeAlg = ALGS.find((a) => a.id === block.algorithm) || ALGS[0];
  let activeScene = SCENES.find((s) => s.id === block.scene) || SCENES[0];
  let gen = null;
  let state = null;
  let running = false;
  let raf = 0;

  const algBtns = {};
  for (const a of ALGS) {
    const b = el('button', a.id === activeAlg.id ? 'active' : '', a.label);
    b.onclick = () => {
      activeAlg = a;
      for (const [k, btn] of Object.entries(algBtns)) btn.classList.toggle('active', k === a.id);
      reset();
    };
    algBtns[a.id] = b;
    algRow.append(b);
  }

  const sceneBtns = {};
  for (const s of SCENES) {
    const b = el('button', s.id === activeScene.id ? 'active' : '', s.label);
    b.onclick = () => {
      activeScene = s;
      for (const [k, btn] of Object.entries(sceneBtns)) btn.classList.toggle('active', k === s.id);
      reset();
    };
    sceneBtns[s.id] = b;
    sceneRow.append(b);
  }

  function buildConfig() {
    return {
      mode: activeAlg.mode,
      algorithm: activeAlg.id,
      local: 'tracker',
      map: scene(activeScene.id, block.seed ?? 42),
      seed: block.seed ?? 42,
      params: { ...DEFAULTS, ...(block.params || {}) },
    };
  }

  function draw() {
    if (!state) return;
    renderWorld(canvas, state, { grid: true, internals: true, inflation: true });
    const stText = running && state.status === 'ready' ? '规划 / 执行中…' : (STATUS_ZH[state.status] || state.status);
    statusEl.textContent = `${activeAlg.label} · ${activeScene.label} · ${stText}`;
    const m = state.metrics || {};
    const parts = [];
    if (m.pathLength) parts.push(`路径 ${m.pathLength.toFixed(2)} m`);
    if (m.expansions) parts.push(`扩展 ${m.expansions} 节点`);
    if (m.minClearance !== undefined && Number.isFinite(m.minClearance)) parts.push(`净空 ${m.minClearance.toFixed(2)} m`);
    statEl.textContent = parts.join(' · ');
  }

  function stepOnce(count = 1) {
    if (!gen) return false;
    for (let i = 0; i < count; i++) {
      const n = gen.next();
      if (n.value) state = n.value;
      if (n.done) {
        gen = null;
        running = false;
        btnRun.textContent = '重新开始';
        draw();
        return false;
      }
    }
    draw();
    return true;
  }

  function reset() {
    running = false;
    cancelAnimationFrame(raf);
    btnRun.textContent = '开始';
    gen = experiment(buildConfig());
    stepOnce(1);
  }

  function tick() {
    if (!running || !wrap.isConnected) return;
    const stride = activeAlg.mode === 'path' ? 6 : 2;
    if (stepOnce(stride)) raf = requestAnimationFrame(tick);
  }

  btnRun.onclick = () => {
    if (!gen) reset();
    running = !running;
    btnRun.textContent = running ? '暂停' : '继续';
    if (running) raf = requestAnimationFrame(tick);
  };
  btnStep.onclick = () => {
    running = false;
    cancelAnimationFrame(raf);
    btnRun.textContent = '继续';
    if (!gen) reset();
    else stepOnce(activeAlg.mode === 'path' ? 5 : 2);
  };
  btnReset.onclick = reset;

  reset();
  return () => {
    running = false;
    cancelAnimationFrame(raf);
  };
}
