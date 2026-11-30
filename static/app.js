import { editProject, describeEnvironment } from './project-editor.mjs';
// @ts-ignore Local Three.js runtime is intentionally vendored, with no CDN dependency.
import * as THREE from './three.module.min.js';
const $ = (id) => document.getElementById(id);
const notice = (text) => $('notice').textContent = text;
const error = (text) => $('error').textContent = text;
const jobLabels = { queued: '排队中', starting: '启动中', running: '运行中', completed: '已结束', stopped: '已停止', failed: '运行失败', timed_out: '已超时' };
const embedQuery = new URLSearchParams(location.search), embedded = embedQuery.get('embed') === '1';
const accessStorage = embedded ? 'simlab.embed.' + (embedQuery.get('scope') || 'lesson').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) : 'simlab.access';
if (embedded) {
    document.body.classList.add('embedded');
    $('launch').hidden = true;
}
else if (location.pathname === '/lab/arm') {
    fetch('/api/auth/me').then(r => r.json()).then(({ user }) => {
        if (user)
            return;
        $('code-tools').hidden = true;
        const signIn = $('arm-code-login');
        signIn.href = '/home?' + new URLSearchParams({ role: 'student', return: '/lab/arm' });
        signIn.hidden = false;
    }).catch(() => { });
}
let lessonPolicy = null;
let project = null;
let access = null, socket = null, state = null;
let online = false, stale = true, intentional = false, retry = 0, reconnectTimer = 0, lastStateAt = 0, currentEpoch = 0, currentSeq = -1;
let lastLogSeq = 0, lastJobId = null, ackedDraft = 0, draftVersion = 0, modelHash = '';
let buffers = [], samples = [], logs = [];
const pending = new Map();
const metrics = { states: 0, bytes: 0, rtts: [], intervals: [], receivedAcks: 0, appliedAcks: 0, discardedStates: 0, logGaps: 0, connections: 0 };
const scene = new THREE.Scene();
scene.background = new THREE.Color('#f5f5f7');
scene.up.set(0, 0, 1);
const camera = new THREE.PerspectiveCamera(45, 1, .01, 50);
camera.up.set(0, 0, 1);
const renderer = new THREE.WebGLRenderer({ antialias: true });
$('view').append(renderer.domElement);
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
scene.add(new THREE.HemisphereLight(0xddeeff, 0x334455, 2.5));
const light = new THREE.DirectionalLight(0xffffff, 2);
light.position.set(3, -3, 5);
scene.add(light);
const grid = new THREE.GridHelper(6, 30, 0xcbd0d9, 0xe3e5ea);
grid.rotation.x = Math.PI / 2;
scene.add(grid);
const objects = new Map();
let yaw = .8, pitch = .3, radius = 3.4, drag = null;
function resize() { const v = $('view'); renderer.setSize(v.clientWidth, v.clientHeight); camera.aspect = v.clientWidth / v.clientHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize);
resize();
new ResizeObserver(resize).observe($('view'));
renderer.domElement.onpointerdown = (e) => { drag = [e.clientX, e.clientY]; renderer.domElement.setPointerCapture(e.pointerId); };
renderer.domElement.onpointerup = () => drag = null;
renderer.domElement.onpointermove = (e) => { if (drag) {
    yaw -= (e.clientX - drag[0]) * .007;
    pitch = Math.max(-.2, Math.min(1.3, pitch + (e.clientY - drag[1]) * .007));
    drag = [e.clientX, e.clientY];
} };
renderer.domElement.onwheel = (e) => { e.preventDefault(); radius = Math.max(1.5, Math.min(8, radius + e.deltaY * .003)); };
function buildModel(model) {
    modelHash = model.model_hash;
    for (const mesh of objects.values()) {
        scene.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
    }
    objects.clear();
    for (const geom of model.geoms) {
        if (geom.type === 0)
            continue;
        let geometry;
        if (geom.type === 3) {
            geometry = new THREE.CapsuleGeometry(geom.size[0], geom.size[1] * 2, 6, 16);
            geometry.rotateX(Math.PI / 2);
        }
        else if (geom.type === 5) {
            geometry = new THREE.CylinderGeometry(geom.size[0], geom.size[0], geom.size[1] * 2, 24);
            geometry.rotateX(Math.PI / 2);
        }
        else
            geometry = new THREE.SphereGeometry(geom.size[0], 24, 16);
        const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: new THREE.Color(...geom.color.slice(0, 3)), roughness: .45 }));
        objects.set(geom.id, mesh);
        scene.add(mesh);
    }
}
function place(pose, next, mix = 0) {
    const mesh = objects.get(pose.id);
    if (!mesh)
        return;
    const quaternion = (r) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().set(r[0], r[1], r[2], 0, r[3], r[4], r[5], 0, r[6], r[7], r[8], 0, 0, 0, 0, 1));
    mesh.position.fromArray(pose.pos);
    mesh.quaternion.copy(quaternion(pose.rotation));
    if (next) {
        mesh.position.lerp(new THREE.Vector3().fromArray(next.pos), mix);
        mesh.quaternion.slerp(quaternion(next.rotation), mix);
    }
}
function animate() {
    requestAnimationFrame(animate);
    const now = performance.now();
    const nextStale = !online || now - lastStateAt > 500;
    if (nextStale !== stale) {
        stale = nextStale;
        updateButtons();
    }
    if (online) {
        $('connection').textContent = stale ? '状态陈旧' : '已连接';
        $('connection').dataset.online = String(!stale);
    }
    if (!stale && buffers.length) {
        const target = now - 50;
        let a = buffers[0], b = a;
        for (let i = 1; i < buffers.length; i++) {
            b = buffers[i];
            if (b.at >= target)
                break;
            a = b;
        }
        const blend = b.at === a.at ? 0 : Math.max(0, Math.min(1, (target - a.at) / (b.at - a.at)));
        a.state.poses.forEach((pose, i) => place(pose, b.state.poses[i], blend));
    }
    camera.position.set(radius * Math.cos(pitch) * Math.cos(yaw), radius * Math.cos(pitch) * Math.sin(yaw), .7 + radius * Math.sin(pitch));
    camera.lookAt(0, 0, .7);
    renderer.render(scene, camera);
}
animate();
async function api(path, options = {}) {
    const headers = new Headers(options.headers);
    if (access)
        headers.set('Authorization', 'Bearer ' + access.token);
    const response = await fetch(path, { ...options, headers });
    const body = await response.json();
    if (!response.ok)
        throw Error(typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail));
    return body;
}
function updateButtons() {
    const enabled = online && !stale && access?.role === 'control';
    document.querySelectorAll('[data-control]').forEach(button => button.disabled = !enabled);
    document.querySelectorAll('#teacher-panel input').forEach(input => input.disabled = !enabled);
    const busy = !!state && ['queued', 'starting', 'running'].includes(state.job.status);
    $('run-code')?.toggleAttribute('disabled', !enabled || busy);
    $('stop-code')?.toggleAttribute('disabled', !enabled || !busy);
    $('reset').toggleAttribute('disabled', !enabled || busy);
    for (const id of ['apply', 'wave'])
        $(id).toggleAttribute('disabled', !enabled || busy);
    $('pause').textContent = state?.settings.paused ? (embedded ? '继续仿真' : '继续') : (embedded ? '暂停仿真' : '暂停');
}
function resetBuffers(epoch) { currentEpoch = epoch; currentSeq = -1; buffers = []; samples = []; }
function acceptState(value) {
    if (value.model_hash !== modelHash || value.epoch < currentEpoch || (value.epoch === currentEpoch && value.seq <= currentSeq)) {
        metrics.discardedStates++;
        return;
    }
    if (value.epoch !== currentEpoch)
        resetBuffers(value.epoch);
    const firstSnapshot = state === null;
    currentSeq = value.seq;
    state = value;
    const receivedAt = performance.now();
    if (lastStateAt && online) {
        metrics.intervals.push(receivedAt - lastStateAt);
        if (metrics.intervals.length > 12000)
            metrics.intervals.shift();
    }
    lastStateAt = receivedAt;
    stale = false;
    metrics.states++;
    buffers.push({ state: value, at: lastStateAt });
    while (buffers.length > 5 || buffers.length > 1 && lastStateAt - buffers[0].at > 100)
        buffers.shift();
    if (!samples.length || samples[samples.length - 1].sim_time !== value.sim_time)
        samples.push(value);
    while (samples.length > 500 || samples.length && samples[0].sim_time < value.sim_time - 15)
        samples.shift();
    $('status').textContent = `${value.settings.paused ? '已暂停' : '运行中'} · ${value.sim_time.toFixed(2)} s\n关节 ${value.qpos.map(x => (x * 180 / Math.PI).toFixed(1) + '°').join(' / ')}`;
    const p = value.settings;
    $('applied').textContent = `实际参数 · Kp ${p.kp} / Kd ${p.kd} / g ${p.gravity.toFixed(2)}\n目标 ${p.target.map(x => (x * 180 / Math.PI).toFixed(1) + '°').join(' / ')}`;
    if (value.job.id !== lastJobId) {
        lastJobId = value.job.id;
        logs = [];
        renderLogs();
    }
    $('job-status').textContent = value.job.id ? `${jobLabels[value.job.status] || value.job.status} · ${value.job.message}` : '尚未运行';
    updateButtons();
    drawPlot();
    if (embedded && firstSnapshot)
        parent.postMessage({ type: 'lesson.connected' }, location.origin);
}
function drawPlot() {
    const canvas = $('plot'), c = canvas.getContext('2d');
    c.fillStyle = '#f5f5f7';
    c.fillRect(0, 0, 700, 240);
    c.font = '16px system-ui';
    const y = (rad) => 120 - rad * 180 / Math.PI / 150 * 95;
    for (const deg of [-150, 0, 150]) {
        const py = y(deg * Math.PI / 180);
        c.fillStyle = '#6e6e73';
        c.fillText(String(deg) + '°', 3, py + 5);
        c.strokeStyle = '#e0e0e5';
        c.beginPath();
        c.moveTo(48, py);
        c.lineTo(690, py);
        c.stroke();
    }
    for (const sec of [15, 10, 5, 0]) {
        c.fillStyle = '#6e6e73';
        c.fillText('-' + sec + 's', Math.min(660, 48 + (15 - sec) / 15 * 642), 235);
    }
    if (!state)
        return;
    const latest = state.sim_time;
    for (let joint = 0; joint < 2; joint++) {
        c.strokeStyle = joint === 0 ? '#0071e3' : '#c67612';
        c.setLineDash([]);
        c.beginPath();
        samples.forEach((s, i) => { const x = 690 - (latest - s.sim_time) / 15 * 642; i ? c.lineTo(x, y(s.qpos[joint])) : c.moveTo(x, y(s.qpos[joint])); });
        c.stroke();
        if (access?.kind === 'teacher' && !state.settings.wave) {
            c.setLineDash([6, 7]);
            c.beginPath();
            c.moveTo(48, y(state.settings.target[joint]));
            c.lineTo(690, y(state.settings.target[joint]));
            c.stroke();
        }
    }
    c.setLineDash([]);
}
function renderLogs() { const panel = $('logs'); const bottom = panel.scrollHeight - panel.scrollTop - panel.clientHeight < 40; panel.textContent = logs.join('\n'); if (bottom)
    panel.scrollTop = panel.scrollHeight; }
