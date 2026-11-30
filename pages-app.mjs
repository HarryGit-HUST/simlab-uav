import { mountInteractiveBlock } from './static/flight/interactive-blocks.mjs';
import { mountPlanningSandbox } from './pages-planning.mjs';
import { mountMissionPlayback } from './pages-flight.mjs';

const $ = (id) => document.getElementById(id);
const make = (tag, cls = '', text = '') => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

let course = null;
let runData = null;
let pageId = '';
let cleanups = [];

function currentPage() {
  return course.pages.find((p) => p.id === pageId) || course.pages[0];
}

function renderMenu() {
  const menu = $('page-list');
  menu.replaceChildren();
  course.pages.forEach((p, idx) => {
    const row = make('div', 'page-item' + (p.id === pageId ? ' active' : ''));
    const btn = make('button', 'page-link');
    btn.append(make('span', 'page-number', `第 ${idx + 1} 课`), make('span', 'page-name', p.title));
    btn.onclick = () => {
      document.querySelector('.course-nav')?.classList.remove('v2-open');
      navigate(p.id);
    };
    row.append(btn);
    menu.append(row);
  });
}

function renderBlock(b, body) {
  if (b.type === 'markdown') {
    const view = make('div', 'markdown');
    const html = window.marked ? window.marked.parse(b.text || '', { async: false }) : (b.text || '');
    view.innerHTML = window.DOMPurify
      ? window.DOMPurify.sanitize(html, { USE_PROFILES: { html: true } })
      : html;
    if (window.renderMathInElement) {
      window.renderMathInElement(view, {
        delimiters: [
          { left: '$$', right: '$$', display: true },
          { left: '$', right: '$', display: false },
          { left: '\\(', right: '\\)', display: false },
        ],
        throwOnError: false,
      });
    }
    body.append(view);
  } else if (b.type === 'formula') {
    const view = make('div', 'formula-preview');
    if (window.katex) {
      window.katex.render(b.text || '', view, { displayMode: true, throwOnError: false });
    } else {
      view.textContent = b.text || '';
    }
    body.append(view);
    if (b.caption) body.append(make('p', 'caption', b.caption));
  } else if (b.type === 'code') {
    const pre = make('pre', 'code-preview');
    pre.append(make('code', '', b.text || ''));
    body.append(pre);
    if (b.caption) body.append(make('p', 'caption', b.caption));
  } else if (b.type === 'interactive') {
    const box = make('div', 'ib-host');
    if (b.title) box.append(make('h3', 'ib-title', b.title));
    const mount = make('div');
    box.append(mount);
    body.append(box);
    const dispose = mountInteractiveBlock(mount, b.scene || 'quadrotor-hardware');
    if (typeof dispose === 'function') cleanups.push(dispose);
  } else if (b.type === 'planning') {
    const box = make('div', 'ib-host');
    if (b.title) box.append(make('h3', 'ib-title', b.title));
    const mount = make('div');
    box.append(mount);
    body.append(box);
    const dispose = mountPlanningSandbox(mount, b);
    if (typeof dispose === 'function') cleanups.push(dispose);
  } else if (b.type === 'flight') {
    const box = make('div', 'ib-host');
    if (b.title) box.append(make('h3', 'ib-title', b.title));
    if (b.allow_submit === false) {
      // Chapter 2 non-graded hover code preview
      const pre = make('pre', 'code-preview');
      pre.append(make('code', '', b.code || ''));
      box.append(pre);
      body.append(box);
      return;
    }
    const mount = make('div');
    box.append(mount);
    body.append(box);
    const dispose = mountMissionPlayback(mount, b, runData);
    if (typeof dispose === 'function') cleanups.push(dispose);
  }
}

function renderPage() {
  for (const fn of cleanups) {
    try { fn(); } catch {}
  }
  cleanups = [];

  const p = currentPage();
  const idx = course.pages.indexOf(p);
  $('lesson-index').textContent = `第 ${idx + 1} 课`;
  $('page-heading').textContent = p.title;
  $('page-progress').textContent = `${idx + 1} / ${course.pages.length}`;
  $('page-progress-top').textContent = `第 ${idx + 1} / ${course.pages.length} 课`;
  $('previous-page').disabled = idx === 0;
  $('next-page').disabled = idx === course.pages.length - 1;

  const blocksEl = $('blocks');
  blocksEl.replaceChildren();
  for (const b of p.blocks) {
    const card = make('section', 'content-block');
    const body = make('div', 'block-body');
    renderBlock(b, body);
    card.append(body);
    blocksEl.append(card);
  }
  renderMenu();
}

function navigate(id) {
  if (!course.pages.some((p) => p.id === id)) return;
  pageId = id;
  history.replaceState(null, '', '#' + id);
  renderPage();
  window.scrollTo({ top: 0, behavior: 'auto' });
}

async function init() {
  const [cRes, rRes] = await Promise.all([
    fetch('./data/course.json'),
    fetch('./data/mission-run.json'),
  ]);
  course = await cRes.json();
  runData = await rRes.json();

  $('course-title-label').textContent = course.title;
  document.title = `SIM LAB · ${course.title}`;

  const hash = location.hash.replace(/^#/, '');
  pageId = course.pages.some((p) => p.id === hash) ? hash : course.pages[0].id;
  renderPage();

  $('previous-page').onclick = () => {
    const i = course.pages.indexOf(currentPage());
    if (i > 0) navigate(course.pages[i - 1].id);
  };
  $('next-page').onclick = () => {
    const i = course.pages.indexOf(currentPage());
    if (i < course.pages.length - 1) navigate(course.pages[i + 1].id);
  };
  $('mobile-course-nav').onclick = () => {
    document.querySelector('.course-nav')?.classList.toggle('v2-open');
  };
  addEventListener('hashchange', () => {
    const h = location.hash.replace(/^#/, '');
    if (h && h !== pageId) navigate(h);
  });
}

void init();
