import { editProject, askForm, describeEnvironment } from './project-editor.mjs';
let PARAMETERS, PARAMS_BY_ALGORITHM, DEFAULTS;
const C = (id) => document.getElementById(id);
const make = (tag, cls = '', text = '') => { const e = document.createElement(tag); e.className = cls; e.textContent = text; return e; };
const uid = () => crypto.randomUUID().replaceAll('-', '').slice(0, 12);
const labels = { markdown: '文字', image: '图片', video: '视频', formula: '公式', code: '示例代码', interactive: '三维交互', workspace: '容器实验', experiment: '实验', planning: '实验', flight: '实验' };
let interactiveCleanups = [];
let environments = [];
let environmentVersions = [];
const runtimeFor = (b) => ({ experiment: 'arm', planning: 'navigation', flight: 'flight' }[b.type]);
const defaultFlightCode = 'def mission(drone):\n    drone.takeoff(2)\n    drone.hold(3)\n    drone.goto(2, 0, 2)\n    drone.land()\n';
let inviteText = '';
const defaultCode = "def control(state):\n    target = [0.6, -0.4]\n    if state['t'] < 0.02:\n        print('控制器启动')\n    return [30*(target[i]-state['qpos'][i])-4*state['qvel'][i]\n            for i in range(2)]\n";
let lessonCourse, pageId = '', selectedBlock = '', courseList = [], studentMode = new URLSearchParams(location.search).get('view') === 'student';
let guestFlightCourse = '', classroomV2 = false;
const publicPreview = () => !accountUser && !!lessonCourse && guestFlightCourse === lessonCourse.id;
const previewBlock = (b) => publicPreview() && b.type === 'flight' && ['px4-hover-lab', 'px4-waypoint-lab'].includes(b.id);
let accountUser = null;
const accountEditable = new Set();
let courseKeys = {}, modified = false, mutation = 0, saving = false, activeLab = null, labBusy = false, courseSettingsOpen = false, feedbackTimer = 0;
try {
    courseKeys = JSON.parse(localStorage.getItem('simlab.course.keys') || '{}');
}
catch { }
const navigationRestoreKey = 'simlab.course.navigation.v2';
function forgetNavigation() { sessionStorage.removeItem(navigationRestoreKey); }
const editable = () => !!lessonCourse && !studentMode && accountUser?.role !== 'student' && (accountEditable.has(lessonCourse.id) || !!courseKeys[lessonCourse.id]);
const currentPage = () => lessonCourse.pages.find(p => p.id === pageId);
const selected = () => currentPage().blocks.find(b => b.id === selectedBlock);
const guard = (fn) => () => { Promise.resolve().then(fn).catch(e => feedback(String(e), true)); };
function feedback(text, bad = false) { clearTimeout(feedbackTimer); C('feedback').hidden = !text; C('feedback').textContent = text; C('feedback').dataset.error = String(bad); if (text && !bad)
    feedbackTimer = window.setTimeout(() => C('feedback').hidden = true, 3500); }