function rejectPending() { for (const task of pending.values()) {
    clearTimeout(task.timer);
    task.reject(Error('连接中断，指令不会自动重发；重连后请检查状态'));
} pending.clear(); }
function connect() {
    if (!access)
        return;
    intentional = false;
    online = false;
    stale = true;
    updateButtons();
    $('connection').textContent = retry ? '正在重连…' : '连接中…';
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/sessions/${access.session_id}`);
    socket = ws;
    ws.onopen = () => ws.send(JSON.stringify({ v: 1, type: 'auth', token: access.token }));
    ws.onmessage = event => {
        if (socket !== ws)
            return;
        metrics.bytes += new TextEncoder().encode(event.data).length;
        const message = JSON.parse(event.data);
        if (message.type === 'ping') {
            ws.send(JSON.stringify({ v: 1, type: 'pong', nonce: message.nonce }));
            return;
        }
        if (message.type === 'hello') {
            online = true;
            retry = 0;
            metrics.connections++;
            access.role = message.role;
            if (lastLogSeq && message.log_seq > lastLogSeq) {
                logs.push('[断线期间的历史日志未重放]');
                metrics.logGaps++;
                renderLogs();
            }
            lastLogSeq = message.log_seq;
            resetBuffers(message.epoch);
            notice(message.message);
            updateButtons();
            return;
        }
        if (message.type === 'state') {
            acceptState(message);
            return;
        }
        if (message.type === 'ack') {
            const task = pending.get(message.request_id);
            if (message.status === 'received') {
                metrics.receivedAcks++;
                notice('应用中…');
            }
            if (message.status === 'applied') {
                metrics.appliedAcks++;
                if (message.epoch > currentEpoch)
                    resetBuffers(message.epoch);
                if (task) {
                    clearTimeout(task.timer);
                    const rtt = performance.now() - task.start;
                    metrics.rtts.push(rtt);
                    if (metrics.rtts.length > 1000)
                        metrics.rtts.shift();
                    notice('已应用');
                    pending.delete(message.request_id);
                    task.resolve(message);
                }
            }
            return;
        }
        if (message.type === 'error') {
            error(message.message);
            const task = pending.get(message.request_id);
            if (task) {
                clearTimeout(task.timer);
                pending.delete(message.request_id);
                task.reject(Error(message.message));
            }
            return;
        }
        if (message.type === 'fatal') {
            error(message.message);
            if (embedded)
                parent.postMessage({ type: 'lesson.error', message: message.message }, location.origin);
            return;
        }
        if (message.type === 'job.event') {
            if (message.job_id !== lastJobId) {
                lastJobId = message.job_id;
                logs = [];
                renderLogs();
            }
            if (state)
                state.job = { id: message.job_id, status: message.status, message: message.message };
            $('job-status').textContent = `${jobLabels[message.status] || message.status} · ${message.message}`;
            if (['failed', 'timed_out'].includes(message.status))
                error(message.message);
            updateButtons();
            return;
        }
        if (message.type === 'job.log') {
            if (lastLogSeq && message.log_seq !== lastLogSeq + 1) {
                logs.push('[日志序号中断，历史日志未重放]');
                metrics.logGaps++;
            }
            lastLogSeq = message.log_seq;
            if (message.dropped)
                logs.push(`[日志限流：省略 ${message.dropped} 条]`);
            for (const item of message.items) {
                if (item.job_id === lastJobId)
                    logs.push(item.text);
            }
            logs = logs.slice(-160);
            renderLogs();
        }
    };
    ws.onclose = event => {
        if (socket !== ws)
            return;
        online = false;
        stale = true;
        $('connection').dataset.online = 'false';
        $('connection').textContent = '连接断开';
        rejectPending();
        updateButtons();
        buffers = [];
        if (!intentional && event.code !== 1008) {
            const delay = Math.min(5000, 500 * 2 ** Math.min(retry++, 4)) * (.85 + Math.random() * .3);
            notice('连接已断开，控制会话将暂停；正在重连');
            reconnectTimer = window.setTimeout(connect, delay);
        }
        else if (event.code === 1008)
            error(event.reason || '权限或控制连接冲突');
    };
    ws.onerror = () => { };
}
function command(type, payload = {}, override) {
    return new Promise((resolve, reject) => {
        if (!access || !socket || socket.readyState !== WebSocket.OPEN || !online || stale)
            return reject(Error('实验连接不可用'));
        const request_id = override?.request_id ?? crypto.randomUUID(), epoch = override?.epoch ?? currentEpoch;
        const timer = window.setTimeout(() => { pending.delete(request_id); reject(Error('等待操作确认超时，请检查服务器状态')); }, 5000);
        pending.set(request_id, { start: performance.now(), resolve, reject, timer, draft: draftVersion });
        error('');
        socket.send(JSON.stringify({ v: 1, type, session_id: access.session_id, epoch, request_id, payload }));
    });
}
async function enter(info) {
    access = info;
    sessionStorage.setItem(accessStorage, JSON.stringify(info));
    state = null;
    currentEpoch = 0;
    currentSeq = -1;
    lastJobId = null;
    logs = [];
    renderLogs();
    document.body.dataset.kind = info.kind;
    if (embedded) {
        document.querySelector('main').append($('telemetry'));
        $('plot-legend').textContent = '蓝：关节一 · 橙：关节二 · 虚线：目标';
        resize();
    }
    const model = await api(`/api/sessions/${info.session_id}/model`);
    buildModel(model);
    lessonPolicy = model.lesson || null;
    $('launch').hidden = true;
    $('session-panel').hidden = false;
    $('teacher-panel').hidden = info.kind !== 'teacher';
    $('student-panel').hidden = info.kind !== 'student';
    $('share').hidden = info.kind !== 'teacher' || info.role === 'observe';
    $('delete-session').hidden = info.role === 'observe';
    $('leave').hidden = info.role !== 'observe';
    if (lessonPolicy) {
        const canCode = info.kind === 'student' && lessonPolicy.allow_code;
        $('student-panel').hidden = !canCode;
        $('teacher-panel').hidden = canCode || !lessonPolicy.editable_params.length;
        $('teacher-panel').querySelector('.section-label').textContent = '本次实验参数';
        for (const id of ['a', 'b', 'kp', 'kd', 'gravity'])
            $(id).closest('label').hidden = !lessonPolicy.editable_params.includes(['a', 'b'].includes(id) ? 'target' : id);
        $('wave').hidden = true;
        $('share').hidden = true;
        if (!canCode && embedded) {
            const submit = $('hand-in');
            $('pause').parentElement.append(submit);
        }
    }
    $('session-id').textContent = `${info.kind === 'teacher' ? '教师演示' : '学生实验'}${info.role === 'observe' ? ' · 只读' : ''}`;
    connect();
}
async function create(kind) { try {
    error('');
    $('new-teacher').setAttribute('disabled', '');
    $('new-student').setAttribute('disabled', '');
    const info = await api('/api/sessions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind }) });
    await enter({ ...info, role: 'control' });
}
catch (e) {
    error(String(e));
}
finally {
    $('new-teacher').removeAttribute('disabled');
    $('new-student').removeAttribute('disabled');
} }
function detach() { intentional = true; clearTimeout(reconnectTimer); socket?.close(); socket = null; online = false; stale = true; access = null; state = null; buffers = []; samples = []; sessionStorage.removeItem(accessStorage); $('session-panel').hidden = true; $('launch').hidden = embedded; $('connection').textContent = '尚未连接'; $('connection').dataset.online = 'false'; $('status').textContent = '尚未开始实验'; updateButtons(); if (embedded)
    parent.postMessage({ type: 'lesson.closed' }, location.origin); }
$('new-teacher').onclick = () => create('teacher');
$('new-student').onclick = () => create('student');
$('delete-session').onclick = async () => { try {
    intentional = true;
    await api(`/api/sessions/${access.session_id}`, { method: 'DELETE' });
    detach();
    notice('实验已回收');
}
catch (e) {
    intentional = false;
    error(String(e));
} };
$('leave').onclick = detach;
$('share').onclick = async () => { const link = `${location.origin}${location.pathname}#observe=${access.session_id}:${access.observer_token}`; try {
    await navigator.clipboard.writeText(link);
    notice('已复制只读观察链接，请在另一个浏览器页面打开');
}
catch {
    error('浏览器未允许复制，请启用剪贴板权限后重试');
} };
for (const id of ['a', 'b', 'kp', 'kd', 'gravity'])
    $(id).oninput = () => { $(id + '-value').textContent = $(id).value + (['a', 'b'].includes(id) ? '°' : ''); draftVersion++; $('draft').textContent = '已编辑，尚未应用'; };
