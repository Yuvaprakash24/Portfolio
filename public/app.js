(() => {
  window.__app = 1;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const root = document.documentElement;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const EMAIL = 'yuvaprakashsaigunupuru@gmail.com';
  root.classList.add('js');

  /* ---------- theme ---------- */
  const themeBtn = $('#themeBtn');
  const labelTheme = () => themeBtn && themeBtn.setAttribute('aria-label', root.dataset.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
  function setTheme(t) {
    root.dataset.theme = t;
    try { localStorage.setItem('theme', t); } catch (e) {}
    labelTheme();
    document.dispatchEvent(new Event('themechange'));
  }
  const toggleTheme = () => setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark');
  if (!root.dataset.theme) root.dataset.theme = 'dark';
  labelTheme();
  themeBtn && themeBtn.addEventListener('click', toggleTheme);

  /* ---------- toast + email ---------- */
  const toastEl = $('#toast');
  let toastTimer;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1800);
  }
  async function copyEmail() {
    try { await navigator.clipboard.writeText(EMAIL); toast('Email address copied'); }
    catch (e) { location.href = 'mailto:' + EMAIL; }
  }
  $$('[data-copy-email]').forEach(b => b.addEventListener('click', copyEmail));

  /* ---------- nav: background, progress, current section ---------- */
  const nav = $('#nav');
  const prog = $('.progress span');
  function onScroll() {
    const y = scrollY;
    nav.classList.toggle('scrolled', y > 8);
    const h = root.scrollHeight - innerHeight;
    prog.style.transform = `scaleX(${h > 0 ? Math.min(1, y / h) : 0})`;
  }
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();
  const navLinks = $$('.links a');
  const secIO = new IntersectionObserver(entries => {
    entries.forEach(e => {
      if (!e.isIntersecting) return;
      navLinks.forEach(a => a.setAttribute('aria-current', a.getAttribute('href') === '#' + e.target.id ? 'true' : 'false'));
    });
  }, { rootMargin: '-45% 0px -50% 0px' });
  $$('main section[id]').forEach(s => secIO.observe(s));

  /* ---------- reveal on scroll ---------- */
  const revealIO = new IntersectionObserver(entries => entries.forEach(e => {
    if (e.isIntersecting) { e.target.classList.add('in'); revealIO.unobserve(e.target); }
  }), { rootMargin: '0px 0px -8% 0px' });
  $$('.reveal').forEach(el => revealIO.observe(el));

  /* ---------- hero name: letters rise in, a caret waits at the end ---------- */
  const name = $('#name');
  if (name) {
    const text = name.textContent.trim();
    let i = 0;
    name.setAttribute('aria-label', text);
    name.innerHTML = text.split(' ').map(w =>
      `<span class="w" aria-hidden="true">${[...w].map(c => `<span class="ch" style="--i:${i++}">${c}</span>`).join('')}</span>`
    ).join(' ') + '<span class="end-caret" aria-hidden="true"></span>';
  }

  /* ---------- hero agent run: stream the answer token by token ---------- */
  const stream = $('#stream');
  const stateEl = $('#runState');
  const tools = $$('.tool');
  const fullText = stream ? stream.textContent.trim() : '';
  let streamTimer;
  function runIntro(delay) {
    if (!stream) return;
    clearTimeout(streamTimer);
    if (reduce) {
      stream.textContent = fullText;
      stateEl.textContent = 'done';
      stateEl.dataset.state = 'done';
      tools.forEach(t => t.classList.add('on'));
      return;
    }
    const tokens = fullText.match(/\S+\s*/g) || [];
    const textNode = document.createTextNode('');
    const caret = document.createElement('span');
    caret.className = 'caret';
    caret.setAttribute('aria-hidden', 'true');
    stream.replaceChildren(textNode, caret);
    stateEl.textContent = 'streaming';
    stateEl.dataset.state = 'run';
    tools.forEach(t => t.classList.remove('on'));
    let k = 0;
    const tick = () => {
      if (k < tokens.length) {
        textNode.data += tokens[k++];
        streamTimer = setTimeout(tick, 38 + Math.random() * 48);
        return;
      }
      stateEl.textContent = 'done';
      stateEl.dataset.state = 'done';
      tools.forEach((t, j) => setTimeout(() => t.classList.add('on'), 160 * j + 150));
      streamTimer = setTimeout(() => caret.remove(), 2600);
    };
    streamTimer = setTimeout(tick, delay == null ? 1300 : delay);
  }
  runIntro();
  const replay = $('#replay');
  replay && replay.addEventListener('click', () => runIntro(250));

  /* ---------- hero background: a live agent graph ---------- */
  const cv = $('#graph');
  if (cv && cv.getContext) {
    const ctx = cv.getContext('2d');
    const hero = $('.hero');
    const LABELS = ['llm', 'tools', 'rag', 'mcp', 'eval', 'trace', 'guardrails', 'voice', 'router', 'memory'];
    let W = 0, H = 0, nodes = [], packets = [], col = {}, mouse = null, raf = 0, last = 0, spawnIn = 0, onScreen = true;
    const reach = () => Math.min(175, Math.max(120, W / 8.5));
    const readColors = () => {
      const cs = getComputedStyle(root);
      col = { rgb: cs.getPropertyValue('--g-rgb').trim(), ai: cs.getPropertyValue('--ai').trim(), web: cs.getPropertyValue('--web').trim() };
    };
    function seed() {
      const n = Math.round(Math.min(74, Math.max(26, (W * H) / 15000)));
      nodes = Array.from({ length: n }, (_, i) => ({
        x: Math.random() * W, y: Math.random() * H,
        vx: (Math.random() - .5) * .03, vy: (Math.random() - .5) * .03,
        r: i < LABELS.length ? 3.2 : 1.4 + Math.random() * 1.3,
        label: i < LABELS.length ? LABELS[i] : null
      }));
      packets = [];
    }
    function resize() {
      const r = cv.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const dpr = Math.min(2, devicePixelRatio || 1);
      const changed = Math.abs(r.width - W) > 40 || Math.abs(r.height - H) > 120 || !nodes.length;
      W = r.width; H = r.height;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (changed) seed();
      draw();
    }
    const near = (n, not) => {
      const d = reach();
      const c = nodes.filter(m => m !== n && m !== not && Math.hypot(m.x - n.x, m.y - n.y) < d);
      return c[(Math.random() * c.length) | 0];
    };
    function spawn() {
      const a = nodes[(Math.random() * nodes.length) | 0];
      const b = near(a);
      if (b) packets.push({ a, b, t: 0, dur: 520 + Math.random() * 520, c: Math.random() < .78 ? 'ai' : 'web', hops: 0 });
    }
    function step(dt) {
      for (const n of nodes) {
        if (mouse) {
          const dx = mouse.x - n.x, dy = mouse.y - n.y, d = Math.hypot(dx, dy);
          if (d < 210 && d > 24) { n.vx += dx / d * .00005 * dt; n.vy += dy / d * .00005 * dt; }
        }
        const sp = Math.hypot(n.vx, n.vy);
        if (sp > .07) { n.vx *= .07 / sp; n.vy *= .07 / sp; }
        if (!mouse && sp > .03) { n.vx *= .985; n.vy *= .985; }
        if (sp < .006) { n.vx += (Math.random() - .5) * .004; n.vy += (Math.random() - .5) * .004; }
        n.x += n.vx * dt; n.y += n.vy * dt;
        if (n.x < 0) { n.x = 0; n.vx = Math.abs(n.vx); } else if (n.x > W) { n.x = W; n.vx = -Math.abs(n.vx); }
        if (n.y < 0) { n.y = 0; n.vy = Math.abs(n.vy); } else if (n.y > H) { n.y = H; n.vy = -Math.abs(n.vy); }
      }
      spawnIn -= dt;
      if (spawnIn <= 0 && packets.length < 34) { spawn(); spawnIn = 110 + Math.random() * 190; }
      const next = [];
      for (const p of packets) {
        p.t += dt / p.dur;
        if (p.t < 1) { next.push(p); continue; }
        if (p.hops < 5 && Math.random() < .72) {
          const nb = near(p.b, p.a);
          if (nb) next.push({ a: p.b, b: nb, t: 0, dur: 520 + Math.random() * 520, c: p.c, hops: p.hops + 1 });
        }
      }
      packets = next;
    }
    function draw() {
      ctx.clearRect(0, 0, W, H);
      const d = reach(), d2 = d * d;
      ctx.lineWidth = 1;
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j], dx = a.x - b.x, dy = a.y - b.y, dd = dx * dx + dy * dy;
          if (dd > d2) continue;
          ctx.strokeStyle = `rgba(${col.rgb},${((1 - Math.sqrt(dd) / d) * .2).toFixed(3)})`;
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        }
      }
      if (mouse) {
        ctx.strokeStyle = col.ai;
        for (const n of nodes) {
          const dist = Math.hypot(n.x - mouse.x, n.y - mouse.y);
          if (dist > 180) continue;
          ctx.globalAlpha = (1 - dist / 180) * .5;
          ctx.beginPath(); ctx.moveTo(mouse.x, mouse.y); ctx.lineTo(n.x, n.y); ctx.stroke();
        }
        ctx.globalAlpha = 1;
        ctx.fillStyle = col.ai;
        ctx.beginPath(); ctx.arc(mouse.x, mouse.y, 3.5, 0, 6.283); ctx.fill();
      }
      for (const n of nodes) {
        ctx.fillStyle = n.label ? col.ai : `rgba(${col.rgb},.42)`;
        ctx.beginPath(); ctx.arc(n.x, n.y, n.r, 0, 6.283); ctx.fill();
        if (n.label) {
          ctx.strokeStyle = col.ai; ctx.globalAlpha = .35;
          ctx.beginPath(); ctx.arc(n.x, n.y, n.r + 4, 0, 6.283); ctx.stroke();
          ctx.globalAlpha = 1;
        }
      }
      ctx.font = '500 12px "Geist Mono", ui-monospace, monospace';
      ctx.fillStyle = `rgba(${col.rgb},.5)`;
      for (const n of nodes) if (n.label) ctx.fillText(n.label, n.x + 9, n.y + 4);
      for (const p of packets) {
        const x = p.a.x + (p.b.x - p.a.x) * p.t, y = p.a.y + (p.b.y - p.a.y) * p.t;
        const t0 = Math.max(0, p.t - .22);
        const x0 = p.a.x + (p.b.x - p.a.x) * t0, y0 = p.a.y + (p.b.y - p.a.y) * t0;
        const c = p.c === 'ai' ? col.ai : col.web;
        ctx.strokeStyle = c; ctx.lineWidth = 2; ctx.globalAlpha = .55;
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x, y); ctx.stroke();
        ctx.globalAlpha = 1; ctx.lineWidth = 1;
        ctx.fillStyle = c; ctx.shadowColor = c; ctx.shadowBlur = 10;
        ctx.beginPath(); ctx.arc(x, y, 2.4, 0, 6.283); ctx.fill();
        ctx.shadowBlur = 0;
      }
    }
    function loop(ts) {
      const dt = Math.min(48, ts - (last || ts));
      last = ts;
      step(dt); draw();
      raf = requestAnimationFrame(loop);
    }
    const start = () => { if (reduce || raf || document.hidden || !onScreen) return; last = 0; raf = requestAnimationFrame(loop); };
    const stop = () => { cancelAnimationFrame(raf); raf = 0; };
    new IntersectionObserver(es => { onScreen = es[0].isIntersecting; onScreen ? start() : stop(); }).observe(cv);
    document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
    hero.addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse') return;
      const r = cv.getBoundingClientRect();
      mouse = { x: e.clientX - r.left, y: e.clientY - r.top };
    });
    hero.addEventListener('pointerleave', () => { mouse = null; });
    document.addEventListener('themechange', () => { readColors(); draw(); });
    new ResizeObserver(resize).observe(cv);
    readColors();
    resize();
    start();
  }

  /* ---------- experience: lay the spans out on a time axis ---------- */
  const trace = $('#trace');
  if (trace) {
    const now = new Date();
    const nowM = now.getFullYear() * 12 + now.getMonth() + (now.getDate() - 1) / 31;
    const ym = s => { const [y, m] = s.split('-').map(Number); return y * 12 + m - 1; };
    const t0 = ym('2023-11'), t1 = nowM + 1.3;
    const pct = t => ((t - t0) / (t1 - t0) * 100).toFixed(3) + '%';
    const nowPct = (nowM - t0) / (t1 - t0);
    trace.style.setProperty('--now', pct(nowM));
    const years = [];
    for (let y = 2024; y <= now.getFullYear(); y++) if (nowPct - (y * 12 - t0) / (t1 - t0) > .08) years.push(y);
    $('.axis .scale', trace).innerHTML =
      years.map(y => `<span class="yr" style="left:${pct(y * 12)}">${y}</span>`).join('') +
      `<span class="yr now" style="left:${pct(nowM)}">now</span>`;
    $$('.span', trace).forEach((li, i) => {
      const a = ym(li.dataset.from);
      const b = li.dataset.to ? ym(li.dataset.to) + 1 : nowM;
      const bar = $('.bar', li);
      bar.style.setProperty('--l', pct(a));
      bar.style.setProperty('--w', ((b - a) / (t1 - t0) * 100).toFixed(3) + '%');
      bar.style.setProperty('--i', i);
      $('.track', li).insertAdjacentHTML('afterbegin', years.map(y => `<i class="gl" style="left:${pct(y * 12)}"></i>`).join('') + '<i class="nowl"></i>');
      const btn = $('.span-row', li);
      btn.addEventListener('click', () => {
        const open = li.classList.toggle('open');
        btn.setAttribute('aria-expanded', String(open));
        syncExpandAll();
      });
    });
    const expandAll = $('#expandAll');
    const spans = $$('.span', trace);
    function syncExpandAll() { expandAll.textContent = spans.every(s => s.classList.contains('open')) ? 'Collapse all' : 'Expand all'; }
    expandAll.addEventListener('click', () => {
      const allOpen = spans.every(s => s.classList.contains('open'));
      spans.forEach(s => { s.classList.toggle('open', !allOpen); $('.span-row', s).setAttribute('aria-expanded', String(!allOpen)); });
      syncExpandAll();
    });
    syncExpandAll();
    const traceIO = new IntersectionObserver(es => {
      if (es.some(e => e.isIntersecting)) { trace.classList.add('run'); traceIO.disconnect(); }
    }, { threshold: .25 });
    traceIO.observe(trace);
  }

  /* ---------- project diagrams: only animate while on screen ---------- */
  const svgs = $$('svg.vz');
  const vizIO = new IntersectionObserver(entries => entries.forEach(e => {
    const fig = e.target.closest('.viz');
    if (e.isIntersecting) { e.target.unpauseAnimations(); fig.classList.remove('paused'); }
    else { e.target.pauseAnimations(); fig.classList.add('paused'); }
  }), { threshold: .1 });
  svgs.forEach(s => {
    if (typeof s.pauseAnimations !== 'function') return;
    if (reduce) { s.pauseAnimations(); s.setCurrentTime(+s.dataset.still || 2); return; }
    s.pauseAnimations();
    s.closest('.viz').classList.add('paused');
    vizIO.observe(s);
  });

  /* ---------- skills: grep my work for a skill ---------- */
  const index = {};
  $$('[data-tags]').forEach(el => el.dataset.tags.split(/\s+/).filter(Boolean).forEach(t => (index[t] = index[t] || []).push(el)));
  const grepCmd = $('#grepCmd'), grepOut = $('#grepOut'), grepCount = $('#grepCount');
  function jumpTo(el) {
    if (el.classList.contains('span') && !el.classList.contains('open')) $('.span-row', el).click();
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
    el.classList.remove('hit');
    void el.offsetWidth;
    el.classList.add('hit');
    setTimeout(() => el.classList.remove('hit'), 1900);
  }
  function selectSkill(chip) {
    $$('.chip.has').forEach(c => c.setAttribute('aria-pressed', String(c === chip)));
    const label = chip.dataset.label;
    const hits = index[chip.dataset.skill] || [];
    grepCmd.textContent = `grep -rl "${label}" ~/work`;
    grepOut.replaceChildren(...hits.map((el, i) => {
      const li = document.createElement('li');
      li.style.setProperty('--i', i);
      const a = document.createElement('a');
      a.href = '#' + el.id;
      const [dir, ...rest] = el.dataset.path.split('/');
      const d = document.createElement('span');
      d.className = 'dir';
      d.textContent = dir + '/';
      a.append(d, document.createTextNode(rest.join('/')));
      a.addEventListener('click', ev => { ev.preventDefault(); jumpTo(el); });
      li.append(a);
      return li;
    }));
    grepCount.textContent = `${hits.length} ${hits.length === 1 ? 'match' : 'matches'}`;
  }
  let firstChip = null;
  $$('.chip[data-skill]').forEach(chip => {
    const hits = index[chip.dataset.skill];
    if (!hits || !hits.length) return;
    chip.dataset.label = chip.textContent.trim();
    chip.classList.add('has');
    chip.setAttribute('role', 'button');
    chip.setAttribute('tabindex', '0');
    chip.setAttribute('aria-pressed', 'false');
    chip.setAttribute('aria-label', `${chip.dataset.label}: used in ${hits.length} ${hits.length === 1 ? 'place' : 'places'}`);
    const n = document.createElement('span');
    n.className = 'n';
    n.setAttribute('aria-hidden', 'true');
    n.textContent = hits.length;
    chip.append(n);
    chip.addEventListener('click', () => selectSkill(chip));
    chip.addEventListener('mouseenter', () => selectSkill(chip));
    chip.addEventListener('focus', () => selectSkill(chip));
    chip.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectSkill(chip); } });
    if (chip.dataset.skill === 'langgraph') firstChip = chip;
  });
  if (firstChip) selectSkill(firstChip);

  /* ---------- counters: the rank climbs from last place to 16 ---------- */
  const ease = p => (p >= 1 ? 1 : 1 - Math.pow(2, -10 * p));
  const fmt = n => Math.round(n).toLocaleString('en-US');
  const countIO = new IntersectionObserver(entries => entries.forEach(e => {
    if (!e.isIntersecting) return;
    countIO.unobserve(e.target);
    const el = e.target, to = +el.dataset.count, from = +(el.dataset.from || 0);
    if (reduce) { el.textContent = fmt(to); return; }
    const t0 = performance.now(), dur = 1800;
    const tick = now => {
      const p = Math.min(1, (now - t0) / dur);
      el.textContent = fmt(from + (to - from) * ease(p));
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }), { threshold: .6 });
  $$('[data-count]').forEach(el => {
    if (!reduce) el.textContent = fmt(+(el.dataset.from || 0));
    countIO.observe(el);
  });

  /* ---------- media viewer (project photos and demo video) ---------- */
  const lb = $('#lightbox');
  if (lb && typeof lb.showModal === 'function') {
    const stage = $('.lb-stage', lb), cap = $('.lb-cap', lb), title = $('.lb-title', lb);
    $$('[data-media]').forEach(tile => tile.addEventListener('click', () => {
      const isVideo = tile.dataset.media === 'video';
      const el = document.createElement(isVideo ? 'video' : 'img');
      if (isVideo) {
        Object.assign(el, { controls: true, playsInline: true, preload: 'metadata', poster: tile.dataset.poster || '' });
      } else {
        el.alt = ($('img', tile) || {}).alt || tile.dataset.caption || '';
        el.decoding = 'async';
      }
      el.src = tile.dataset.src;
      stage.replaceChildren(el);
      cap.textContent = tile.dataset.caption || '';
      title.textContent = tile.dataset.title || 'media';
      lb.showModal();
      if (isVideo) el.play().catch(() => {});   // autoplay can be refused; the controls stay
    }));
    lb.addEventListener('close', () => { if (!lb.open) stage.replaceChildren(); });   // stops the video and frees it
    lb.addEventListener('click', e => { if (e.target === lb) lb.close(); });
    $('[data-lb-close]', lb).addEventListener('click', () => lb.close());
  }

  /* ---------- voice agent: its code loads the first time someone opens it ---------- */
  const voiceMeta = $('meta[name="voice-server"]');
  // Local previews use the local server (the hosted one only accepts the live site). 127.0.0.1, not localhost:
  // browsers send every localhost cookie (from any port) when opening the live connection, and a large
  // cookie header gets it refused with "431 Request Header Fields Too Large".
  const VOICE_URL = (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)
    ? 'http://127.0.0.1:8000'
    : ((voiceMeta && voiceMeta.content) || '').trim()).replace(/\/+$/, '');
  const voiceOn = !!VOICE_URL && 'AudioWorkletNode' in window && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  const loadScript = src => new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = src; s.onload = ok; s.onerror = no;
    document.head.append(s);
  });
  let voiceLoad = null;
  function openVoice() {
    voiceLoad = voiceLoad || Promise.all([loadScript('vendor/socket.io.min.js'), loadScript('voice.js')]);
    voiceLoad.then(() => window.__voice.open(VOICE_URL)).catch(() => { voiceLoad = null; toast('Couldn’t load the voice agent'); });
  }
  if (voiceOn) $$('[data-voice-open]').forEach(b => { b.hidden = false; b.addEventListener('click', openVoice); });

  /* ---------- command palette ---------- */
  const dlg = $('#palette'), input = $('#palInput'), list = $('#palList');
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  $$('.kbd-hint').forEach(k => { k.textContent = isMac ? '⌘K' : 'Ctrl K'; });
  const go = id => () => { const el = document.getElementById(id); el && el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' }); };
  const openUrl = url => () => window.open(url, '_blank', 'noopener');
  const cmds = [
    { t: 'Go to Experience', h: '#experience', run: go('experience') },
    { t: 'Go to Projects', h: '#projects', run: go('projects') },
    { t: 'Go to Hackathons & community', h: '#community', run: go('community') },
    { t: 'Go to Skills', h: '#skills', run: go('skills') },
    { t: 'Go to Achievements', h: '#achievements', run: go('achievements') },
    { t: 'Go to Contact', h: '#contact', run: go('contact') },
    { t: 'Open resume (PDF)', h: 'resume.pdf ↗', run: openUrl('resume.pdf') },
    { t: 'Copy email address', h: 'clipboard', run: copyEmail },
    { t: 'Write an email', h: 'mailto', run: () => { location.href = 'mailto:' + EMAIL; } },
    { t: 'Open GitHub', h: '↗', run: openUrl('https://github.com/Yuvaprakash24') },
    { t: 'Open LinkedIn', h: '↗', run: openUrl('https://www.linkedin.com/in/yuvaprakashsai-gunupuru') },
    { t: 'Switch theme', h: 'light / dark', run: toggleTheme },
    { t: 'Replay the intro', h: 'agent.run()', run: () => { go('top')(); runIntro(600); } }
  ];
  if (voiceOn) cmds.unshift({ t: 'Talk to my portfolio', h: 'voice agent', run: openVoice });
  let shown = cmds, sel = 0;
  const fuzzy = (s, q) => { let i = 0; for (const ch of q) { i = s.indexOf(ch, i); if (i < 0) return false; i++; } return true; };
  function mark() {
    $$('li[role="option"]', list).forEach((li, i) => li.setAttribute('aria-selected', String(i === sel)));
    const cur = $('#pal-' + sel);
    input.setAttribute('aria-activedescendant', cur ? cur.id : '');
    cur && cur.scrollIntoView({ block: 'nearest' });
  }
  function render() {
    const q = input.value.trim().toLowerCase();
    shown = cmds.filter(c => fuzzy(c.t.toLowerCase(), q));
    sel = Math.min(sel, Math.max(0, shown.length - 1));
    if (!shown.length) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = 'No matching command';
      list.replaceChildren(li);
      input.setAttribute('aria-activedescendant', '');
      return;
    }
    list.replaceChildren(...shown.map((c, i) => {
      const li = document.createElement('li');
      li.id = 'pal-' + i;
      li.setAttribute('role', 'option');
      const t = document.createElement('span'); t.className = 'pal-t'; t.textContent = c.t;
      const h = document.createElement('span'); h.className = 'pal-h'; h.textContent = c.h;
      li.append(t, h);
      li.addEventListener('click', () => exec(c));
      li.addEventListener('mousemove', () => { if (sel !== i) { sel = i; mark(); } });
      return li;
    }));
    mark();
  }
  function exec(c) { dlg.close(); c.run(); }
  function openPalette() {
    if (dlg.open) return;
    input.value = '';
    sel = 0;
    render();
    dlg.showModal();
    input.focus();
  }
  input.addEventListener('input', () => { sel = 0; render(); });
  input.addEventListener('keydown', e => {
    if (!shown.length) return;
    if (e.key === 'ArrowDown') { sel = (sel + 1) % shown.length; mark(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { sel = (sel - 1 + shown.length) % shown.length; mark(); e.preventDefault(); }
    else if (e.key === 'Enter') { e.preventDefault(); exec(shown[sel]); }
  });
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
  addEventListener('keydown', e => {
    if (document.querySelector('dialog[open]:not(#palette)')) return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      dlg.open ? dlg.close() : openPalette();
    } else if (e.key === '/' && !dlg.open && !/^(input|textarea|select)$/i.test(document.activeElement.tagName)) {
      e.preventDefault();
      openPalette();
    }
  });
  $$('[data-palette-open]').forEach(b => b.addEventListener('click', openPalette));
})();