function reveal(element) { if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
    element.animate([{ opacity: .35, transform: 'translateY(9px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 300, easing: 'cubic-bezier(.22,1,.36,1)' }); }
async function cApi(path, options = {}) {
    if (!path.startsWith('/api/'))
        throw Error('接口路径无效');
    const headers = new Headers(options.headers);
    const token = lessonCourse && courseKeys[lessonCourse.id];
    if (token && !headers.has('Authorization'))
        headers.set('Authorization', 'Bearer ' + token);
    const response = await fetch(path, { ...options, headers });
    const body = await response.json();
    if (!response.ok) {
        const e = new Error(typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail));
        e.status = response.status;
        throw e;
    }
    return body;
}
function cacheDraft() { try {
    localStorage.setItem('simlab.course.draft.' + lessonCourse.id, JSON.stringify({ revision: lessonCourse.revision, document: lessonCourse }));
}
catch {
    feedback('浏览器草稿空间不足，请及时保存课程。', true);
} }
function changed() { modified = true; mutation++; cacheDraft(); chromeState(); }
function syncUrl() { const p = new URLSearchParams({ course: lessonCourse.id, page: pageId }); if (studentMode)
    p.set('view', 'student'); history.replaceState(null, '', './courses.html?' + p); }
function chromeState() {
    C('course-progress-v2').hidden = !classroomV2 || !editable();
    C('course-delete-v2').hidden = !classroomV2 || !editable() || lessonCourse.deleted;
    C('course-restore-v2').hidden = !classroomV2 || !editable() || !lessonCourse.deleted;
    syncLabExit();
    const edit = editable();
    document.body.classList.toggle('editing', edit);
    document.body.classList.toggle('reading', !edit);
    C('course-heading').textContent = lessonCourse.title;
    C('edit-mode').classList.toggle('selected', !studentMode);
    C('learn-mode').classList.toggle('selected', studentMode);
    C('edit-mode').hidden = !editable() && !accountEditable.has(lessonCourse.id) && !courseKeys[lessonCourse.id];
    C('course-more').hidden = studentMode;
    C('mode-switch').hidden = accountUser?.role === 'student' || (!accountEditable.has(lessonCourse.id) && !courseKeys[lessonCourse.id]);
    C('role-home').textContent = ['teacher', 'admin'].includes(accountUser?.role || '') ? '我的课程' : accountUser?.role === 'student' ? '课程' : '返回首页';
    C('course-role').textContent = accountUser ? ({ admin: '系统管理员', teacher: '教师', student: '学生' }[accountUser.role]) + ' · ' + accountUser.name : '未登录';
    C('course-role').title = C('course-role').textContent || '';
    C('save-course').hidden = !edit || !modified;
    C('save-course').disabled = saving || !modified;
    C('copy-course').hidden = (!!guestFlightCourse && !accountUser) || edit || accountUser?.role === 'student' || (studentMode && !['teacher', 'admin'].includes(accountUser?.role || ''));
    C('copy-course').textContent = '复制课程';
    C('copy-course').classList.toggle('primary', !edit);
    C('new-course').hidden = studentMode || !['teacher', 'admin'].includes(accountUser?.role || '');
    C('share-course').hidden = !accountEditable.has(lessonCourse.id) || !lessonCourse.is_published;
    C('publish-course').hidden = !edit || (classroomV2 && !!lessonCourse.deleted);
    C('publish-course').textContent = lessonCourse.is_published ? (lessonCourse.published_revision === lessonCourse.revision && !modified ? '已发布' : '更新发布') : '发布课程';
    C('withdraw-course').hidden = !edit || !lessonCourse.is_published;
    C('share-course').textContent = accountEditable.has(lessonCourse.id) ? '发给学生' : '分享示例';
    C('share-course').setAttribute('aria-label', accountEditable.has(lessonCourse.id) ? '发给学生' : '分享示例');
    C('course-settings').hidden = !edit || !courseSettingsOpen;
    C('toggle-course-settings').hidden = !edit;
    C('add-page').hidden = !edit;
    C('add-block-panel').hidden = !edit;
    C('delete-page').hidden = !edit;
    C('delete-page').disabled = lessonCourse.pages.length <= 1 || labBusy;
    C('page-title').hidden = !edit;
    C('page-heading').hidden = edit;
    C('save-status').hidden = !edit;
    C('save-status').textContent = saving ? '保存中…' : modified ? '未保存' : '已保存';
    C('save-status').title = '版本 ' + lessonCourse.revision;
    if (document.activeElement !== C('course-title'))
        C('course-title').value = lessonCourse.title;
    if (document.activeElement !== C('course-description'))
        C('course-description').value = lessonCourse.description;
}
function renderMenu() {
    document.querySelector('.course-nav')?.classList.remove('v2-open');
    const menu = C('page-list');
    menu.replaceChildren();
    C('page-count').textContent = lessonCourse.pages.length + ' 页';
    lessonCourse.pages.forEach((p, index) => {
        const row = make('div', 'page-item' + (p.id === pageId ? ' active' : ''));
        row.setAttribute('role', 'listitem');
        row.dataset.pageId = p.id;
        row.draggable = editable() && !labBusy;
        row.tabIndex = 0;
        row.setAttribute('aria-current', String(p.id === pageId));
        row.append(make('span', 'page-number', String(index + 1).padStart(2, '0')), make('span', 'page-name', p.title));
        row.onclick = guard(() => navigatePage(p.id));
        row.onkeydown = e => { if (e.key === 'Enter')
            guard(() => navigatePage(p.id))(); };
        if (editable()) {
            const arrows = make('span', 'page-arrows');
            for (const [delta, symbol] of [[-1, '↑'], [1, '↓']]) {
                const b = make('button', '', symbol);
                b.setAttribute('aria-label', (delta < 0 ? '上移' : '下移') + p.title);
                b.disabled = labBusy || index + delta < 0 || index + delta >= lessonCourse.pages.length;
                b.onclick = e => { e.stopPropagation(); reorderPage(index, index + delta); };
                arrows.append(b);
            }
            row.append(arrows, make('span', 'drag-handle', '⠿'));
        }
        row.ondragstart = e => { if (!editable() || labBusy) {
            e.preventDefault();
            return;
        } e.dataTransfer.setData('text/plain', p.id); };
        row.ondragover = e => { if (editable() && !labBusy) {
            e.preventDefault();
            row.classList.add('drag-over');
        } };
        row.ondragleave = () => row.classList.remove('drag-over');
        row.ondrop = e => { e.preventDefault(); row.classList.remove('drag-over'); if (!editable() || labBusy)
            return; const from = lessonCourse.pages.findIndex(x => x.id === e.dataTransfer.getData('text/plain')); if (from >= 0)
            reorderPage(from, index); };
        menu.append(row);
    });
}
function reorderPage(from, to) { if (from === to)
    return; const [page] = lessonCourse.pages.splice(from, 1); lessonCourse.pages.splice(to, 0, page); changed(); renderMenu(); pageHead(); }
function pageHead() { const p = currentPage(), i = lessonCourse.pages.indexOf(p); C('lesson-index').textContent = '第 ' + (i + 1) + ' 课'; C('page-heading').textContent = p.title; if (document.activeElement !== C('page-title'))
    C('page-title').value = p.title; C('page-progress').textContent = (i + 1) + ' / ' + lessonCourse.pages.length; C('previous-page').disabled = i === 0 || labBusy; C('next-page').disabled = i === lessonCourse.pages.length - 1 || labBusy; }
async function navigatePage(id) { if (labBusy)
    throw Error('实验正在启动或回收，请稍候'); if (id === pageId)
    return; await closeLab(); pageId = id; selectedBlock = ''; syncUrl(); renderDocument(); renderMenu(); window.scrollTo({ top: 0, behavior: 'auto' }); reveal(C('blocks')); }
function safeMedia(src) { try {
    const u = new URL(src, location.origin);
    return ['http:', 'https:'].includes(u.protocol) ? u.href : '';
}
catch {
    return '';
} }
function renderBlockBody(b, body) {
    body.replaceChildren();
    if (b.type === 'markdown') {
        let markdown = b.text || '';
        if (publicPreview()) {
            markdown = markdown.replaceAll('运行代码', '运行任务').replace('把 `target` 从 `2.0` 改成 `3.0`', '把飞行任务从 **2 米悬停** 切换为 **3 米悬停**').replace('把列表改成 `(3, 0) → (1, 2) → (0, 0)`，保持高度不变', '切换到 **三角形航线** `(3, 0) → (1, 2) → (0, 0)`，高度仍为 2 米').replace(/^4\. 点 \*\*交给老师\*\*.*$/gm, '4. 看完日志，点右上角 **退出实验** 回到课页。');
        }
        const view = make('div', 'markdown');
        view.innerHTML = DOMPurify.sanitize(marked.parse(markdown, { async: false }), { USE_PROFILES: { html: true }, FORBID_TAGS: ['style', 'iframe', 'form', 'input', 'button', 'video', 'audio'], FORBID_ATTR: ['style', 'id', 'name', 'srcset'] });
        renderMathInElement(view, { delimiters: [{ left: '$$', right: '$$', display: true }, { left: '$', right: '$', display: false }, { left: '\\(', right: '\\)', display: false }], throwOnError: false, trust: false, maxExpand: 1000 });
        body.append(view);
        if (!b.text?.trim() && editable())
            view.append(make('span', 'empty-text', '点击编辑文字'));
    }
    else if (b.type === 'image' || b.type === 'video') {
        const src = b.src && safeMedia(b.src);
        if (src) {
            const media = b.type === 'image' ? make('img', 'media-image') : make('video', 'media-video');
            media.src = src;
            if (media instanceof HTMLImageElement) {
                media.alt = b.caption || '课程图片';
                media.loading = 'lazy';
            }
            else {
                media.controls = true;
                media.preload = 'metadata';
            }
            media.onerror = () => { if (!body.querySelector('.media-error'))
                body.append(make('p', 'media-error', '媒体加载失败，请检查地址或文件格式。')); };
            body.append(media);
        }
        else
            body.append(make('div', 'empty-media', b.type === 'image' ? '添加图片' : '添加视频'));
        if (b.caption)
            body.append(make('p', 'caption', b.caption));
    }
    else if (b.type === 'formula') {
        const view = make('div', 'formula-preview');
        try {
            katex.render(b.text || '', view, { displayMode: true, throwOnError: false, trust: false, maxExpand: 1000 });
        }
        catch (e) {
            view.textContent = String(e);
        }
        body.append(view);
        if (b.caption)
            body.append(make('p', 'caption', b.caption));
    }
    else if (b.type === 'code') {
        const pre = make('pre', 'code-preview');
        pre.append(make('code', '', b.text || ''));
        body.append(pre);
        if (b.caption)
            body.append(make('p', 'caption', b.caption));
    }
    else if (b.type === 'interactive') {
        const box = make('div', 'ib-host');
        if (b.title)
            box.append(make('h3', 'ib-title', b.title));
        const mount = make('div');
        box.append(mount);
        body.append(box);
        const sceneKey = b.scene || 'quadrotor-hardware';
        // @ts-ignore Shared buildless interactive 3D module.
        void import('./flight/interactive-blocks.mjs').then((mod) => {
            if (!mount.isConnected)
                return;
            const dispose = mod.mountInteractiveBlock(mount, sceneKey);
            if (typeof dispose === 'function')
                interactiveCleanups.push(dispose);
        }).catch(e => { mount.textContent = '三维交互加载失败：' + String(e); });
    }
    else if (b.type === 'workspace') {
        const card = make('div', 'experiment-card');
        card.dataset.experiment = b.id;
        card.append(make('h3', '', b.title || 'ROS 系统实验'));
        const actions = make('div', 'experiment-actions');
        const start = make('button', 'primary', editable() ? '试做实验' : '开始实验');
        start.dataset.launch = b.id;
        start.disabled = labBusy;
        start.onclick = e => { e.stopPropagation(); guard(() => launchWorkspace(b))(); };
        actions.append(start);
        card.append(actions);
        body.append(card);
    }
    else if (['flight', 'planning', 'experiment'].includes(b.type)) {
        const card = make('div', 'experiment-card');
        card.dataset.experiment = b.id;
        card.append(make('h3', '', b.title || environments.find(e => e.block_type === b.type)?.name || '实验'));
        const actions = make('div', 'experiment-actions');
        const demo = make('button', editable() ? 'primary' : '', editable() ? '开始演示' : '观看演示');
        demo.disabled = labBusy;
        demo.onclick = e => { e.stopPropagation(); guard(() => launchExperiment(b, editable() ? 'teacher' : 'observe'))(); };
        const start = make('button', editable() ? '' : 'primary', editable() ? '试做实验' : accountUser || previewBlock(b) ? '开始实验' : '登录后实验');
        start.dataset.launch = b.id;
        start.disabled = labBusy || (lessonCourse.is_published === false && !accountEditable.has(lessonCourse.id));
        start.onclick = e => { e.stopPropagation(); guard(() => launchExperiment(b, 'student'))(); };
        if (!previewBlock(b))
            actions.append(demo);
        actions.append(start);
        if (previewBlock(b) && b.code) {
            const sample = make('details', 'lesson-results');
            sample.append(make('summary', '', '本课代码'), make('pre', 'code-preview', b.code));
            card.append(sample);
        }
        card.append(actions);
        body.append(card);
        if (previewBlock(b)) {
            const login = make('a', 'caption', '登录后编程和提交');
            login.href = './?' + new URLSearchParams({ role: 'student', return: location.pathname + location.search });
            body.append(login);
        }
    }
    if (['experiment', 'planning', 'flight'].includes(b.type) && b.allow_submit !== false)
        appendResults(b, body);
}
function draftKey(bid) { return accountUser?.role === 'student' ? `simlab.student.code.${accountUser.id}.${lessonCourse.id}.${bid}` : ''; }
async function studentCode(b) { const key = draftKey(b.id); if (!key)
    return b.code || defaultCode; try {
    const draft = localStorage.getItem(key);
    if (draft !== null)
        return draft;
}
catch { } if (lessonCourse.can_submit) {
    const own = await cApi(`/api/courses/${lessonCourse.id}/results/${b.id}`);
    if (own.items[0] && typeof own.items[0].code === 'string')
        return own.items[0].code;
} return b.code || defaultCode; }
function appendResults(b, body) {
    if ((studentMode && ['teacher', 'admin'].includes(accountUser?.role || '')) || !accountUser || (!accountEditable.has(lessonCourse.id) && !lessonCourse.can_submit))
        return;
    const details = make('details', 'lesson-results');
    details.onclick = e => e.stopPropagation();
    const summary = make('summary', '', ['teacher', 'admin'].includes(accountUser.role) ? '学生结果' : '已交回的结果');
    details.append(summary);
    details.ontoggle = () => { if (!details.open)
        return; guard(async () => { const data = await cApi(`/api/courses/${lessonCourse.id}/results/${b.id}`); details.replaceChildren(summary); if (!data.items.length) {
        details.append(make('p', 'tip', accountUser.role === 'teacher' ? '还没有学生交回结果。' : '还没有交回结果。'));
        return;
    } for (const row of data.items) {
        const entry = make('details', 'result-entry');
        entry.append(make('summary', '', `${row.name} · ${new Date(row.updated * 1000).toLocaleString('zh-CN')}`));
        if (row.code) {
            entry.append(make('p', 'tip', row.result.code_status || ''), make('pre', 'student-source', row.code));
        }
        const result = row.result;
        if (result.job_message)
            entry.append(make('p', 'tip', result.job_message));
        entry.append(make('p', 'tip', `仿真 ${Number(result.simulation_time || 0).toFixed(2)} s${result.status ? ' · ' + ({ arrived: '到达目标', stuck: '停滞', timeout: '超时', running: '运行中', ready: '尚未运行', found: '找到路径' }[result.status] || result.status) : ''}`));
        const raw = make('details', 'result-raw');
        raw.append(make('summary', '', '详细记录'), make('pre', 'result-data', JSON.stringify(result, null, 2)));
        entry.append(raw);
        details.append(entry);
    } })(); };
    body.append(details);
}
function renderDocument() {
    for (const fn of interactiveCleanups) {
        try {
            fn();
        }
        catch { }
    }
    interactiveCleanups = [];
    chromeState();
    pageHead();
    const blocks = C('blocks');
    blocks.replaceChildren();
    if (editable() && !currentPage().blocks.length)
        blocks.append(make('p', 'empty-note', '先写下实验要求，再添加一个实验。'));
    currentPage().blocks.forEach((b, index) => {
        const card = make('section', 'content-block' + (b.id === selectedBlock ? ' selected' : ''));
        card.dataset.blockId = b.id;
        if (editable()) {
            const bar = make('div', 'block-bar');
            bar.append(make('span', '', labels[b.type]));
            const actions = make('span');
            for (const [delta, label] of [[-1, '上移'], [1, '下移'], [0, '删除']]) {
                const button = make('button', '', label);
                button.setAttribute('aria-label', label + '内容块 ' + (index + 1));
                button.disabled = labBusy || (delta !== 0 && (index + delta < 0 || index + delta >= currentPage().blocks.length));
                button.onclick = e => { e.stopPropagation(); guard(async () => { await closeLab(); const list = currentPage().blocks; if (delta === 0) {
                    list.splice(index, 1);
                    if (selectedBlock === b.id)
                        selectedBlock = '';
                }
                else {
                    const [item] = list.splice(index, 1);
                    list.splice(index + delta, 0, item);
                } changed(); renderDocument(); })(); };
                actions.append(button);
            }
            bar.append(actions);
            card.append(bar);
            card.onclick = () => { selectedBlock = b.id; for (const item of blocks.children)
                item.classList.toggle('selected', item.dataset.blockId === b.id); renderInspector(); };
        }
        const body = make('div', 'block-body');
        renderBlockBody(b, body);
        card.append(body);
        blocks.append(card);
    });
    renderInspector();
}
function refreshSelected() { const b = selected(); if (!b)
    return; if (activeLab?.blockId === b.id)
    return; const body = document.querySelector(`[data-block-id="${b.id}"] .block-body`); if (body)
    renderBlockBody(b, body); }
function field(parent, label, value, onChange, multiline = false, mono = false) {
    const wrap = make('label', '', label), input = multiline ? make('textarea', mono ? 'mono' : '') : make('input');
    input.value = value;
    input.setAttribute('aria-label', label);
    input.addEventListener('input', () => { onChange(input.value); changed(); refreshSelected(); });
    wrap.append(input);
    parent.append(wrap);
    return input;
}
function courseParameters(panel, b) {
    const keys = b.type === 'planning' ? PARAMS_BY_ALGORITHM[b.algorithm || 'vff'] : ['target', 'kp', 'kd', 'gravity'];
    const opened = b.editable_params ?? (b.type === 'planning' ? keys.slice(0, 3) : ['target', 'kp', 'kd']);
    const group = make('fieldset', 'experiment-scope');
    group.append(make('legend', '', '实验中可调整'));
    for (const key of keys) {
        const label = make('label', 'check', b.type === 'planning' ? PARAMETERS[key][0] : { target: '目标角度', kp: 'Kp', kd: 'Kd', gravity: '重力' }[key]), input = make('input');
        input.type = 'checkbox';
        input.checked = opened.includes(key);
        input.setAttribute('aria-label', '开放 ' + label.textContent);
        input.onchange = () => { b.editable_params = keys.filter(k => k === key ? input.checked : (b.editable_params ?? opened).includes(k)); changed(); };
        label.prepend(input);
        group.append(label);
    }
    panel.append(group);
    if (b.type === 'planning')
        for (const key of keys) {
            const [name, unit, min, max, step] = PARAMETERS[key];
            const input = field(panel, name + ' 初始值' + (unit ? ' / ' + unit : ''), String(b.params?.[key] ?? DEFAULTS[key]), v => { b.params ??= {}; b.params[key] = Number(v); });
            input.type = 'number';
            input.min = String(min);
            input.max = String(max);
            input.step = String(step);
        }
}
C('submit-flight-v2').onclick = guard(async () => {
    const lab = activeLab;
    if (!lab?.flight)
        return;
    const path = '/api/v2/courses/' + lessonCourse.id + '/runs/' + lab.blockId;
    const pinned = await cApi(path);
    const options = pinned.items.map((r) => [r.id, new Date(r.created * 1000).toLocaleTimeString('zh-CN') + ' · ' + (r.evidence.status === 'completed' ? '已完成' : '已记录')]);
    if (!options.length)
        throw Error('请先运行实验');
    const value = await askForm('提交实验', [{ name: 'run_id', label: '运行记录', options }, { name: 'explanation', label: '你的解释', type: 'textarea' }], '提交');
    if (value) {
        await cApi(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
        feedback('已交给老师');
        lab.frame.contentWindow?.postMessage({ type: 'lesson.handed-in', ok: true }, location.origin);
    }
});
function syncLabExit() {
    C('submit-flight-v2').hidden = !(classroomV2 && activeLab?.flight && activeLab.info.role === 'control' && lessonCourse.can_submit && activeLab.info.allow_submit !== false);
    C('exit-lab').hidden = !activeLab;
    C('exit-lab').textContent = activeLab?.info.role === 'observe' ? '退出观看' : '退出实验';
}
C('exit-lab').onclick = guard(() => closeLab());
function renderInspector() {
    syncLabExit();
    const panel = C('block-editor');
    panel.replaceChildren();
    const b = selected();
    const visible = editable() && !!b;
    C('inspector').hidden = !visible;
    document.body.classList.toggle('has-selection', visible);
    if (!b || !visible)
        return;
    C('inspector-heading').textContent = labels[b.type];
    if (activeLab?.blockId === b.id) {
        panel.append(make('p', 'readonly-note', '结束实验后可编辑配置。'));
        return;
    }
    if (b.type === 'markdown')
        field(panel, 'Markdown 内容', b.text || '', v => b.text = v, true);
    if (b.type === 'formula')
        field(panel, 'LaTeX 公式', b.text || '', v => b.text = v, true);
    if (b.type === 'code') {
        field(panel, '语言标记', b.language || 'python', v => b.language = v);
        field(panel, '代码内容', b.text || '', v => b.text = v, true, true);
    }
    if (b.type === 'interactive') {
        field(panel, '模块标题', b.title || '', v => b.title = v);
        const label = make('label', '', '交互模型'), select = make('select');
        for (const [val, name] of [
            ['quadrotor-hardware', '四旋翼硬件拆解与受力机理'],
            ['airhust-power-signal-flow', '反扭配平、倾转掉高与强弱电脉冲拓扑'],
            ['airhust-ros-build-debug', 'Catkin构建排错、ROS日志分流与第一关停障'],
            ['airhust-sitl-loop', 'Gazebo+PX4+MAVROS+RViz 四进程闭环透视'],
            ['airhust-gazebo-sdf-lab', 'Gazebo传感器SDF组装与雷达自遮挡透视'],
            ['airhust-ros-loop', 'ROS/MAVROS 20Hz 闭环消息流与回调透视'],
            ['quadrotor-control', '双坐标系变换与四环串级抗风 PID'],
            ['airhust-circle-mask', 'type_mask 12位掩码与三种绕圈方案对比'],
            ['airhust-camera-matrix-servo', '针孔相机齐次变换矩阵链与下视靶标伺服'],
            ['airhust-yolo-lab', 'YOLO 归一化标注、IoU/NMS 与训练指标诊断'],
            ['airhust-pcl-pipeline', 'PCL 房间三维点云五级滤波与欧氏聚类'],
            ['airhust-ring-matching', '三维点云 RANSAC 平面投影与模板匹配穿环'],
            ['airhust-lidar-apf', '三维点云切片、双圈势场法与圆锥切线绕障'],
            ['uav-cspace-pruning', '三维 C-Space 安全膨胀与激光视线剪枝'],
            ['airhust-ego-bspline', 'EGO-Planner 无ESDF引导路径与B样条推离'],
            ['airhust-flight-sop-sim2real', '四人机组实飞SOP与Sim-to-Real六层排障'],
            ['airhust-stage5-arena', '第五关 17x8m 多模态融合赛场三维全景沙盘'],
            ['uav-fsm-flow', 'mission_num 状态机控制流与异常推演'],
            ['uav-arena-inspector', '综合任务场地三维蓝图与三文件架构映射'],
            ['ur5-kinematics-tf', 'UR5 六轴正运动学与 TF 连杆浏览器'],
            ['ur5-camera-calibration', '相机内参光学建模与畸变拆分实验室'],
            ['ur5-handeye-tf', 'TF2 坐标树与 AX=XB 手眼标定实验室'],
            ['ur5-moveit-planning', 'ArUco 位姿解算与 MoveIt2 笛卡尔规划实验室'],
            ['ur5-visual-grasp', 'UR5 多目标视觉分拣与参数诊断实验台'],
        ]) {
            const o = make('option', '', name);
            o.value = val;
            select.append(o);
        }
        select.value = b.scene || 'quadrotor-hardware';
        select.onchange = () => { b.scene = select.value; changed(); refreshSelected(); };
        label.append(select);
        panel.append(label);
    }
    if (b.type === 'workspace') {
        field(panel, '实验标题', b.title || '', v => b.title = v);
        const label = make('label', '', '容器环境'), select = make('select');
        for (const [val, name] of [['ros-noetic', 'ROS 1 Catkin'], ['px4-sitl', 'PX4 v1.17 SITL']]) {
            const o = make('option', '', name);
            o.value = val;
            select.append(o);
        }
        select.value = b.profile || 'ros-noetic';
        select.onchange = () => { b.profile = select.value; changed(); refreshSelected(); };
        label.append(select);
        panel.append(label);
        field(panel, '初始文件', b.default_file || '', v => b.default_file = v);
    }
    if (['experiment', 'planning', 'flight'].includes(b.type)) {
        const label = make('label', '', '实验环境'), select = make('select');
        select.setAttribute('aria-label', '实验环境');
        const choices = environmentVersions.filter(e => e.runtime === runtimeFor(b));
        for (const env of choices) {
            const option = make('option', '', env.name);
            option.value = env.id;
            select.append(option);
        }
        select.value = b.environment_id || choices[0]?.id || '';
        select.onchange = () => { b.environment_id = select.value; changed(); };
        label.append(select);
        panel.append(label);
        if (classroomV2) {
            const resource = make('button', '', '环境资源');
            resource.onclick = guard(async () => describeEnvironment(await cApi('/api/v2/environments/' + select.value)));
            panel.append(resource);
        }
    }
    if (b.type === 'flight') {
        field(panel, '实验标题', b.title || '', v => b.title = v);
        if (classroomV2)
            projectTools(panel, b, defaultFlightCode);
        else
            field(panel, 'Python 初始任务', b.code || defaultFlightCode, v => b.code = v, true, true);
    }
    if (b.type === 'planning') {
        field(panel, '实验标题', b.title || '', v => b.title = v);
        for (const [key, name, options] of [['algorithm', '算法', ['apf', 'vff', 'vfh', 'dwa', 'dijkstra', 'astar', 'rrt', 'rrtstar']], ['scene', '场景', ['open', 'trap', 'narrow', 'detour', 'random', 'unreachable']]]) {
            const label = make('label', '', name), select = make('select');
            select.setAttribute('aria-label', name);
            const names = { open: '开阔与稀疏障碍', trap: 'U 形局部陷阱', narrow: '窄通道', detour: '大型遮挡', random: '随机障碍', unreachable: '不可达目标', astar: 'A*', rrtstar: 'RRT*' };
            for (const value of options) {
                const option = make('option', '', names[value] || value.toUpperCase());
                option.value = value;
                select.append(option);
            }
            select.value = b[key] || options[0];
            select.onchange = () => { b[key] = select.value; if (key === 'algorithm') {
                b.params = {};
                delete b.editable_params;
            } changed(); refreshSelected(); renderInspector(); };
            label.append(select);
            panel.append(label);
        }
        const input = field(panel, '随机种子', String(b.seed ?? 42), v => b.seed = Number(v));
        input.type = 'number';
        input.min = '0';
        input.max = '4294967295';
        input.step = '1';
        courseParameters(panel, b);
    }
    if (b.type === 'image' || b.type === 'video') {
        field(panel, '媒体地址', b.src || '', v => b.src = v);
        const upload = make('label', 'file-button', '↑ 上传' + labels[b.type]);
        const input = make('input');
        input.type = 'file';
        input.accept = b.type === 'image' ? 'image/png,image/jpeg,image/webp,image/gif' : 'video/mp4,video/webm,video/ogg';
        input.setAttribute('aria-label', '上传' + labels[b.type]);
        upload.append(input);
        panel.append(upload);
        input.onchange = guard(async () => { const file = input.files?.[0]; if (!file)
            return; if (file.size > 50 * 1024 * 1024)
            throw Error('媒体文件最大 50 MiB'); const cid = lessonCourse.id; feedback('上传中…'); const result = await cApi('/api/courses/' + cid + '/assets', { method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file }); if (cid !== lessonCourse.id)
            return; b.src = result.url; changed(); refreshSelected(); renderInspector(); feedback('已上传'); });
    }
    if (['image', 'video', 'formula', 'code'].includes(b.type))
        field(panel, '说明文字', b.caption || '', v => b.caption = v);
    if (b.type === 'experiment') {
        field(panel, '实验标题', b.title || '', v => b.title = v);
        b.settings ??= { target: [0.6, -0.4], kp: 25, kd: 3, gravity: 9.81 };
        for (const [key, name] of [['kp', '控制刚度 Kp'], ['kd', '控制阻尼 Kd'], ['gravity', '重力 m/s²']]) {
            const input = field(panel, name, String(b.settings[key]), v => b.settings[key] = Number(v));
            input.type = 'number';
            input.step = '0.1';
        }
        for (let i = 0; i < 2; i++) {
            const input = field(panel, '关节' + (i + 1) + '目标 rad', String(b.settings.target[i]), v => b.settings.target[i] = Number(v));
            input.type = 'number';
            input.step = '0.1';
        }
        if (classroomV2)
            projectTools(panel, b, defaultCode);
        else
            field(panel, 'Python 初始代码', b.code || defaultCode, v => b.code = v, true, true);
        courseParameters(panel, b);
        const codeLabel = make('label', 'check', '学生可编写 Python'), codeCheck = make('input');
        codeCheck.type = 'checkbox';
        codeCheck.checked = b.allow_code !== false;
        codeCheck.onchange = () => { b.allow_code = codeCheck.checked; changed(); };
        codeLabel.prepend(codeCheck);
        panel.append(codeLabel);
    }
}
function projectTools(panel, b, fallback) {
    const row = make('div', 'v2-actions');
    const edit = make('button', '', '编辑程序'), upload = make('button', '', '上传项目');
    const path = '/api/v2/courses/' + lessonCourse.id + '/projects';
    const commit = (result) => { b.code = result.files[result.entry]; b.program_id = result.id; changed(); feedback('程序已保存到草稿'); };
    edit.onclick = guard(async () => {
        const project = b.program_id ? await cApi(path + '/' + b.program_id) : { entry: 'main.py', files: { 'main.py': b.code || fallback } };
        await editProject(project, async (value) => commit(await cApi(path + '?runtime=' + runtimeFor(b), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) })));
    });
    upload.onclick = guard(async () => {
        const data = await askForm('上传实验项目', [{ name: 'file', label: 'Python 或 ZIP 文件', type: 'file' }, { name: 'entry', label: '入口文件', value: 'main.py' }], '载入');
        if (!data)
            return;
        const query = new URLSearchParams({ name: data.file.name, entry: data.entry, runtime: runtimeFor(b) });
        commit(await cApi(path + '?' + query, { method: 'POST', body: data.file }));
    });
    row.append(edit, upload);
    panel.append(row);
}
let saveInFlight = null;
async function saveCourse() {
    if (saveInFlight) {
        await saveInFlight;
        if (modified)
            return saveCourse();
        return;
    }
    if (!editable() || !modified)
        return;
    const task = performSave();
    saveInFlight = task;
    try {
        await task;
    }
    finally {
        if (saveInFlight === task)
            saveInFlight = null;
    }
    if (modified)
        return saveCourse();
}
async function performSave() {
    if (!editable())
        throw Error('当前无法保存课件');
    const version = mutation, payload = JSON.parse(JSON.stringify(lessonCourse));
    saving = true;
    chromeState();
    try {
        const saved = await cApi('/api/courses/' + lessonCourse.id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        lessonCourse.revision = saved.revision;
        lessonCourse.updated_at = saved.updated_at;
        if (mutation === version) {
            lessonCourse = saved;
            modified = false;
            localStorage.removeItem('simlab.course.draft.' + lessonCourse.id);
        }
        else
            cacheDraft();
        C('reload-course').hidden = true;
        feedback('已保存');
        await refreshCourses();
    }
    catch (e) {
        if (e.status === 409)
            C('reload-course').hidden = false;
        throw e;
    }
    finally {
        saving = false;
        chromeState();
    }
}
async function refreshCourses(initial) { courseList = initial || await cApi('/api/courses'); const select = C('course-select'); select.replaceChildren(); for (const c of courseList) {
    const option = make('option', '', c.title);
    option.value = c.id;
    select.append(option);
} if (lessonCourse)
    select.value = lessonCourse.id; }
async function loadCourse(id, initial) {
    if (labBusy)
        throw Error('实验正在启动或回收，请稍候');
    await closeLab();
    lessonCourse = initial || await cApi('/api/courses/' + id);
    if (lessonCourse.can_edit)
        accountEditable.add(id);
    else
        accountEditable.delete(id);
    modified = false;
    selectedBlock = '';
    C('reload-course').hidden = true;
    if (!studentMode && (courseKeys[id] || accountEditable.has(id))) {
        try {
            const draft = JSON.parse(localStorage.getItem('simlab.course.draft.' + id) || 'null');
            if (draft?.document) {
                if (draft.revision !== lessonCourse.revision) {
                    feedback('服务器课程已有新版本。本地草稿已恢复；请导出草稿并载入最新版本后再修改。', true);
                    C('reload-course').hidden = false;
                }
                else
                    feedback('已恢复此浏览器中尚未保存的草稿。');
                lessonCourse = draft.document;
                modified = true;
            }
        }
        catch {
            feedback('浏览器草稿无法读取，已载入服务器版本。', true);
        }
    }
    const queryPage = new URLSearchParams(location.search).get('page');
    pageId = lessonCourse.pages.some(p => p.id === queryPage) ? queryPage : lessonCourse.pages[0].id;
    C('course-select').value = lessonCourse.id;
    syncUrl();
    renderMenu();
    renderDocument();
    reveal(C('blocks'));
}
async function adoptCourse(body) { await closeLab(); const saved = await cApi('/api/courses', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); courseKeys[saved.id] = saved.edit_token; localStorage.setItem('simlab.course.keys', JSON.stringify(courseKeys)); studentMode = false; feedback('课程已创建'); await refreshCourses(); await loadCourse(saved.id); }
function exportCourse() { const blob = new Blob([JSON.stringify(lessonCourse, null, 2)], { type: 'application/json' }); const a = make('a'); a.href = URL.createObjectURL(blob); a.download = lessonCourse.title.replace(/[\\/:*?"<>|]/g, '_') + '.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
function addContent(kind) { guard(async () => { await closeLab(); const b = { id: uid(), type: kind }; if (kind === 'markdown')
    b.text = '';
else if (kind === 'image' || kind === 'video') {
    b.src = '';
    b.caption = '';
}
else if (kind === 'formula') {
    b.text = '\\tau = K_p (q_{target}-q)-K_d\\dot q';
    b.caption = '';
}
else if (kind === 'code') {
    b.text = defaultCode;
    b.language = 'python';
}
else if (kind === 'interactive') {
    b.title = '四旋翼结构与运动机理';
    b.scene = 'quadrotor-hardware';
}
else if (kind === 'workspace') {
    b.title = 'ROS 系统实验';
    b.profile = 'ros-noetic';
    b.default_file = 'airhust_ws/src/stage1_flight/CMakeLists.txt';
}
else if (kind === 'flight') {
    b.title = 'PX4 飞控实验';
    b.code = defaultFlightCode;
}
else if (kind === 'planning') {
    b.title = '避障与运动规划';
    b.algorithm = 'vff';
    b.scene = 'open';
    b.seed = 42;
}
else {
    b.title = '机械臂实验';
    b.mode = 'student';
    b.code = defaultCode;
    b.settings = { target: [0.6, -0.4], kp: 25, kd: 3, gravity: 9.81 };
} if (['experiment', 'planning', 'flight'].includes(kind)) {
    const env = environmentVersions.find(e => e.runtime === runtimeFor(b));
    if (!env)
        throw Error('这个实验环境尚未就绪');
    b.environment_id = env.id;
} currentPage().blocks.push(b); selectedBlock = b.id; C('add-block-panel').open = false; changed(); renderDocument(); reveal(document.querySelector(`[data-block-id="${b.id}"]`)); C('inspector').scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); })(); }
async function closeLab(allowBusy = false) {
    if (labBusy && !allowBusy)
        throw Error('实验正在启动或回收，请稍候');
    if (!activeLab)
        return;
    const lab = activeLab;
    labBusy = true;
    try {
        lab.frame.contentWindow?.postMessage({ type: 'lesson.dispose' }, location.origin);
        if (!lab.workspace && lab.info.role !== 'observe') {
            const r = await fetch((lab.info.preview ? '/api/preview/labs/' : lab.flight ? '/api/flight/labs/' : '/api/sessions/') + lab.info.session_id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + lab.info.token } });
            if (!r.ok && r.status !== 404)
                throw Error('实验回收尚未确认，请重试');
        }
        if (lab.navigation)
            forgetNavigation();
        activeLab = null;
        lab.frame.remove();
        labBusy = false;
        const b = currentPage().blocks.find(x => x.id === lab.blockId);
        if (b) {
            const body = document.querySelector(`[data-block-id="${b.id}"] .block-body`);
            if (body)
                renderBlockBody(b, body);
        }
    }
    finally {
        labBusy = false;
        renderInspector();
    }
}
async function launchWorkspace(b) {
    if (labBusy)
        throw Error('实验室正在启动');
    labBusy = true;
    try {
        if (modified && editable())
            await saveCourse();
        await closeLab(true);
        labBusy = true;
        const worldId = b.world || 'open-field';
        const robotId = b.robot || 'x500';
        const card = document.querySelector(`[data-experiment="${b.id}"]`);
        card.querySelector('.experiment-actions').replaceChildren();
        const q = new URLSearchParams({ embed: '1', world: worldId, robot: robotId, layout: 'code' });
        if (b.default_file)
            q.set('file', b.default_file);
        const frame = make('iframe', 'experiment-frame flight-frame');
        frame.title = b.title || '实验';
        frame.src = './static/sim/workbench.html?' + q.toString();
        activeLab = { blockId: b.id, frame, info: { session_id: 'static', token: '', kind: 'student', role: 'control' }, code: '', settings: undefined, workspace: true };
        card.append(frame);
        selectedBlock = '';
        renderInspector();
    }
    finally {
        labBusy = false;
    }
}
async function launchExperiment(b, kind) {
    if (classroomV2 && kind === 'student' && accountUser?.role === 'student' && !lessonCourse.can_submit)
        throw Error('请先回到课程列表报名');
    if (kind !== 'observe' && !accountUser && !previewBlock(b)) {
        location.href = './?' + new URLSearchParams({ role: 'student', return: location.pathname + location.search });
        return;
    }
    if (b.type === 'flight')
        return launchFlight(b, kind);
    if (b.type === 'planning')
        return launchNavigation(b, kind);
    return launchLab(b, kind);
}
async function launchFlight(b, kind) {
    if (labBusy)
        throw Error('实验室正在启动');
    labBusy = true;
    let info = null;
    try {
        if (modified && editable())
            await saveCourse();
        await closeLab(true);
        labBusy = true;
        const preview = kind === 'student' && previewBlock(b);
        const path = preview ? `/api/preview/flight/${b.id}` : `/api/courses/${lessonCourse.id}/flight/${b.id}`;
        const access = kind === 'observe' ? await cApi(path + '/live') : await cApi(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind }) });
        if (kind === 'observe' && !access.active)
            throw Error('教师尚未启动这场演示。');
        const labInfo = { ...access, session_id: access.lab_id, kind, role: kind === 'observe' ? 'observe' : 'control', user_role: accountUser?.role, preview_lab: preview ? b.id : undefined };
        info = labInfo;
        const card = document.querySelector(`[data-experiment="${b.id}"]`);
        const code = access.project ? access.project.files[access.project.entry] : kind === 'student' ? await studentCode(b) : b.code || defaultFlightCode;
        card.querySelector('.experiment-actions').replaceChildren();
        const frame = make('iframe', 'experiment-frame flight-frame');
        frame.title = b.title || '实验';
        frame.src = './flight.html?embed=1&scope=' + uid();
        activeLab = { blockId: b.id, frame, info: labInfo, code, settings: undefined, flight: true };
        card.append(frame);
        selectedBlock = '';
        renderInspector();
    }
    catch (e) {
        if (info && info.role !== 'observe')
            await fetch((info.preview ? '/api/preview/labs/' : '/api/flight/labs/') + info.session_id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + info.token } });
        throw e;
    }
    finally {
        labBusy = false;
    }
}
async function launchNavigation(b, kind, restore) {
    if (labBusy)
        throw Error('实验正在启动或回收，请稍候');
    labBusy = true;
    let allocated = null;
    try {
        if (modified && editable())
            await saveCourse();
        await closeLab(true);
        labBusy = true;
        let info;
        if (restore && kind !== 'observe') {
            info = restore.access;
            const r = await fetch('/api/sessions/' + info.session_id + '/model', { headers: { Authorization: 'Bearer ' + info.token } });
            if (!r.ok)
                throw Error('之前的实验已回收，请重新开始');
            const model = await r.json();
            if (model.simulation !== 'navigation' || model.lesson?.course_id !== lessonCourse.id || model.lesson?.block_id !== b.id)
                throw Error('之前的实验不属于当前课程，请重新开始');
        }
        else if (kind === 'observe') {
            const live = await cApi(`/api/courses/${lessonCourse.id}/live/${b.id}`);
            if (!live.active)
                throw Error('教师尚未启动这场演示。');
            info = live;
        }
        else {
            info = await cApi(`/api/courses/${lessonCourse.id}/experiments/${b.id}/sessions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind }) });
            allocated = info;
            if (kind === 'teacher')
                await cApi(`/api/courses/${lessonCourse.id}/live/${b.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session_id: info.session_id, session_token: info.token }) });
        }
        const card = document.querySelector(`[data-experiment="${b.id}"]`);
        const actions = card.querySelector('.experiment-actions');
        actions.replaceChildren();
        const end = make('button', '', kind === 'observe' ? '结束观看' : '结束实验');
        end.setAttribute('aria-label', kind === 'observe' ? '结束观看' : '结束并回收实验');
        end.onclick = e => { e.stopPropagation(); guard(() => closeLab())(); };
        actions.append(end);
        const frame = make('iframe', 'planning-frame experiment-frame');
        frame.title = 'MuJoCo 避障仿真：' + (b.title || '实验');
        frame.src = './planning-embed.html?embed=1&scope=' + uid();
        activeLab = { blockId: b.id, frame, info, code: '', settings: undefined, navigation: true };
        sessionStorage.setItem(navigationRestoreKey, JSON.stringify({ course: lessonCourse.id, page: pageId, block: b.id, kind, studentMode, access: info }));
        card.append(frame);
        selectedBlock = '';
        renderInspector();
    }
    catch (e) {
        if (allocated)
            await fetch('/api/sessions/' + allocated.session_id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + allocated.token } });
        throw e;
    }
    finally {
        labBusy = false;
    }
}
async function launchLab(b, kind = b.mode || 'student') {
    if (labBusy)
        throw Error('实验正在启动或回收，请稍候');
    labBusy = true;
    let allocated = null;
    try {
        if (modified && editable())
            await saveCourse();
        await closeLab(true);
        labBusy = true;
        let info;
        if (kind === 'observe') {
            const live = await cApi(`/api/courses/${lessonCourse.id}/live/${b.id}`);
            if (!live.active)
                throw Error('教师尚未启动这场演示。教师启动后，再点击观看。');
            info = live;
        }
        else {
            info = await cApi(`/api/courses/${lessonCourse.id}/experiments/${b.id}/sessions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind }) });
            info.role = 'control';
            allocated = info;
            if (kind === 'teacher')
                await cApi(`/api/courses/${lessonCourse.id}/live/${b.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session_id: info.session_id, session_token: info.token }) });
        }
        const card = document.querySelector(`[data-experiment="${b.id}"]`);
        card.classList.add('running');
        const actions = card.querySelector('.experiment-actions');
        actions.replaceChildren();
        const end = make('button', '', info.role === 'observe' ? '结束观看' : '结束实验');
        end.setAttribute('aria-label', info.role === 'observe' ? '结束观看' : '结束并回收实验');
        end.onclick = e => { e.stopPropagation(); guard(() => closeLab())(); };
        actions.append(end);
        const loading = make('div', 'lab-loading', '连接中…');
        loading.setAttribute('role', 'status');
        card.append(loading);
        card.setAttribute('aria-busy', 'true');
        const frame = make('iframe', 'experiment-frame');
        frame.title = (info.role === 'observe' ? '只读观看：' : '独立实验：') + (b.title || '机械臂');
        frame.src = './arm.html?embed=1&scope=' + uid();
        activeLab = { blockId: b.id, frame, info, code: kind === 'student' ? await studentCode(b) : b.code || defaultCode, settings: b.settings };
        card.append(frame);
        selectedBlock = '';
        document.querySelectorAll('.content-block.selected').forEach(e => e.classList.remove('selected'));
        renderInspector();
    }
    catch (e) {
        if (allocated)
            await fetch('/api/sessions/' + allocated.session_id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + allocated.token } });
        throw e;
    }
    finally {
        labBusy = false;
    }
}
addEventListener('message', event => {
    if (event.origin !== location.origin || !activeLab || event.source !== activeLab.frame.contentWindow)
        return;
    if (event.data?.type === 'lesson.ready') {
        const blk = currentPage().blocks.find(x => x.id === activeLab.blockId);
        activeLab.frame.contentWindow.postMessage({ type: 'lesson.enter', access: activeLab.info, code: activeLab.code, settings: activeLab.settings, allowSubmit: !!lessonCourse.can_submit && blk?.allow_submit !== false }, location.origin);
    }
    if (event.data?.type === 'navigation.allocated' && activeLab.navigation) {
        const a = event.data.access;
        if (a && typeof a.session_id === 'string' && typeof a.token === 'string' && ['teacher', 'student'].includes(a.kind)) {
            activeLab.info = a;
            sessionStorage.setItem(navigationRestoreKey, JSON.stringify({ course: lessonCourse.id, page: pageId, block: activeLab.blockId, kind: a.kind, studentMode, access: a }));
        }
    }
    if (event.data?.type === 'lesson.code' && accountUser?.role === 'student' && activeLab.info.kind === 'student' && typeof event.data.code === 'string' && new TextEncoder().encode(event.data.code).length <= 65536) {
        try {
            localStorage.setItem(draftKey(activeLab.blockId), event.data.code);
            activeLab.frame.contentWindow?.postMessage({ type: 'lesson.draft-saved', ok: true }, location.origin);
        }
        catch {
            activeLab.frame.contentWindow?.postMessage({ type: 'lesson.draft-saved', ok: false }, location.origin);
            feedback('代码草稿保存失败，请及时交回或复制代码。', true);
        }
    }
    if (event.data?.type === 'lesson.edit-project' && classroomV2 && activeLab.flight && activeLab.info.role === 'control') {
        const frame = activeLab.frame, project = event.data.project;
        guard(() => editProject(project, value => { if (activeLab?.frame === frame)
            frame.contentWindow?.postMessage({ type: 'lesson.project-saved', project: value }, location.origin); }))();
        return;
    }
    if (event.data?.type === 'lesson.hand-in') {
        const lab = activeLab;
        guard(async () => {
            try {
                if (classroomV2 && !lab.flight) {
                    lab.frame.contentWindow?.postMessage({ type: 'lesson.handed-in', ok: false, message: '' }, location.origin);
                    const run = await cApi(`/api/courses/${lessonCourse.id}/results/${lab.blockId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session_id: lab.info.session_id, code: event.data.code, course_revision: lessonCourse.revision }) });
                    const form = await askForm('提交实验', [{ name: 'explanation', label: '你的解释', type: 'textarea' }], '提交');
                    if (form) {
                        await cApi('/api/v2/courses/' + lessonCourse.id + '/runs/' + lab.blockId, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ run_id: run.run_id, ...form }) });
                        feedback('已交给老师');
                        lab.frame.contentWindow?.postMessage({ type: 'lesson.handed-in', ok: true }, location.origin);
                    }
                    return;
                }
                await cApi(lab.flight ? `/api/flight/labs/${lab.info.session_id}/hand-in` : `/api/courses/${lessonCourse.id}/results/${lab.blockId}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(lab.flight ? { Authorization: 'Bearer ' + lab.info.token } : {}) }, body: JSON.stringify({ session_id: lab.info.session_id, code: event.data.code, course_revision: lessonCourse.revision }) });
                lab.frame.contentWindow?.postMessage({ type: 'lesson.handed-in', ok: true }, location.origin);
                feedback('已交给老师');
            }
            catch (e) {
                lab.frame.contentWindow?.postMessage({ type: 'lesson.handed-in', ok: false, message: String(e) }, location.origin);
                throw e;
            }
        })();
    }
    if (event.data?.type === 'lesson.connected') {
        activeLab.frame.parentElement?.querySelector('.lab-loading')?.remove();
        activeLab.frame.parentElement?.setAttribute('aria-busy', 'false');
    }
    if (event.data?.type === 'lesson.closed') {
        const lab = activeLab;
        if (lab.navigation)
            forgetNavigation();
        activeLab = null;
        lab.frame.remove();
        renderDocument();
        feedback('实验已结束');
        return;
    }
    if (event.data?.type === 'lesson.error') {
        activeLab.frame.parentElement?.querySelector('.lab-loading')?.remove();
        activeLab.frame.parentElement?.setAttribute('aria-busy', 'false');
        feedback(String(event.data.message), true);
    }
});
addEventListener('pagehide', () => { if (activeLab?.navigation) {
    activeLab.frame.contentWindow?.postMessage({ type: 'lesson.dispose' }, location.origin);
    return;
} if (activeLab?.info.role === 'control')
    void fetch((activeLab.info.preview ? '/api/preview/labs/' : activeLab.flight ? '/api/flight/labs/' : '/api/sessions/') + activeLab.info.session_id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + activeLab.info.token }, keepalive: true }).catch(() => { }); });
