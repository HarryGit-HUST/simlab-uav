/* Client-side SIM LAB V2 API runtime for static GitHub Pages hosting.
 * Preserves 100% of the authentic SIM LAB UI across Home, Courses, Teacher Editor,
 * Admin Panel, and Free Workbenches using exported real course & PX4 flight data.
 */
(function () {
  const BASE = new URL('./', document.currentScript?.src || location.href).href;
  window.__SIMLAB_BASE__ = BASE;
  const STORE_KEY = 'simlab.pages.v2.state.11';
  const USER_KEY = 'simlab.pages.v2.user.1';

  const origFetch = window.fetch.bind(window);
  let readyPromise = null;
  let state = null;

  function uid(prefix = '') {
    return prefix + Math.random().toString(16).slice(2, 14);
  }

  function defaultUsers() {
    return [
      { id: 'u-admin', username: 'simlab-admin', name: '系统管理员', role: 'admin', email: 'admin@simlab.edu', class_name: '平台管理', contact: '', bio: 'SIM LAB 系统管理员' },
      { id: 'u-teacher', username: 'teacher-px4', name: '飞控主讲教师', role: 'teacher', email: 'teacher@simlab.edu', class_name: '无人机与飞行控制教研室', contact: '', bio: '负责 PX4 飞控仿真课程与实验验收' },
      { id: 'u-student', username: 'student-demo', name: '演示学生', role: 'student', email: 'student@simlab.edu', class_name: '飞行器控制 2026 班', contact: '', bio: '无人机团队零基础入门学员' },
    ];
  }

  async function loadState() {
    if (state) return state;
    if (!readyPromise) {
      readyPromise = (async () => {
        const res = await origFetch(BASE + 'data/site-data.json');
        const seed = await res.json();
        let saved = null;
        try {
          saved = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
        } catch {}

        const courses = {};
        for (const [cid, doc] of Object.entries(seed.courses || {})) {
          courses[cid] = JSON.parse(JSON.stringify(doc));
        }
        if (saved?.courses) {
          for (const [cid, doc] of Object.entries(saved.courses)) {
            if (!courses[cid] || (doc.revision || 0) >= (courses[cid].revision || 0)) {
              courses[cid] = doc;
            }
          }
        }

        const missionRun = seed.mission_run;
        const mBlock = courses['uav-zero-to-mission']?.pages
          ?.flatMap((p) => p.blocks)
          ?.find((b) => b.id === missionRun.block_id);

        const defaultRuns = {
          ['uav-zero-to-mission:' + missionRun.block_id]: [
            {
              id: missionRun.id,
              course_id: 'uav-zero-to-mission',
              block_id: missionRun.block_id,
              created: missionRun.created,
              evidence: missionRun.evidence,
              files: mBlock?.project?.files || {},
            },
          ],
        };

        const defaultSubs = [
          {
            id: 'sub-demo-1',
            course_id: 'uav-zero-to-mission',
            block_id: missionRun.block_id,
            user_id: 'u-student',
            name: '演示学生',
            status: 'submitted',
            explanation: '使用 C-space 膨胀 + A* 网格搜索与视线剪枝，绕过两处障碍物并平稳返航着陆。',
            feedback: '',
            created: missionRun.created,
            updated: missionRun.created,
            files: mBlock?.project?.files || {},
            evidence: missionRun.evidence,
          },
        ];

        const projects = {};
        for (const doc of Object.values(courses)) {
          for (const p of doc.pages || []) {
            for (const b of p.blocks || []) {
              if (b.program_id && b.project) {
                projects[b.program_id] = { id: b.program_id, ...b.project };
              }
            }
          }
        }

        state = {
          courses,
          bases: saved?.bases || seed.bases || [],
          environments: saved?.environments || seed.environments || [],
          users: saved?.users || defaultUsers(),
          favorites: saved?.favorites || ['uav-zero-to-mission'],
          memberships: saved?.memberships || {
            'uav-zero-to-mission': 'approved',
            'px4-flight-intro': 'approved',
            'planning-intro': 'approved',
            'arm-control-intro': 'approved',
            'px4-capstone': 'approved',
          },
          joinCodes: saved?.joinCodes || {
            'uav-zero-to-mission': 'UAV2026A',
            'px4-flight-intro': 'PX4INTRO',
          },
          runs: saved?.runs || defaultRuns,
          submissions: saved?.submissions || defaultSubs,
          projects: { ...projects, ...(saved?.projects || {}) },
          storageLimits: saved?.storageLimits || {
            platform_gib: 8,
            reserve_gib: 20,
            data_mib: 1024,
            student_results_mib: 16,
          },
          seedMissionRun: missionRun,
        };
        window.__SIMLAB_STATE__ = state;
        return state;
      })();
    }
    return readyPromise;
  }

  function persist() {
    if (!state) return;
    try {
      const toSave = {
        courses: state.courses,
        bases: state.bases,
        environments: state.environments,
        users: state.users,
        favorites: state.favorites,
        memberships: state.memberships,
        joinCodes: state.joinCodes,
        runs: state.runs,
        submissions: state.submissions,
        projects: state.projects,
        storageLimits: state.storageLimits,
      };
      localStorage.setItem(STORE_KEY, JSON.stringify(toSave));
    } catch {}
  }

  function currentUser() {
    try {
      const id = sessionStorage.getItem(USER_KEY) || '';
      if (!id || !state) return null;
      return state.users.find((u) => u.id === id) || null;
    } catch {
      return null;
    }
  }

  function setUser(u) {
    try {
      if (u) sessionStorage.setItem(USER_KEY, u.id);
      else sessionStorage.removeItem(USER_KEY);
    } catch {}
  }

  function jsonRes(data, status = 200) {
    return new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  function errRes(status, detail) {
    return jsonRes({ detail }, status);
  }

  function parseBody(init) {
    if (!init || !init.body) return {};
    if (typeof init.body === 'string') {
      try {
        return JSON.parse(init.body);
      } catch {
        return {};
      }
    }
    return {};
  }

  function courseSummary(c, user) {
    return {
      id: c.id,
      title: c.title,
      description: c.description || '',
      page_count: (c.pages || []).length,
      revision: c.revision || 1,
      updated_at: c.updated_at || Date.now() / 1000,
      is_published: c.is_published !== false,
      visibility: c.visibility || 'public',
      deleted: !!c.deleted,
      enrolled: user?.role === 'student' ? state.memberships[c.id] === 'approved' : false,
      summary_only: false,
    };
  }

  function enrichCourse(c, user) {
    const canEdit = !!user && (user.role === 'teacher' || user.role === 'admin');
    const canSubmit = !!user && user.role === 'student' && state.memberships[c.id] === 'approved';
    return {
      ...c,
      can_edit: canEdit,
      can_submit: canSubmit,
      is_published: c.is_published !== false,
      visibility: c.visibility || 'public',
      deleted: !!c.deleted,
    };
  }

  async function handleApi(pathname, search, method, init) {
    await loadState();
    const user = currentUser();
    const body = parseBody(init);
    const params = new URLSearchParams(search);

    // ---- Auth ----
    if (pathname === '/api/auth/me' && method === 'GET') {
      return jsonRes({
        user,
        v2: true,
        quick_login: true,
        quick_login_roles: ['admin', 'teacher', 'student'],
      });
    }
    if (pathname === '/api/auth/quick-login' && method === 'POST') {
      const role = body.role;
      const target = state.users.find((u) => u.role === role);
      if (!target) return errRes(404, '未找到对应演示账号');
      setUser(target);
      return jsonRes({ user: target });
    }
    if (pathname === '/api/auth/login' && method === 'POST') {
      const uname = String(body.username || '').trim();
      const target =
        state.users.find((u) => u.username === uname && (!body.role || u.role === body.role)) ||
        state.users.find((u) => u.role === body.role);
      if (!target) return errRes(401, '用户名或密码错误（可直接点击“略过登录”体验）');
      setUser(target);
      return jsonRes({ user: target });
    }
    if (pathname === '/api/auth/register' && method === 'POST') {
      const uname = String(body.username || '').trim() || 'student-' + uid().slice(0, 4);
      const created = {
        id: uid('u-'),
        username: uname,
        name: String(body.name || uname).trim(),
        role: 'student',
        email: String(body.email || uname + '@simlab.edu'),
        class_name: '体验班',
        contact: '',
        bio: '',
      };
      state.users.push(created);
      persist();
      setUser(created);
      return jsonRes({ user: created, ok: true }, 201);
    }
    if (pathname === '/api/auth/forgot' && method === 'POST') {
      return jsonRes({ ok: true });
    }
    if (pathname === '/api/auth/logout' && method === 'POST') {
      setUser(null);
      return jsonRes({ ok: true });
    }

    // ---- Profile ----
    if (pathname === '/api/profile' && method === 'GET') {
      if (!user) return errRes(401, '请先登录');
      return jsonRes(user);
    }
    if (pathname === '/api/profile' && method === 'PUT') {
      if (!user) return errRes(401, '请先登录');
      for (const k of ['username', 'name', 'email', 'class_name', 'contact', 'bio']) {
        if (typeof body[k] === 'string') user[k] = body[k].trim();
      }
      persist();
      return jsonRes(user);
    }

    // ---- Environments ----
    if (pathname === '/api/environments' && method === 'GET') {
      const templates = [
        { id: 'flight', block_type: 'flight', name: 'PX4 飞控实验室', url: BASE + 'flight.html?standalone=1', template: 'uav-zero-to-mission' },
        { id: 'navigation', block_type: 'planning', name: '避障与运动规划', url: BASE + 'static/planning/index.html', template: 'planning-intro' },
        { id: 'arm', block_type: 'experiment', name: '二自由度机械臂控制', url: BASE + 'arm.html', template: 'arm-control-intro' },
      ];
      return jsonRes({ templates, items: state.environments });
    }
    if (pathname === '/api/catalog/environments' && method === 'GET') {
      return jsonRes({ bases: state.bases.filter((b) => b.enabled), items: state.environments });
    }
    if (pathname === '/api/catalog/environments' && method === 'POST') {
      const base = state.bases.find((b) => b.id === body.base_id) || state.bases[0];
      const item = {
        id: uid('env-'),
        name: String(body.name || '新实验环境').trim(),
        base_id: base.id,
        runtime: base.runtime,
        config: body.config || {},
        created: Date.now() / 1000,
      };
      state.environments.unshift(item);
      persist();
      return jsonRes(item, 201);
    }
    let m = pathname.match(/^\/api\/v2\/environments\/([^/]+)$/);
    if (m && method === 'GET') {
      const env = state.environments.find((e) => e.id === m[1]) || state.environments[0];
      return jsonRes({
        ...env,
        resources: { python: '3.10.12', dependencies: ['pymavlink 2.4.49'] },
        limits: env?.config || { max_altitude: 5, max_distance: 10, duration: 600 },
      });
    }

    // ---- Classroom & Courses ----
    if (pathname === '/api/classroom' && method === 'GET') {
      if (!user) return errRes(401, '请先登录');
      const list = Object.values(state.courses)
        .filter((c) => user.role !== 'student' || !c.deleted)
        .map((c) => courseSummary(c, user));
      return jsonRes({ courses: list });
    }
    if (pathname === '/api/courses' && method === 'GET') {
      const list = Object.values(state.courses)
        .filter((c) => !c.deleted || (user && user.role !== 'student'))
        .map((c) => courseSummary(c, user));
      return jsonRes(list);
    }
    if (pathname === '/api/courses' && method === 'POST') {
      const id = uid('course-');
      const doc = {
        id,
        title: String(body.title || '新课程').trim(),
        description: String(body.description || ''),
        pages: Array.isArray(body.pages) && body.pages.length ? body.pages : [{ id: uid('p-'), title: '第一课', blocks: [] }],
        revision: 1,
        updated_at: Date.now() / 1000,
        is_published: false,
        visibility: 'public',
        deleted: false,
      };
      state.courses[id] = doc;
      state.memberships[id] = 'approved';
      persist();
      return jsonRes(enrichCourse(doc, user), 201);
    }
    if (pathname === '/api/v2/my-courses' && method === 'GET') {
      return jsonRes({ memberships: state.memberships, favorites: state.favorites });
    }
    if (pathname === '/api/classroom/join' && method === 'POST') {
      const code = String(body.code || '').trim().toUpperCase();
      const cid = Object.entries(state.joinCodes).find(([, v]) => v === code)?.[0] || 'uav-zero-to-mission';
      state.memberships[cid] = 'approved';
      persist();
      return jsonRes({ ok: true, course_id: cid });
    }

    m = pathname.match(/^\/api\/courses\/([^/]+)$/);
    if (m) {
      const cid = m[1];
      const doc = state.courses[cid];
      if (!doc) return errRes(404, '课程不存在');
      if (method === 'GET') return jsonRes(enrichCourse(doc, user));
      if (method === 'PUT') {
        const updated = {
          ...doc,
          title: body.title ?? doc.title,
          description: body.description ?? doc.description,
          pages: body.pages ?? doc.pages,
          revision: (doc.revision || 1) + 1,
          updated_at: Date.now() / 1000,
        };
        state.courses[cid] = updated;
        persist();
        return jsonRes(enrichCourse(updated, user));
      }
    }

    m = pathname.match(/^\/api\/classroom\/courses\/([^/]+)(\/rotate)?$/);
    if (m) {
      const cid = m[1];
      if (m[2] && method === 'POST') {
        state.joinCodes[cid] = uid().slice(0, 8).toUpperCase();
        persist();
      }
      return jsonRes({
        join_code: state.joinCodes[cid] || 'SIMLAB26',
        students: [{ id: 'u-student', name: '演示学生', joined: Date.now() / 1000 - 86400 }],
      });
    }

    m = pathname.match(/^\/api\/v2\/courses\/([^/]+)\/favorite$/);
    if (m && method === 'PUT') {
      const cid = m[1];
      const set = new Set(state.favorites);
      if (body.enabled) set.add(cid);
      else set.delete(cid);
      state.favorites = Array.from(set);
      persist();
      return jsonRes({ ok: true });
    }

    m = pathname.match(/^\/api\/v2\/courses\/([^/]+)\/enrollment$/);
    if (m && method === 'POST') {
      const cid = m[1];
      const next = body.action === 'withdraw' ? 'withdrawn' : 'approved';
      state.memberships[cid] = next;
      persist();
      return jsonRes({ state: next });
    }

    m = pathname.match(/^\/api\/catalog\/courses\/([^/]+)\/(enroll|publish|withdraw)$/);
    if (m && method === 'POST') {
      const [, cid, act] = m;
      const doc = state.courses[cid];
      if (!doc) return errRes(404, '课程不存在');
      if (act === 'enroll') state.memberships[cid] = 'approved';
      if (act === 'publish') {
        doc.is_published = true;
        doc.visibility = body.visibility || 'public';
      }
      if (act === 'withdraw') doc.is_published = false;
      persist();
      return jsonRes({ ok: true });
    }

    m = pathname.match(/^\/api\/v2\/courses\/([^/]+)\/archive$/);
    if (m && method === 'PUT') {
      const doc = state.courses[m[1]];
      if (doc) {
        doc.deleted = !!body.deleted;
        persist();
      }
      return jsonRes({ ok: true });
    }

    // ---- Projects ----
    m = pathname.match(/^\/api\/v2\/courses\/([^/]+)\/projects(?:\/([^/]+))?$/);
    if (m) {
      const [, , pid] = m;
      if (method === 'GET' && pid) {
        return jsonRes(state.projects[pid] || { id: pid, entry: 'main.py', files: { 'main.py': '' } });
      }
      if (method === 'POST') {
        const nid = uid('proj-');
        const proj = { id: nid, entry: body.entry || 'main.py', files: body.files || { 'main.py': '' } };
        state.projects[nid] = proj;
        persist();
        return jsonRes(proj, 201);
      }
    }

    // ---- Launch Embedded Labs (Flight / Planning / Arm) ----
    m = pathname.match(/^\/api\/courses\/([^/]+)\/flight\/([^/]+)$/);
    if (m && method === 'POST') {
      const [, cid, bid] = m;
      const doc = state.courses[cid];
      const blk = doc?.pages?.flatMap((p) => p.blocks)?.find((b) => b.id === bid);
      const proj = blk?.program_id ? state.projects[blk.program_id] : blk?.project;
      return jsonRes({
        lab_id: uid('sim-'),
        token: 'static-demo-token',
        v2: true,
        course_id: cid,
        block_id: bid,
        environment_id: blk?.environment_id || state.environments[0]?.id,
        environment_name: blk?.title || 'PX4 飞控实验室',
        code: blk?.code || proj?.files?.[proj.entry] || '',
        project: proj || null,
        obstacles: blk?.obstacles || [],
        goal: blk?.goal || null,
        allow_submit: blk?.allow_submit !== false,
        limits: { max_altitude: 5, max_distance: 10, duration: 600 },
      });
    }

    m = pathname.match(/^\/api\/courses\/([^/]+)\/experiments\/([^/]+)\/sessions$/);
    if (m && method === 'POST') {
      const [, cid, bid] = m;
      const doc = state.courses[cid];
      const blk = doc?.pages?.flatMap((p) => p.blocks)?.find((b) => b.id === bid);
      return jsonRes({
        session_id: uid('sess-'),
        token: 'static-demo-token',
        kind: body.kind || 'student',
        role: 'control',
        course_id: cid,
        block_id: bid,
        block: blk || null,
      });
    }

    if (pathname.startsWith('/api/flight/labs/') && method === 'DELETE') return jsonRes({ ok: true });
    if (pathname.startsWith('/api/sessions/') && method === 'DELETE') return jsonRes({ ok: true });

    // ---- Runs, Results & Teacher Review ----
    m = pathname.match(/^\/api\/v2\/courses\/([^/]+)\/runs\/([^/]+)$/);
    if (m) {
      const key = m[1] + ':' + m[2];
      if (method === 'GET') {
        return jsonRes({ items: state.runs[key] || [] });
      }
      if (method === 'POST') {
        const list = state.runs[key] || [];
        const chosen = list.find((r) => r.id === body.run_id) || list[0];
        if (!chosen) return errRes(400, '请先运行实验');
        const sub = {
          id: uid('sub-'),
          course_id: m[1],
          block_id: m[2],
          user_id: user?.id || 'u-student',
          name: user?.name || '演示学生',
          status: 'submitted',
          explanation: String(body.explanation || '已完成自主飞行实验并提交。'),
          feedback: '',
          created: Date.now() / 1000,
          updated: Date.now() / 1000,
          files: chosen.files || {},
          evidence: chosen.evidence || {},
        };
        state.submissions.unshift(sub);
        persist();
        return jsonRes(sub, 201);
      }
    }

    m = pathname.match(/^\/api\/courses\/([^/]+)\/results\/([^/]+)$/);
    if (m) {
      const [, cid, bid] = m;
      if (method === 'GET') {
        const items = state.submissions
          .filter((s) => s.course_id === cid && s.block_id === bid)
          .map((s) => ({
            name: s.name,
            updated: s.updated,
            code: s.files?.['main.py'] || '',
            result: {
              simulation_time: s.evidence?.metrics?.duration_s || 0,
              status: s.evidence?.status || 'completed',
              job_message: s.explanation,
              metrics: s.evidence?.metrics,
            },
          }));
        return jsonRes({ items });
      }
      if (method === 'POST') {
        const rid = uid('run-');
        const key = cid + ':' + bid;
        state.runs[key] = state.runs[key] || [];
        state.runs[key].unshift({
          id: rid,
          course_id: cid,
          block_id: bid,
          created: Date.now() / 1000,
          files: { 'main.py': body.code || '' },
          evidence: { status: 'completed', logs: ['静态演示模式实验记录'], state: { armed: false, landed: 1, position: { x: 0, y: 0, z: 0 } }, trajectory: [] },
        });
        persist();
        return jsonRes({ run_id: rid }, 201);
      }
    }

    m = pathname.match(/^\/api\/v2\/courses\/([^/]+)\/progress$/);
    if (m && method === 'GET') {
      const cid = m[1];
      const subs = state.submissions.filter((s) => s.course_id === cid);
      return jsonRes({
        roster: [
          { id: 'enr-1', name: '演示学生', class_name: '飞行器控制 2026 班', state: 'approved', progress: subs.length ? '已提交' : '学习中' },
        ],
        submissions: subs,
      });
    }

    m = pathname.match(/^\/api\/v2\/courses\/([^/]+)\/review\/([^/]+)$/);
    if (m && method === 'POST') {
      const sub = state.submissions.find((s) => s.id === m[2]);
      if (sub) {
        sub.status = body.decision || 'passed';
        sub.feedback = String(body.feedback || '');
        sub.updated = Date.now() / 1000;
        persist();
      }
      return jsonRes({ ok: true });
    }

    // ---- Admin ----
    if (pathname === '/api/admin' && method === 'GET') {
      return jsonRes({ users: state.users, bases: state.bases, active_labs: [] });
    }
    m = pathname.match(/^\/api\/admin\/users\/([^/]+)\/role$/);
    if (m && method === 'POST') {
      const u = state.users.find((x) => x.id === m[1]);
      if (u && ['admin', 'teacher', 'student'].includes(body.role)) {
        u.role = body.role;
        persist();
      }
      return jsonRes({ ok: true });
    }
    m = pathname.match(/^\/api\/admin\/bases\/([^/]+)$/);
    if (m && method === 'POST') {
      const b = state.bases.find((x) => x.id === m[1]);
      if (b) {
        b.enabled = !!body.enabled;
        persist();
      }
      return jsonRes({ ok: true });
    }
    if (pathname === '/api/admin/storage') {
      if (method === 'POST') {
        state.storageLimits = { ...state.storageLimits, ...body };
        persist();
      }
      return jsonRes({
        project_bytes: 0.42 * 1024 ** 3,
        docker: { gross_bytes: 2.18 * 1024 ** 3 },
        disk: { free: 1504.09 * 1024 ** 3 },
        limits: state.storageLimits,
      });
    }
    if (pathname === '/api/admin/mail' && method === 'GET') {
      return jsonRes({ items: [] });
    }

    return errRes(404, '静态演示模式暂不支持该接口：' + pathname);
  }

  // Expose helper so embedded flight/planning iframes can record new runs into local state
  window.__SIMLAB_RECORD_RUN__ = async function (courseId, blockId, evidence, files) {
    await loadState();
    const key = courseId + ':' + blockId;
    state.runs[key] = state.runs[key] || [];
    const run = {
      id: uid('run-'),
      course_id: courseId,
      block_id: blockId,
      created: Date.now() / 1000,
      evidence,
      files: files || {},
    };
    state.runs[key].unshift(run);
    persist();
    return run;
  };

  window.fetch = function (input, init) {
    try {
      const rawUrl = typeof input === 'string' ? input : input?.url || '';
      const u = new URL(rawUrl, location.href);
      if (u.origin === location.origin && u.pathname.startsWith('/api/')) {
        const method = (init?.method || (typeof input !== 'string' && input?.method) || 'GET').toUpperCase();
        return handleApi(u.pathname, u.search, method, init);
      }
    } catch {}
    return origFetch(input, init);
  };
})();
