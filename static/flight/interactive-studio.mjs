/**
 * Shared Apple-minimalist Three.js & Retina 2D Canvas helpers for SIM LAB visualizers.
 * Enforces: #f5f5f7 studio surface, DPR-2 CSS sizing, non-negative dt clamping, and clean WebGL disposal.
 */
import * as THREE from '../three.module.min.js';
import { createStudioEnvironment } from './quadrotor-model.mjs';

export function el(tag, cls = '', text = '') {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
}

export function makeSlider(label, min, max, step, initial, fmt = (v) => String(v)) {
  const row = el('label', 'ib-slider');
  const head = el('div', 'ib-slider-head');
  const name = el('span', '', label);
  const val = el('b', '', fmt(initial));
  head.append(name, val);
  const input = document.createElement('input');
  input.type = 'range';
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  input.value = String(initial);
  row.append(head, input);
  return { row, input, val, fmt };
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, Math.max(0, w), Math.max(0, h), r);
}

/**
 * Resize a 2D canvas to match its container width at up to 2x Retina DPR,
 * always binding CSS width/height so deviceScaleFactor=2 never crops.
 */
export function prepCanvas2D(canvas, wrap, height) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(280, wrap.clientWidth || 680);
  const h = height;
  const pw = Math.round(w * dpr);
  const ph = Math.round(h * dpr);
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#f5f5f7';
  ctx.fillRect(0, 0, w, h);
  return { ctx, w, h, dpr };
}

export function createMiniStudio(container, opts = {}) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf5f5f7);

  const camera = new THREE.PerspectiveCamera(opts.fov ?? 38, 1, 0.05, 120);
  camera.up.set(0, 0, 1);

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.append(renderer.domElement);

  const envTex = createStudioEnvironment(renderer);
  scene.environment = envTex;
  scene.add(new THREE.HemisphereLight(0xffffff, 0xd4dbe5, 1.35));
  const key = new THREE.DirectionalLight(0xffffff, 1.65);
  key.position.set(4, -5, 9);
  scene.add(key);

  const orbit = {
    yaw: opts.yaw ?? -0.95,
    pitch: opts.pitch ?? 0.56,
    distance: opts.distance ?? 8.0,
    target: new THREE.Vector3(opts.tx ?? 0, opts.ty ?? 0, opts.tz ?? 0.6),
    dragging: false,
    px: 0,
    py: 0,
    onClick: null,
    moved: false,
  };

  function syncCam() {
    const cp = Math.cos(orbit.pitch);
    camera.position.set(
      orbit.target.x + orbit.distance * cp * Math.cos(orbit.yaw),
      orbit.target.y + orbit.distance * cp * Math.sin(orbit.yaw),
      orbit.target.z + orbit.distance * Math.sin(orbit.pitch)
    );
    camera.lookAt(orbit.target);
  }
  syncCam();

  const dom = renderer.domElement;
  dom.style.touchAction = 'none';
  dom.addEventListener('pointerdown', (e) => {
    orbit.dragging = true;
    orbit.moved = false;
    orbit.px = e.clientX;
    orbit.py = e.clientY;
    dom.setPointerCapture(e.pointerId);
  });
  dom.addEventListener('pointermove', (e) => {
    if (!orbit.dragging) return;
    const dx = e.clientX - orbit.px;
    const dy = e.clientY - orbit.py;
    if (Math.hypot(dx, dy) > 3) orbit.moved = true;
    orbit.yaw -= dx * 0.0075;
    orbit.pitch = Math.max(0.12, Math.min(1.52, orbit.pitch + dy * 0.007));
    orbit.px = e.clientX;
    orbit.py = e.clientY;
    syncCam();
  });
  const endDrag = (e) => {
    if (orbit.dragging && !orbit.moved && orbit.onClick) orbit.onClick(e);
    orbit.dragging = false;
  };
  dom.addEventListener('pointerup', endDrag);
  dom.addEventListener('pointercancel', () => { orbit.dragging = false; });
  dom.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      orbit.distance = Math.max(2.4, Math.min(32, orbit.distance + e.deltaY * 0.007));
      syncCam();
    },
    { passive: false }
  );

  function resize() {
    const w = Math.max(220, container.clientWidth || 640);
    const h = Math.max(200, container.clientHeight || 380);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  let disposed = false;
  return {
    scene,
    camera,
    renderer,
    orbit,
    syncCam,
    dispose() {
      if (disposed) return;
      disposed = true;
      ro.disconnect();
      envTex.dispose();
      renderer.dispose();
      renderer.forceContextLoss?.();
    },
  };
}

/** Safe rAF loop with clamped non-negative dt and automatic disconnect cleanup. */
export function startLoop(wrap, stepFn, onDispose = () => {}) {
  let raf = 0;
  let last = performance.now();
  let stopped = false;
  function frame(now) {
    if (stopped || !wrap.isConnected) {
      onDispose();
      return;
    }
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
    last = now;
    stepFn(dt, now);
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);
  return () => {
    stopped = true;
    cancelAnimationFrame(raf);
    onDispose();
  };
}

export const SYS_FONT = '-apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
export const MONO_FONT = 'ui-monospace, SFMono-Regular, Menlo, monospace';