addEventListener('beforeunload', event => { if (modified && editable()) {
    event.preventDefault();
} });
C('new-course').onclick = () => { C('course-more').open = false; C('create-dialog').showModal(); };
C('cancel-create').onclick = () => C('create-dialog').close();
C('toggle-course-settings').onclick = () => { courseSettingsOpen = !courseSettingsOpen; C('course-more').open = false; chromeState(); if (courseSettingsOpen)
    C('course-title').focus(); };
C('close-inspector').onclick = () => { selectedBlock = ''; document.querySelectorAll('.content-block.selected').forEach(e => e.classList.remove('selected')); renderInspector(); };
C('create-form').onsubmit = e => { e.preventDefault(); guard(async () => { C('confirm-create').disabled = true; try {
    const template = C('new-template').value;
    const body = template === 'blank' ? { pages: [{ id: uid(), title: '第一课', blocks: [] }] } : await cApi('/api/courses/' + template);
    body.title = C('new-title').value;
    body.description = body.description || '';
    await adoptCourse(body);
    C('create-dialog').close();
}
finally {
    C('confirm-create').disabled = false;
} })(); };
C('copy-course').onclick = guard(async () => { if (!accountUser) {
    location.href = './?' + new URLSearchParams({ role: 'teacher', return: location.pathname + location.search });
    return;
} await adoptCourse({ ...lessonCourse, title: lessonCourse.title + ' · 我的课程' }); });
C('save-course').onclick = guard(saveCourse);
C('export-course').onclick = exportCourse;
C('reload-course').onclick = guard(async () => { exportCourse(); localStorage.removeItem('simlab.course.draft.' + lessonCourse.id); feedback('已导出草稿，正在载入服务器最新版本。'); await loadCourse(lessonCourse.id); });
C('import-course').onchange = guard(async () => { const file = C('import-course').files?.[0]; if (!file)
    return; if (file.size > 1024 * 1024)
    throw Error('课程 JSON 最大 1 MiB'); await adoptCourse(JSON.parse(await file.text())); C('import-course').value = ''; });
