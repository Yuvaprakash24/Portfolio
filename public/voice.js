/* Voice panel: talk to the portfolio's voice agent.
   You speak → AudioWorklet (16 kHz PCM) → Socket.IO "mic_audio" → server → Gemini Live
   Gemini's 24 kHz reply → server → "bot_audio" → scheduled back to back, so it plays without gaps.
   Loaded by app.js the first time someone opens the panel. */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const EMAIL = 'yuvaprakashsaigunupuru@gmail.com';
  const OUT_RATE = 24000;
  // While the agent is talking, the mic only counts as you talking over it above this
  // loudness (0 to 1). Below it is most likely the agent's own voice from your speakers.
  const BARGE_IN_RMS = 0.04;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const dlg = $('#voice'), stateEl = $('#vState'), hint = $('#vHint'), logEl = $('#vLog');
  const callBtn = $('#vCall'), muteBtn = $('#vMute'), timerEl = $('#vTimer'), canvas = $('#vViz');
  const g = canvas.getContext('2d');

  const IDLE_HINT = 'Ask me about my experience, projects or skills. Headphones work best.';
  const ENDED = {
    time_limit: 'That was the 5-minute limit for one call. Start another anytime.',
    upstream_closed: 'The voice model ended the call. Start a new one anytime.',
    error: 'Something went wrong on the voice server.'
  };

  let url = '', socket = null, ctx = null, stream = null, worklet = null;
  let micAn = null, outAn = null, outGain = null, micBins = null, outBins = null;
  let live = false, connecting = false, muted = false, playEnd = 0, hot = 0;
  const sources = new Set();
  let line = null, lineRole = '', timer = 0, raf = 0, phase = '';
  let colors = {}, bars = new Float32Array(56), lastW = 0, lastH = 0;

  /* ---------- status ---------- */
  function setPhase(p, label) {
    if (phase === p && stateEl.textContent === label) return;
    phase = p;
    stateEl.dataset.state = p;
    stateEl.textContent = label;
  }
  const say = msg => { hint.textContent = msg; };
  const agentTalking = () => !!ctx && ctx.currentTime < playEnd;

  async function checkHealth() {
    say('Checking the voice server…');
    const slow = setTimeout(() => say('Waking the voice server up. This can take up to a minute…'), 2500);
    try {
      const r = await fetch(url + '/health', { cache: 'no-store', signal: AbortSignal.timeout(70000) });
      const h = await r.json();
      if (live || connecting) return;
      if (!h.ok) { setPhase('error', 'offline'); say(`The voice agent is offline right now. You can email me at ${EMAIL}.`); return; }
      say(h.busy ? 'A few people are talking to me right now, but you can still try.' : IDLE_HINT);
    } catch (e) {
      if (live || connecting) return;
      setPhase('error', 'offline');
      say(`The voice server isn't reachable right now. You can email me at ${EMAIL}.`);
    } finally {
      clearTimeout(slow);
    }
  }

  /* ---------- call ---------- */
  async function start() {
    if (live || connecting) return;
    connecting = true;
    callBtn.disabled = true;
    setPhase('run', 'connecting');
    say('Asking for your microphone…');
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }
      });
      await ctx.audioWorklet.addModule('voice-worklet.js');
      if (ctx.state === 'suspended') await ctx.resume();
    } catch (e) {
      connecting = false;
      cleanup();
      callBtn.disabled = false;
      setPhase('error', 'no mic');
      say(e && e.name === 'NotAllowedError'
        ? 'Microphone access was blocked. Allow it in your browser to talk to me.'
        : 'Your browser couldn’t start the microphone.');
      return;
    }

    const src = ctx.createMediaStreamSource(stream);
    micAn = ctx.createAnalyser(); micAn.fftSize = 256; micAn.smoothingTimeConstant = .6;
    worklet = new AudioWorkletNode(ctx, 'mic-capture');
    const sink = ctx.createGain(); sink.gain.value = 0;      // keeps the worklet running, silently
    src.connect(micAn);
    src.connect(worklet); worklet.connect(sink); sink.connect(ctx.destination);
    outGain = ctx.createGain();
    outAn = ctx.createAnalyser(); outAn.fftSize = 256; outAn.smoothingTimeConstant = .6;
    outGain.connect(outAn); outAn.connect(ctx.destination);
    micBins = new Uint8Array(micAn.frequencyBinCount);
    outBins = new Uint8Array(outAn.frequencyBinCount);
    worklet.port.onmessage = e => sendMic(e.data);

    say('Connecting to the voice agent…');
    socket = io(url, { transports: ['websocket'], reconnection: false, timeout: 60000 });
    socket.on('connect', () => socket.emit('start_session', {}));
    socket.on('connect_error', () => fail('The voice server isn’t reachable right now.'));
    socket.on('session_ready', d => {
      connecting = false;
      live = true;
      callBtn.disabled = false;
      callBtn.textContent = 'End call';
      callBtn.classList.remove('solid');
      muteBtn.disabled = false;
      setPhase('live', 'listening');
      say('Listening. Just talk, and feel free to interrupt me.');
      startTimer(d && d.max_seconds || 300);
    });
    socket.on('bot_audio', play);
    socket.on('transcript', d => d && caption(d.role, d.text));
    socket.on('interrupted', () => {
      stopPlayback();
      if (lineRole === 'agent' && line) line.classList.add('cut');
      line = null; lineRole = '';
    });
    socket.on('turn_complete', () => { if (lineRole === 'agent') { line = null; lineRole = ''; } });
    socket.on('session_error', d => fail((d && d.message) || 'The voice agent couldn’t start.'));
    socket.on('session_ended', d => end(ENDED[d && d.reason] || 'The call ended. Start a new one anytime.'));
    socket.on('disconnect', () => { if (live) end('The connection dropped. Start a new call anytime.'); });
    startViz();
  }

  function sendMic(buf) {
    if (!live || !socket) return;
    if (muted) { socket.emit('mic_audio', new ArrayBuffer(buf.byteLength)); return; }
    if (agentTalking()) {
      const pcm = new Int16Array(buf);
      let sum = 0;
      for (let i = 0; i < pcm.length; i++) sum += pcm[i] * pcm[i];
      hot = Math.sqrt(sum / pcm.length) / 32768 > BARGE_IN_RMS ? hot + 1 : 0;
      // Send silence instead of the agent's own echo, until you've clearly spoken for 200 ms.
      if (hot < 2) { socket.emit('mic_audio', new ArrayBuffer(buf.byteLength)); return; }
    } else {
      hot = 0;
    }
    socket.emit('mic_audio', buf);
  }

  function play(data) {
    if (!ctx || !live || !data) return;
    const ab = data instanceof ArrayBuffer ? data : data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
    const pcm = new Int16Array(ab);
    if (!pcm.length) return;
    const buf = ctx.createBuffer(1, pcm.length, OUT_RATE);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 32768;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(outGain);
    const at = Math.max(ctx.currentTime + .05, playEnd);
    src.start(at);
    playEnd = at + buf.duration;
    sources.add(src);
    src.onended = () => sources.delete(src);
  }

  function stopPlayback() {
    sources.forEach(s => { try { s.stop(); } catch (e) {} });
    sources.clear();
    playEnd = 0;
    hot = 0;
  }

  function caption(role, text) {
    if (!text || (role !== 'user' && role !== 'agent')) return;
    if (!line || lineRole !== role) {
      line = document.createElement('p');
      line.className = 'vl ' + role;
      const who = document.createElement('span');
      who.className = 'who mono';
      who.textContent = role === 'user' ? 'you' : 'yuva.ai';
      const t = document.createElement('span');
      t.className = 'txt';
      line.append(who, t);
      logEl.append(line);
      lineRole = role;
      while (logEl.children.length > 60) logEl.firstElementChild.remove();
    }
    const t = line.lastChild;
    t.textContent = (t.textContent + text).replace(/^\s+/, '');
    logEl.scrollTop = logEl.scrollHeight;
  }

  function startTimer(seconds) {
    const until = Date.now() + seconds * 1000;
    const tick = () => {
      const left = Math.max(0, Math.round((until - Date.now()) / 1000));
      timerEl.textContent = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
    };
    clearInterval(timer);
    tick();
    timer = setInterval(tick, 1000);
  }

  function end(msg, isError) {
    live = false;
    connecting = false;
    if (socket) {
      try { socket.emit('stop_session'); } catch (e) {}
      socket.removeAllListeners();
      socket.disconnect();
      socket = null;
    }
    cleanup();
    clearInterval(timer);
    timerEl.textContent = '';
    callBtn.disabled = false;
    callBtn.textContent = 'Start call';
    callBtn.classList.add('solid');
    setMuted(false);
    muteBtn.disabled = true;
    setPhase(isError ? 'error' : 'idle', isError ? 'offline' : 'ended');
    if (msg) say(msg);
  }

  function fail(msg) { end(`${msg} You can also email me at ${EMAIL}.`, true); }

  function cleanup() {
    stopPlayback();
    if (worklet) { worklet.port.onmessage = null; worklet.disconnect(); worklet = null; }
    if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
    if (ctx) { ctx.close().catch(() => {}); ctx = null; }
    micAn = outAn = outGain = null;
    line = null; lineRole = '';
  }

  function setMuted(m) {
    muted = m;
    muteBtn.setAttribute('aria-pressed', String(m));
    muteBtn.setAttribute('aria-label', m ? 'Unmute microphone' : 'Mute microphone');
    if (live) say(m ? 'Muted. I can’t hear you until you unmute.' : 'Listening. Just talk, and feel free to interrupt me.');
  }

  /* ---------- visualizer: a ring of bars, orange when you talk, blue when I do ---------- */
  function readColors() {
    const cs = getComputedStyle(document.documentElement);
    colors = { ai: cs.getPropertyValue('--ai').trim(), web: cs.getPropertyValue('--web').trim(), line: cs.getPropertyValue('--line-2').trim(), faint: cs.getPropertyValue('--faint').trim() };
  }
  document.addEventListener('themechange', readColors);

  function startViz() { if (!raf && dlg.open) raf = requestAnimationFrame(draw); }

  function draw(now) {
    raf = dlg.open ? requestAnimationFrame(draw) : 0;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    if (w !== lastW || h !== lastH) { canvas.width = w * dpr; canvas.height = h * dpr; lastW = w; lastH = h; }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);

    const talking = agentTalking();
    if (live) setPhase(talking ? 'speaking' : 'live', talking ? 'speaking' : (muted ? 'muted' : 'listening'));
    const an = talking ? outAn : (live && !muted ? micAn : null);
    const bins = talking ? outBins : micBins;
    if (an) an.getByteFrequencyData(bins);
    const n = bars.length, half = n / 2;
    for (let i = 0; i < n; i++) {
      // mirror the speech range (the lower bins) around the ring
      const k = i < half ? i : n - 1 - i;
      let v = an ? bins[2 + Math.floor(k * 1.6)] / 255 : 0;
      if (!an && !reduce && (live || connecting)) v = .08 + .06 * Math.sin(now / 420 + i * .5);
      bars[i] += (v - bars[i]) * .35;
    }

    const cx = w / 2, cy = h / 2, r0 = Math.min(w, h) * .26, maxLen = Math.min(w, h) * .2;
    const col = talking ? colors.web : (live || connecting ? colors.ai : colors.faint);
    let energy = 0;
    g.lineCap = 'round';
    g.lineWidth = Math.max(2, r0 * .07);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2, v = bars[i];
      energy += v;
      g.strokeStyle = v > .04 ? col : colors.line;
      g.globalAlpha = .35 + Math.min(.65, v * 1.4);
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * (r0 + 6), cy + Math.sin(a) * (r0 + 6));
      g.lineTo(cx + Math.cos(a) * (r0 + 6 + 3 + v * maxLen), cy + Math.sin(a) * (r0 + 6 + 3 + v * maxLen));
      g.stroke();
    }
    energy /= n;
    g.globalAlpha = .12 + Math.min(.3, energy);
    g.fillStyle = col;
    g.beginPath(); g.arc(cx, cy, r0 * (.92 + Math.min(.12, energy * .5)), 0, Math.PI * 2); g.fill();
    g.globalAlpha = 1;
    g.lineWidth = 1.5;
    g.strokeStyle = col;
    g.beginPath(); g.arc(cx, cy, r0 * .92, 0, Math.PI * 2); g.stroke();
    // mic glyph
    const s = r0 / 34;
    g.lineWidth = 2.2 * s;
    g.beginPath();
    g.moveTo(cx - 5 * s, cy - 9 * s); g.lineTo(cx - 5 * s, cy + 1 * s);
    g.arc(cx, cy + 1 * s, 5 * s, Math.PI, 0, true);
    g.lineTo(cx + 5 * s, cy - 9 * s);
    g.arc(cx, cy - 9 * s, 5 * s, 0, Math.PI, true);
    g.moveTo(cx - 10 * s, cy); g.arc(cx, cy, 10 * s, Math.PI, 0, true);
    g.moveTo(cx, cy + 10 * s); g.lineTo(cx, cy + 15 * s);
    g.stroke();
  }

  /* ---------- wiring ---------- */
  callBtn.addEventListener('click', () => (live || connecting ? end('Call ended. Start a new one anytime.') : start()));
  muteBtn.addEventListener('click', () => live && setMuted(!muted));
  dlg.addEventListener('close', () => { if (live || connecting) end(''); });
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
  dlg.querySelector('[data-voice-close]').addEventListener('click', () => dlg.close());

  window.__voice = {
    open(serverUrl) {
      url = serverUrl;
      readColors();
      if (!dlg.open) dlg.showModal();
      if (!live && !connecting) {
        setPhase('idle', 'idle');
        say(IDLE_HINT);
        checkHealth();
      }
      callBtn.focus();
      startViz();
    }
  };
})();