$('apply').onclick = async () => { const version = draftVersion; try {
    const values = { target: ['a', 'b'].map(id => +$(id).value * Math.PI / 180), kp: +$('kp').value, kd: +$('kd').value, gravity: +$('gravity').value };
    const payload = lessonPolicy ? Object.fromEntries(Object.entries(values).filter(([k]) => lessonPolicy.editable_params.includes(k))) : values;
    await command('params.set', payload);
    ackedDraft = version;
    if (draftVersion === ackedDraft)
        $('draft').textContent = '已应用';
    await command('sim.resume');
}
catch (e) {
    error(String(e));
} };
$('wave').onclick = async () => { try {
    await command('motion.set', { enabled: !state?.settings.wave });
    await command('sim.resume');
}
catch (e) {
    error(String(e));
} };
$('pause').onclick = () => command(state?.settings.paused ? 'sim.resume' : 'sim.pause').catch(e => error(String(e)));
$('reset').onclick = () => command('sim.reset').catch(e => error(String(e)));
const examples = { hold: `# 输入角度单位 rad，角速度 rad/s，返回力矩 Nm\ndef control(state):\n    target = [0.6, -0.4]\n    if state['t'] < 0.02:\n        print('控制器开始：目标', target)\n    return [30*(target[i]-state['qpos'][i])-4*state['qvel'][i]\n            for i in range(2)]\n`, wave: `import math\n\ndef control(state):\n    t = state['t']\n    target = [0.55*math.sin(1.4*t), 0.70*math.sin(1.1*t)]\n    return [25*(target[i]-state['qpos'][i])-3*state['qvel'][i]\n            for i in range(2)]\n` };
$('code').value = examples.hold;
$('example-hold').onclick = () => { $('code').value = examples.hold; $('code').dispatchEvent(new Event('input')); };
$('example-wave').onclick = () => { $('code').value = examples.wave; $('code').dispatchEvent(new Event('input')); };
$('file').onchange = async () => { try {
    const file = $('file').files?.[0];
    if (!file)
        return;
    if (file.size > 65536)
        throw Error('文件超过 64 KiB');
    $('code').value = await file.text();
    $('code').dispatchEvent(new Event('input'));
    notice(`已载入 ${file.name}，点击上传并运行`);
}
catch (e) {
    error(String(e));
} };
async function runCode(code) { if (!online || stale || access?.role !== 'control')
    throw Error('请先连接控制会话'); error(''); logs = []; renderLogs(); $('run-code').setAttribute('disabled', ''); try {
    const info = await api(`/api/sessions/${access.session_id}/jobs`, { method: 'POST', headers: { 'Content-Type': access.v2 && project ? 'application/json' : 'text/x-python; charset=utf-8' }, body: access.v2 && project ? JSON.stringify({ entry: project.entry, files: { ...project.files, [project.entry]: code } }) : code });
    notice(embedded ? '代码已发送，正在运行' : `代码已上传 · ${info.id}`);
    return info;
}
catch (e) {
    updateButtons();
    throw e;
} }
$('run-code').onclick = () => runCode($('code').value).catch(e => error(String(e)));
$('stop-code').onclick = () => command('job.stop').catch(e => error(String(e)));
// Explicit hooks for repeatable browser acceptance; no credentials are exposed in these diagnostics.
window.simlab = { command, create, runCode, get state() { return state; }, get metrics() { return metrics; }, get socket() { return socket; }, get buffers() { return buffers.length; }, get online() { return online; }, get stale() { return stale; } };
const invitation = location.hash.startsWith('#observe=') ? location.hash.slice(9) : null;
if (invitation) {
    history.replaceState(null, '', location.pathname);
    const [session_id, token] = invitation.split(':');
    enter({ session_id, token, kind: 'teacher', role: 'observe' }).catch(e => { detach(); error(String(e)); });
}
else if (!embedded) {
    const saved = sessionStorage.getItem(accessStorage);
    if (saved) {
        try {
            enter(JSON.parse(saved)).catch(e => { detach(); error(String(e)); });
        }
        catch {
            detach();
        }
    }
}
if (embedded) {
    $('run-code').textContent = '运行代码';
    $('stop-code').textContent = '停止代码';
    const examplesPanel = document.createElement('details');
    examplesPanel.className = 'code-examples';
    const exampleTitle = document.createElement('summary');
    exampleTitle.textContent = '代码示例';
    examplesPanel.append(exampleTitle);
    $('example-hold').before(examplesPanel);
    examplesPanel.append($('example-hold'), $('example-wave'));
    const draftStatus = document.createElement('small');
    draftStatus.id = 'code-draft';
    draftStatus.style.cssText = 'display:block;color:#8793a3;font-size:10px';
    $('code').after(draftStatus);
    const submit = document.createElement('button');
    submit.id = 'hand-in';
    submit.className = 'primary';
    submit.textContent = '交给老师';
    submit.hidden = true;
    $('run-code').parentElement.insertBefore(submit, $('job-status'));
    submit.onclick = () => { if (!access?.v2)
        submit.disabled = true; parent.postMessage({ type: 'lesson.hand-in', code: $('code').value }, location.origin); };
    $('code').addEventListener('input', () => { if (access?.kind === 'student' && access.role === 'control')
        parent.postMessage({ type: 'lesson.code', code: $('code').value }, location.origin); });
    addEventListener('message', event => {
        if (event.origin !== location.origin || event.source !== parent)
            return;
        if (event.data?.type === 'lesson.draft-saved') {
            draftStatus.textContent = event.data.ok ? '草稿已保存在本浏览器' : '草稿未保存，请复制代码或交给老师';
            return;
        }
        if (event.data?.type === 'lesson.handed-in') {
            submit.disabled = false;
            if (event.data.ok) {
                submit.textContent = '更新交回结果';
                notice('已交给老师');
            }
            else
                error(event.data.message || '交回失败，请重试');
            return;
        }
        if (event.data?.type === 'lesson.dispose') {
            intentional = true;
            clearTimeout(reconnectTimer);
            socket?.close();
            sessionStorage.removeItem(accessStorage);
            return;
        }
        if (event.data?.type !== 'lesson.enter' || access)
            return;
        const info = event.data.access;
        if (!info || typeof info.session_id !== 'string' || typeof info.token !== 'string' || !['teacher', 'student'].includes(info.kind))
            return;
        submit.hidden = !event.data.allowSubmit || info.kind !== 'student' || info.role !== 'control';
        if (typeof event.data.code === 'string' && new TextEncoder().encode(event.data.code).length <= 65536)
            $('code').value = event.data.code;
        if (info.v2 && info.role !== 'observe') {
            const toolbox = document.createElement('div');
            const resources = document.createElement('button');
            resources.textContent = '环境资源';
            toolbox.append(resources);
            resources.onclick = async () => { const response = await fetch('/api/v2/environments/' + info.environment_id); if (response.ok)
                describeEnvironment(await response.json()); };
            if (info.kind === 'student') {
                project = info.project || { entry: 'main.py', files: { 'main.py': $('code').value } };
                $('code').value = project.files[project.entry];
                const edit = document.createElement('button');
                edit.textContent = '编辑程序';
                toolbox.append(edit);
                edit.onclick = () => { if (!project)
                    return; project.files[project.entry] = $('code').value; void editProject(project, next => { project = next; $('code').value = next.files[next.entry]; }); };
            }
            $('session-panel').prepend(toolbox);
        }
        const settings = event.data.settings;
        if (settings && info.role !== 'observe') {
            const values = { kp: settings.kp, kd: settings.kd, gravity: settings.gravity, a: settings.target?.[0] * 180 / Math.PI, b: settings.target?.[1] * 180 / Math.PI };
            for (const [id, value] of Object.entries(values)) {
                if (Number.isFinite(value)) {
                    const input = $(id);
                    input.value = String(value);
                    input.dispatchEvent(new Event('input'));
                }
            }
        }
        enter(info).catch(e => { error(String(e)); parent.postMessage({ type: 'lesson.error', message: String(e) }, location.origin); });
    });
    parent.postMessage({ type: 'lesson.ready' }, location.origin);
}