C('course-select').onchange = guard(() => loadCourse(C('course-select').value));
C('course-title').oninput = () => { lessonCourse.title = C('course-title').value; changed(); };
C('course-description').oninput = () => { lessonCourse.description = C('course-description').value; changed(); };
C('page-title').oninput = () => { currentPage().title = C('page-title').value; changed(); renderMenu(); };
C('add-page').onclick = guard(async () => { await closeLab(); const p = { id: uid(), title: '未命名页面', blocks: [] }; lessonCourse.pages.push(p); pageId = p.id; selectedBlock = ''; changed(); syncUrl(); renderMenu(); renderDocument(); C('page-title').focus(); });
C('delete-page').onclick = guard(async () => { if (lessonCourse.pages.length <= 1)
    return; await closeLab(); const index = lessonCourse.pages.indexOf(currentPage()); lessonCourse.pages.splice(index, 1); pageId = lessonCourse.pages[Math.max(0, index - 1)].id; selectedBlock = ''; changed(); syncUrl(); renderMenu(); renderDocument(); });
C('previous-page').onclick = guard(() => navigatePage(lessonCourse.pages[lessonCourse.pages.indexOf(currentPage()) - 1].id));
C('next-page').onclick = guard(() => navigatePage(lessonCourse.pages[lessonCourse.pages.indexOf(currentPage()) + 1].id));
for (const [id, mode] of [['edit-mode', false], ['learn-mode', true]])
    C(id).onclick = guard(async () => { if (labBusy)
        throw Error('实验正在启动或回收，请稍候'); await closeLab(); if (mode && modified && editable())
        await saveCourse(); studentMode = mode; syncUrl(); await loadCourse(lessonCourse.id); });
C('share-course').onclick = guard(async () => { if (modified && editable())
    await saveCourse(); if (accountEditable.has(lessonCourse.id)) {
    const invite = await cApi('/api/classroom/courses/' + lessonCourse.id);
    const isUrl = lessonCourse.visibility === 'public';
    const text = isUrl ? `课程「${lessonCourse.title}」\n${location.origin}/courses?${new URLSearchParams({ course: lessonCourse.id, view: 'student' })}` : `加入课程「${lessonCourse.title}」\n${location.origin}/home\n加入码：${invite.join_code}`;
    inviteText = text;
    C('course-join-code').textContent = isUrl ? new URL('./courses.html?', location.href).href + new URLSearchParams({ course: lessonCourse.id, view: 'student' }) : (invite.join_code || '');
    C('course-join-code').dataset.url = String(isUrl);
    C('course-invite').showModal();
    return;
} const url = new URL('./courses.html', location.href); url.search = new URLSearchParams({ course: lessonCourse.id, page: pageId, view: 'student' }).toString(); try {
    await navigator.clipboard.writeText(url.href);
    feedback('链接已复制');
}
catch {
    feedback('学生链接：' + url.href);
} });
function chooseEnvironment(open = false) { const box = C('environment-options'); box.replaceChildren(); for (const environment of environments) {
    const choice = make('button', 'environment-choice', environment.name);
    choice.dataset.environment = environment.id;
    choice.onclick = () => { C('environment-dialog').close(); if (open) {
        window.open(guestFlightCourse && environment.url === '/' ? '/lab/arm' : environment.url, '_blank', 'noopener');
    }
    else
        addContent(environment.block_type); };
    box.append(choice);
} C('environment-dialog').showModal(); }
C('open-labs').onclick = () => { C('course-more').open = false; chooseEnvironment(true); };
for (const [type, label] of Object.entries(labels)) {
    if (type === 'planning' || type === 'flight')
        continue;
    const button = make('button', '', label);
    button.dataset.addType = type;
    button.onclick = () => type === 'experiment' ? chooseEnvironment() : addContent(type);
    C('block-tools').append(button);
}
C('cancel-environment').onclick = () => C('environment-dialog').close();
C('close-invite').onclick = () => C('course-invite').close();
C('copy-course-invite').onclick = guard(async () => { try {
    await navigator.clipboard.writeText(inviteText);
    feedback('邀请已复制');
}
catch {
    feedback('请复制窗口中的加入码。', true);
} });
async function initCourse() {
    const id = new URLSearchParams(location.search).get('course') || document.body.dataset.defaultCourse || 'uav-zero-to-mission';
    const [metadata, core, environmentList, identity, documents, initial] = await Promise.all([
        // @ts-ignore Shared buildless metadata.
        import('./planning/content.mjs'),
        // @ts-ignore Shared algorithm defaults.
        import('./planning/core.mjs'),
        cApi('/api/environments'), cApi('/api/auth/me'), cApi('/api/courses'), cApi('/api/courses/' + id)
    ]);
    ({ PARAMETERS, PARAMS_BY_ALGORITHM } = metadata);
    ({ DEFAULTS } = core);
    environments = environmentList.templates;
    environmentVersions = environmentList.items;
    for (const e of environments) {
        if (!e.template)
            continue;
        const option = make('option', '', e.name);
        option.value = e.template;
        C('new-template').append(option);
    }
    C('new-template').value = 'blank';
    accountUser = identity.user;
    classroomV2 = identity.v2 === true;
    document.body.classList.toggle('v2-course', classroomV2);
    C('mobile-course-nav').hidden = !classroomV2;
    guestFlightCourse = identity.guest_flight || '';
    if (accountUser?.role === 'student' || !accountUser && !!guestFlightCourse)
        studentMode = true;
    await refreshCourses(documents);
    await loadCourse(id, initial);
    try {
        const saved = JSON.parse(sessionStorage.getItem(navigationRestoreKey) || 'null');
        if (saved && saved.course === id && saved.page === pageId && saved.studentMode === studentMode) {
            const b = currentPage().blocks.find(b => b.id === saved.block && b.type === 'planning');
            if (b && (saved.kind !== 'teacher' || editable())) {
                await launchNavigation(b, saved.kind, saved);
                feedback('已恢复实验，点击开始继续');
            }
        }
    }
    catch (e) {
        forgetNavigation();
        feedback(String(e), true);
    }
}
void initCourse().then(() => document.body.classList.remove('loading')).catch(e => { if (e.status === 401) {
    location.href = './?' + new URLSearchParams({ return: location.pathname + location.search });
    return;
} feedback(e.status === 403 ? (['teacher', 'admin'].includes(accountUser?.role || '') ? '这门课不属于当前教师账号，请返回我的课程。' : '请先在首页加入这门课程，再进入学习。') : String(e), true); });
addEventListener('click', event => { if (!C('course-more').contains(event.target))
    C('course-more').open = false; });
C('publish-course').onclick = () => { C('course-visibility').value = lessonCourse.visibility || 'public'; C('publish-dialog').showModal(); };
C('cancel-publish').onclick = () => C('publish-dialog').close();
C('confirm-publish').onclick = guard(async () => { if (modified)
    await saveCourse(); await cApi(`/api/catalog/courses/${lessonCourse.id}/publish`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visibility: C('course-visibility').value }) }); C('publish-dialog').close(); await loadCourse(lessonCourse.id); feedback('课程已发布'); });
C('withdraw-course').onclick = guard(async () => { await cApi(`/api/catalog/courses/${lessonCourse.id}/withdraw`, { method: 'POST' }); await loadCourse(lessonCourse.id); feedback('课程已撤回'); });
C('mobile-course-nav').onclick = () => document.querySelector('.course-nav')?.classList.toggle('v2-open');
C('course-progress-v2').onclick = guard(showProgress);
async function showProgress() {
    const path = '/api/v2/courses/' + lessonCourse.id, data = await cApi(path + '/progress');
    const panel = make('dialog', 'v2-dialog');
    panel.append(make('h2', '', '报名与验收'));
    const close = make('button', '', '关闭');
    close.onclick = () => panel.close();
    panel.append(close);
    panel.append(make('h3', '', '报名名单'));
    for (const row of data.roster) {
        const section = make('section', 'v2-review');
        section.append(make('strong', '', row.name + (row.class_name ? ' · ' + row.class_name : '') + ' · ' + (row.state === 'pending' ? '待审批' : row.state === 'withdrawn' ? '已取消' : row.state === 'rejected' ? '未通过' : row.progress)));
        if (row.state === 'pending')
            for (const approve of [true, false]) {
                const action = make('button', approve ? 'primary' : '', approve ? '批准报名' : '拒绝报名');
                action.onclick = guard(async () => { await cApi(path + '/enrollment/' + row.id, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ approve }) }); panel.close(); await showProgress(); });
                section.append(action);
            }
        panel.append(section);
    }
    panel.append(make('h3', '', '实验作业'));
    for (const row of data.submissions) {
        const item = make('details', 'v2-review');
        item.append(make('summary', '', row.name + ' · ' + { submitted: '待验收', revision: '需订正', passed: '已通过' }[row.status]), make('p', '', row.explanation));
        if (row.feedback)
            item.append(make('p', '', row.feedback));
        for (const [name, code] of Object.entries(row.files || {})) {
            const file = make('details');
            file.append(make('summary', '', name), make('pre', '', String(code)));
            item.append(file);
        }
        const e = row.evidence, evidence = make('details');
        evidence.append(make('summary', '', '运行证据'));
        const state = e.state, samples = e.trajectory || [];
        if (samples.length && state) {
            const max = Math.max(...samples.map(s => -Number(s.position?.z || 0)));
            evidence.append(make('p', '', '最高实测 ' + max.toFixed(2) + ' m · ' + (state.landed === 1 ? '已着陆' : '未记录着陆') + ' · ' + (state.armed ? '已解锁' : '未解锁')));
            const point = state.position;
            if (point)
                evidence.append(make('p', '', '结束位置 N ' + Number(point.x).toFixed(2) + ' m / E ' + Number(point.y).toFixed(2) + ' m'));
            if (e.metrics) {
                const parts = [`航程 ${e.metrics.path_length_m} m`, `耗时 ${e.metrics.duration_s} s`];
                if (e.metrics.min_clearance_m !== undefined)
                    parts.push(e.metrics.collided ? `障碍碰撞（最小净空 ${e.metrics.min_clearance_m} m）` : `最小障碍净空 ${e.metrics.min_clearance_m} m`);
                evidence.append(make('p', '', parts.join(' · ')));
            }
        }
        if (e.logs?.length)
            evidence.append(make('pre', '', e.logs.join('\n')));
        const raw = make('details');
        raw.append(make('summary', '', '原始遥测'), make('pre', '', JSON.stringify(e, null, 2)));
        evidence.append(raw);
        item.append(evidence);
        if (row.status === 'submitted')
            for (const decision of ['passed', 'revision']) {
                const b = make('button', decision === 'passed' ? 'primary' : '', decision === 'passed' ? '通过' : '需订正');
                b.onclick = guard(async () => { const answer = await askForm(b.textContent, [{ name: 'feedback', label: '反馈', type: 'textarea' }]); if (answer) {
                    await cApi(path + '/review/' + row.id, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ decision, ...answer }) });
                    panel.close();
                    await showProgress();
                } });
                item.append(b);
            }
        panel.append(item);
    }
    panel.addEventListener('close', () => panel.remove(), { once: true });
    document.body.append(panel);
    panel.showModal();
}
for (const deleted of [true, false])
    C(deleted ? 'course-delete-v2' : 'course-restore-v2').onclick = guard(async () => {
        const confirm = await askForm(deleted ? '删除课程' : '恢复课程', [], deleted ? '移到回收站' : '恢复');
        if (!confirm)
            return;
        await closeLab();
        await cApi('/api/v2/courses/' + lessonCourse.id + '/archive', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ deleted }) });
        await loadCourse(lessonCourse.id);
    });
