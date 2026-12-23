/* 房车旅行 · Road Trip — 治愈系横版小游戏
   纯 Canvas 2D，无外部依赖。暴露 window.RoadTrip = { mount(el) } */
(function () {
  "use strict";

  // ---------- 调色板（与网站主题一致）----------
  const C = {
    ink: "#1C2342", lime: "#D6F04F", accent: "#E2434F", sky: "#CBD7EA",
    cream: "#FFFDF9", pink: "#F9C6CC", blue: "#AFC3E6", sand: "#F6EFD9",
    green: "#7E9A76", gold: "#FFD36E", road: "#5B6172", roadEdge: "#EDEAE2"
  };

  // ---------- 昼夜天空色阶 ----------
  const SKY = [
    // [上, 下, 太阳, 远山, 近山, 树, 是否夜]
    ["#BFE3F2", "#FCE9C8", "#FFF3C4", "#C7D8E8", "#9FBBD0", "#6E9B86", 0],
    ["#F6CFB8", "#FBE0C0", "#FFD9A0", "#D9C4C8", "#B49AA8", "#7C9382", 0],
    ["#EFB79B", "#F7C9A6", "#FFBF80", "#C1A6AC", "#9A8296", "#6E8276", 0],
    ["#7C6E9E", "#E6A982", "#FFE3A8", "#8C7E9C", "#6E6386", "#4F5B63", 1],
    ["#2E2A5A", "#6B5A86", "#F7F1D8", "#4A4468", "#3A3757", "#2C3A46", 1],
    ["#171A3C", "#33305C", "#F2F0D8", "#2C2A4C", "#24243E", "#1E2C38", 1]
  ];

  function lerp(a, b, t) { return a + (b - a) * t; }
  function hex(h) { h = h.replace("#", ""); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
  function mix(a, b, t) { const x = hex(a), y = hex(b); return `rgb(${Math.round(lerp(x[0], y[0], t))},${Math.round(lerp(x[1], y[1], t))},${Math.round(lerp(x[2], y[2], t))})`; }
  function skyAt(p) {
    const f = Math.max(0, Math.min(0.999, p)) * (SKY.length - 1), i = Math.floor(f), t = f - i;
    const a = SKY[i], b = SKY[Math.min(i + 1, SKY.length - 1)];
    return {
      top: mix(a[0], b[0], t), bottom: mix(a[1], b[1], t), sun: mix(a[2], b[2], t),
      far: mix(a[3], b[3], t), mid: mix(a[4], b[4], t), tree: mix(a[5], b[5], t),
      night: lerp(a[6], b[6], t)
    };
  }
  function rr(ctx, x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }

  // ---------- 简易音效 ----------
  let AC = null, MUTED = false;
  function ac() { try { if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)(); if (AC.state === "suspended") AC.resume(); return AC; } catch (e) { return null; } }
  function beep(freq, dur, type, vol) {
    if (MUTED) return;
    const a = ac(); if (!a) return; const t = a.currentTime, o = a.createOscillator(), g = a.createGain();
    o.type = type || "sine"; o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol || .16, t + .012); g.gain.exponentialRampToValueAtTime(.0008, t + dur);
    o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + dur + .02);
  }
  const SFX = {
    jump() { beep(520, .13, "triangle", .12); },
    coin() { beep(880, .09, "sine", .12); setTimeout(() => beep(1320, .12, "sine", .1), 60); },
    fuel() { beep(440, .1, "square", .09); setTimeout(() => beep(660, .14, "triangle", .1), 70); },
    hit() { beep(180, .22, "sawtooth", .16); },
    start() { [523, 659, 784].forEach((f, i) => setTimeout(() => beep(f, .16, "triangle", .12), i * 100)); },
    over() { [392, 330, 262].forEach((f, i) => setTimeout(() => beep(f, .28, "triangle", .13), i * 180)); }
  };

  // ---------- 主程序 ----------
  function mount(el) {
    if (!el) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = 960, H = 430, GROUND = 352;

    // HUD / 覆盖层（先建结构，再把 canvas 放到最前，避免重建导致引用失效）
    el.classList.add("rt-root");
    el.innerHTML = `
      <div class="rt-hud" aria-hidden="true">
        <div class="rt-hud-l"><span class="rt-score" id="rt-score">0</span><span class="rt-unit">分</span></div>
        <div class="rt-hud-r">
          <span class="rt-hearts" id="rt-hearts">♥♥♥</span>
          <span class="rt-fuel"><i id="rt-fuelbar"></i></span>
        </div>
      </div>
      <div class="rt-btns">
        <button type="button" class="rt-ib" id="rt-sound" title="声音">♪</button>
        <button type="button" class="rt-ib" id="rt-pause" title="暂停">❚❚</button>
      </div>
      <div class="rt-overlay" id="rt-overlay">
        <div class="rt-card" id="rt-card"></div>
      </div>
      <div class="rt-tip" id="rt-tip">空格 / ↑ / 点击屏幕 · 跳过障碍　　🍃 捡星星和油桶</div>`;
    const cv = document.createElement("canvas");
    cv.className = "rt-canvas";
    el.insertBefore(cv, el.firstChild);
    const c2 = cv.getContext("2d");

    let soundOn = true, paused = false, raf = 0, dead = false, started = false;
    let state = null, keys = {}, last = 0, acc = 0;

    function size() {
      const w = el.clientWidth || 720, h = Math.round(w * H / W);
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      cv.style.height = h + "px";
    }
    size();
    const ro = (typeof ResizeObserver !== "undefined") ? new ResizeObserver(size) : null;
    if (ro) ro.observe(el); else window.addEventListener("resize", size);

    function reset() {
      state = {
        t: 0, dist: 0, speed: 245, score: 0, lives: 3, fuel: 100,
        carY: GROUND, vy: 0, jumping: false, invuln: 0,
        spawnX: 0, obs: [], items: [], parts: [], stars: [],
        clouds: Array.from({ length: 5 }, (_, i) => ({ x: i * 240 + 60, y: 40 + (i % 3) * 34, s: .7 + (i % 3) * .3 })),
        skySeed: Math.random() * 6, best: +(localStorage.getItem("rt-best") || 0)
      };
      dead = false; started = false; paused = false;
      showCard("start"); updateHUD();
    }

    function showCard(kind) {
      const ov = el.querySelector("#rt-overlay"), card = el.querySelector("#rt-card");
      if (kind === "none") { ov.classList.remove("show"); return; }
      if (kind === "start") {
        card.innerHTML = `
          <div class="rt-kicker">A LITTLE ROAD TRIP</div>
          <h3>房车旅行</h3>
          <p>开上小房车，沿着海岸线一直往南。天会慢慢黑下来，记得捡油桶、别撞上路障。</p>
          <div class="rt-how"><span><b>空格 / ↑ / 点击</b> 跳</span><span>⭐ 加分</span><span>⛽ 加油</span></div>
          <button type="button" class="rt-go" id="rt-go">出发吧 →</button>`;
      } else if (kind === "pause") {
        card.innerHTML = `<div class="rt-kicker">PAUSED</div><h3>歇一会儿</h3><p>路边风景正好，喝口水再走。</p><button type="button" class="rt-go" id="rt-go">继续 →</button>`;
      } else if (kind === "over") {
        card.innerHTML = `
          <div class="rt-kicker">TRIP OVER</div>
          <h3>${state.fuel <= 0 ? "油也没啦" : "先开到这儿"}</h3>
          <p>这一趟走了 <b>${Math.floor(state.dist / 10)} 公里</b>，得了 <b>${Math.floor(state.score)} 分</b>。</p>
          <div class="rt-best">最佳记录 ${state.best} 分${state.score >= state.best && state.score > 0 ? " · 新纪录! 🎉" : ""}</div>
          <button type="button" class="rt-go" id="rt-go">再开一趟 →</button>`;
      }
      ov.classList.add("show");
      const go = card.querySelector("#rt-go");
      if (go) go.onclick = () => {
        if (kind === "pause") { paused = false; showCard("none"); last = performance.now(); }
        else { started = true; showCard("none"); SFX.start(); last = performance.now(); }
      };
    }

    function updateHUD() {
      if (!state) return;
      el.querySelector("#rt-score").textContent = Math.floor(state.score);
      const hp = el.querySelector("#rt-hearts"); hp.textContent = "♥".repeat(state.lives) + "♡".repeat(3 - state.lives);
      el.querySelector("#rt-fuelbar").style.width = Math.max(0, state.fuel) + "%";
      el.querySelector("#rt-fuelbar").style.background = state.fuel < 25 ? C.accent : C.lime;
    }

    function jump() {
      if (!started || paused || dead || !state) return;
      if (!state.jumping) { state.vy = -560; state.jumping = true; SFX.jump(); }
    }
    function onKey(e) {
      if (!cv.isConnected) { window.removeEventListener("keydown", onKey); return; }
      if (["Space", "ArrowUp", "KeyW"].includes(e.code)) { e.preventDefault(); jump(); }
      if (e.code === "KeyP" && started && !dead) togglePause();
    }
    window.addEventListener("keydown", onKey);
    cv.addEventListener("pointerdown", (e) => { e.preventDefault(); jump(); });

    function togglePause() {
      if (!started || dead) return;
      paused = !paused;
      el.querySelector("#rt-pause").textContent = paused ? "▶" : "❚❚";
      if (paused) showCard("pause"); else { showCard("none"); last = performance.now(); }
    }
    el.querySelector("#rt-pause").onclick = togglePause;
    el.querySelector("#rt-sound").onclick = () => {
      soundOn = !soundOn; MUTED = !soundOn;
      el.querySelector("#rt-sound").textContent = soundOn ? "♪" : "×";
      el.querySelector("#rt-sound").style.opacity = soundOn ? 1 : .5;
    };

    function burst(x, y, color, n) {
      for (let i = 0; i < n; i++) state.parts.push({
        x, y, vx: (Math.random() - .5) * 220, vy: -Math.random() * 180 - 40,
        life: 1, color, r: 2 + Math.random() * 3
      });
    }

    function spawn() {
      const s = state;
      const gap = Math.max(230, 360 - s.dist * .012);
      if (s.spawnX > s.dist + W + 200) {
        // 一组元素：随机障碍 + 可选星星串 + 可选油桶
        const x = s.dist + W + 120;
        const r = Math.random();
        if (r < .72) {
          const types = ["rock", "cone", "puddle"];
          s.obs.push({ x, type: types[(Math.random() * types.length) | 0], hit: false });
        }
        if (Math.random() < .55) {
          const n = 2 + ((Math.random() * 3) | 0), arc = Math.random() < .5;
          for (let i = 0; i < n; i++) {
            const yy = arc ? GROUND - 60 - Math.sin(i / (n - 1) * Math.PI) * 90 : GROUND - 52;
            s.items.push({ x: x + i * 48, y: yy, type: "star", got: false, ph: Math.random() * 6 });
          }
        }
        if (Math.random() < .3) s.items.push({ x: x + 90, y: GROUND - 46, type: "fuel", got: false, ph: Math.random() * 6 });
        s.spawnX = x + gap;
      }
    }

    function hitObstacle(o) {
      const s = state; if (s.invuln > 0) return;
      s.invuln = 1.1; s.lives--; s.speed = Math.max(150, s.speed * .72);
      SFX.hit(); burst(o.x, GROUND - 20, C.accent, 12);
      if (s.lives <= 0) endGame();
    }

    function endGame() {
      if (dead) return; dead = true; started = false;
      state.score = Math.floor(state.score);
      if (state.score > state.best) { state.best = state.score; localStorage.setItem("rt-best", state.best); }
      SFX.over(); updateHUD(); showCard("over");
    }

    function update(dt) {
      const s = state;
      s.t += dt; s.invuln = Math.max(0, s.invuln - dt);
      if (!started || paused || dead) { updateParts(dt); return; }
      s.speed = Math.min(430, s.speed + dt * 3.5);
      s.dist += s.speed * dt;
      s.fuel -= dt * 2.0;
      s.score += s.speed * dt * .012;
      if (s.fuel <= 0) { s.fuel = 0; endGame(); }

      // 跳跃物理
      if (s.jumping) {
        s.vy += 1500 * dt; s.carY += s.vy * dt;
        if (s.carY >= GROUND) { s.carY = GROUND; s.vy = 0; s.jumping = false; }
      }
      const carX = 210, carW = 118, carTop = s.carY - 74;

      spawn();
      // 障碍移动 + 碰撞
      s.obs = s.obs.filter(o => o.x > s.dist - 80);
      for (const o of s.obs) {
        const ox = o.x - s.dist;
        if (!o.hit && ox < carX + carW && ox > carX - 30) {
          const oh = o.type === "puddle" ? 12 : 34;
          const oy = GROUND - oh;
          if (carTop < GROUND && s.carY > oy + 6) { o.hit = true; hitObstacle(o); }
        }
      }
      // 收集物
      s.items = s.items.filter(it => it.x > s.dist - 60 && !it.got);
      for (const it of s.items) {
        const ix = it.x - s.dist;
        if (ix < carX + carW + 8 && ix > carX - 8) {
          const cy = it.y + Math.sin(s.t * 3 + it.ph) * 5;
          if (cy > carTop - 20 && cy < s.carY + 10) {
            it.got = true;
            if (it.type === "star") { s.score += 25; SFX.coin(); burst(ix, cy, C.gold, 8); }
            else { s.fuel = Math.min(100, s.fuel + 28); SFX.fuel(); burst(ix, cy, C.lime, 8); }
          }
        }
      }
      updateParts(dt);
      updateHUD();
    }
    function updateParts(dt) {
      const s = state; if (!s) return;
      s.parts = s.parts.filter(p => p.life > 0);
      for (const p of s.parts) { p.x -= state.speed * dt * .5; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 420 * dt; p.life -= dt * 1.8; }
    }

    // ---------- 绘制 ----------
    function draw() {
      const s = state; if (!s) return;
      const w = cv.width / dpr, h = cv.height / dpr, sx = w / W, sy = h / H;
      c2.setTransform(dpr * sx, 0, 0, dpr * sy, 0, 0);
      c2.clearRect(0, 0, W, H);

      const sky = skyAt(((s.dist / 9000) % 1 + 1) % 1);
      const g = c2.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, sky.top); g.addColorStop(1, sky.bottom);
      c2.fillStyle = g; c2.fillRect(0, 0, W, H);

      // 星星（夜）
      if (sky.night > .25) {
        c2.save(); c2.globalAlpha = Math.min(.9, sky.night);
        for (let i = 0; i < 46; i++) {
          const x = (i * 173.7) % W, y = (i * 89.3) % 210;
          c2.fillStyle = i % 4 === 0 ? C.lime : "#FFFDF9";
          c2.beginPath(); c2.arc(x, y, i % 5 === 0 ? 2 : 1.1, 0, 7); c2.fill();
        }
        c2.restore();
      }

      // 太阳 / 月亮
      const sunX = W * .78, sunY = 96 + Math.sin(s.dist / 9000 * Math.PI * 2) * 26;
      c2.save();
      c2.globalAlpha = .35; c2.fillStyle = sky.sun;
      c2.beginPath(); c2.arc(sunX, sunY, 66, 0, 7); c2.fill();
      c2.globalAlpha = 1; c2.beginPath(); c2.arc(sunX, sunY, 40, 0, 7); c2.fill();
      c2.restore();

      // 云
      drawClouds(s, sky);

      // 远山（视差 0.12）
      drawHills(s, sky.far, GROUND - 40, 0.12, 150, 1);
      drawHills(s, sky.mid, GROUND - 8, 0.28, 96, 2);

      // 近景树林（视差 0.5）
      drawTrees(s, sky.tree, GROUND + 6, 0.5, 210);

      // 草地
      c2.fillStyle = sky.night > .5 ? mix(sky.tree, C.ink, .35) : mix(sky.tree, C.lime, .2);
      c2.fillRect(0, GROUND, W, H - GROUND);

      // 公路
      c2.fillStyle = sky.night > .5 ? "#2A2B3E" : C.road;
      c2.fillRect(0, GROUND + 24, W, 74);
      c2.fillStyle = sky.night > .5 ? "#3B3D55" : C.roadEdge;
      c2.fillRect(0, GROUND + 24, W, 4);
      c2.fillRect(0, GROUND + 94, W, 4);
      // 中线虚线
      c2.fillStyle = sky.night > .5 ? "#C9C2A0" : "#F4EBC8";
      const off = (s.dist * 1.4) % 84;
      for (let x = -off; x < W; x += 84) c2.fillRect(x, GROUND + 58, 40, 5);

      // 收集物 / 障碍（按 x 排序，远的先画）
      const ents = [];
      for (const it of s.items) ents.push({ x: it.x - s.dist, kind: it.type, it });
      for (const o of s.obs) ents.push({ x: o.x - s.dist, kind: "obs", o });
      ents.sort((a, b) => b.x - a.x);
      for (const e of ents) {
        if (e.x < -60 || e.x > W + 60) continue;
        if (e.kind === "star") drawStar(e.x, e.it.y + Math.sin(s.t * 3 + e.it.ph) * 5, s.t);
        else if (e.kind === "fuel") drawFuel(e.x, e.it.y + Math.sin(s.t * 3 + e.it.ph) * 5);
        else drawObstacle(e.x, e.o);
      }

      // 房车
      drawRV(s, carX(), s.carY, sky);

      // 粒子
      for (const p of s.parts) {
        c2.globalAlpha = Math.max(0, p.life); c2.fillStyle = p.color;
        c2.beginPath(); c2.arc(p.x, p.y, p.r, 0, 7); c2.fill();
      }
      c2.globalAlpha = 1;

      // 速度线
      if (s.speed > 320) {
        c2.strokeStyle = "rgba(255,255,255,.25)"; c2.lineWidth = 2;
        for (let i = 0; i < 5; i++) {
          const y = 70 + i * 52, x = (s.dist * 2 + i * 210) % (W + 200) - 100;
          c2.beginPath(); c2.moveTo(x, y); c2.lineTo(x - 46, y); c2.stroke();
        }
      }
    }

    function carX() { return 210; }

    function drawClouds(s, sky) {
      c2.save();
      for (const cl of s.clouds) {
        const x = ((cl.x - s.dist * .18 * cl.s) % (W + 260) + W + 260) % (W + 260) - 130;
        c2.globalAlpha = .8 - sky.night * .5;
        c2.fillStyle = sky.night > .5 ? "#EDEAF2" : "#FFFFFF";
        const y = cl.y, sc = cl.s, r = 20 * sc;
        c2.beginPath();
        c2.arc(x, y, r, 0, 7); c2.arc(x + r * .9, y - r * .35, r * 1.15, 0, 7);
        c2.arc(x + r * 2, y, r * .9, 0, 7); c2.arc(x + r, y + r * .35, r, 0, 7);
        c2.fill();
      }
      c2.restore();
    }

    function drawHills(s, color, baseY, par, amp, seed) {
      c2.fillStyle = color;
      c2.beginPath(); c2.moveTo(0, H);
      const step = 120, off = (s.dist * par) % step;
      for (let x = -step; x <= W + step; x += step) {
        const idx = Math.floor((x + s.dist * par) / step);
        const hh = amp * (.6 + ((Math.sin(idx * 2.7 + seed) + 1) / 2) * .8);
        const px = x - off;
        c2.quadraticCurveTo(px + step / 2, baseY - hh * 2, px + step, baseY);
      }
      c2.lineTo(W, H); c2.closePath(); c2.fill();
    }

    function drawTrees(s, color, baseY, par, gap) {
      c2.fillStyle = color;
      const off = (s.dist * par) % gap;
      for (let x = -gap; x <= W + gap; x += gap) {
        const idx = Math.floor((x + s.dist * par) / gap);
        const px = x - off, sc = .8 + ((Math.sin(idx * 4.1) + 1) / 2) * .5;
        const th = 46 * sc, tw = 26 * sc;
        c2.fillStyle = mix(color, C.ink, .12);
        c2.fillRect(px - 3 * sc, baseY - 14 * sc, 6 * sc, 20 * sc);
        c2.fillStyle = color;
        c2.beginPath();
        c2.moveTo(px, baseY - th - 10 * sc);
        c2.lineTo(px + tw, baseY - 6 * sc);
        c2.lineTo(px - tw, baseY - 6 * sc); c2.closePath(); c2.fill();
      }
    }

    function drawStar(x, y, t) {
      c2.save(); c2.translate(x, y); c2.rotate(t * 2);
      c2.fillStyle = C.gold; c2.shadowColor = C.gold; c2.shadowBlur = 12;
      c2.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = i * Math.PI / 5 - Math.PI / 2, r = i % 2 ? 6 : 13;
        c2.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      c2.closePath(); c2.fill(); c2.restore();
    }

    function drawFuel(x, y) {
      c2.save(); c2.translate(x, y);
      c2.fillStyle = C.accent; rr(c2, -13, -16, 26, 32, 6); c2.fill();
      c2.fillStyle = C.cream; c2.fillRect(-13, -3, 26, 7);
      c2.fillStyle = C.ink; c2.font = "bold 13px system-ui"; c2.textAlign = "center"; c2.textBaseline = "middle";
      c2.fillText("⛽", 0, 1); c2.restore();
    }

    function drawObstacle(x, o) {
      c2.save(); c2.translate(x, 0);
      if (o.type === "rock") {
        c2.fillStyle = "#8A8C99"; c2.beginPath();
        c2.moveTo(-22, GROUND); c2.lineTo(-14, GROUND - 26); c2.lineTo(6, GROUND - 32);
        c2.lineTo(22, GROUND - 14); c2.lineTo(20, GROUND); c2.closePath(); c2.fill();
        c2.fillStyle = "#A6A8B3"; c2.beginPath(); c2.moveTo(-14, GROUND - 26); c2.lineTo(6, GROUND - 32); c2.lineTo(2, GROUND - 14); c2.lineTo(-18, GROUND - 12); c2.closePath(); c2.fill();
      } else if (o.type === "cone") {
        c2.fillStyle = "#F07A3C"; c2.beginPath(); c2.moveTo(0, GROUND - 40); c2.lineTo(16, GROUND); c2.lineTo(-16, GROUND); c2.closePath(); c2.fill();
        c2.fillStyle = C.cream; c2.fillRect(-10, GROUND - 20, 20, 6);
        c2.fillStyle = "#D8CFC4"; rr(c2, -20, GROUND - 4, 40, 6, 2); c2.fill();
      } else {
        c2.fillStyle = "rgba(120,170,210,.75)"; c2.beginPath();
        c2.ellipse(0, GROUND + 2, 26, 8, 0, 0, 7); c2.fill();
        c2.fillStyle = "rgba(255,255,255,.5)"; c2.beginPath(); c2.ellipse(-7, GROUND, 9, 3, 0, 0, 7); c2.fill();
      }
      c2.restore();
    }

    function drawRV(s, x, y, sky) {
      c2.save(); c2.translate(x, y);
      if (s.invuln > 0 && Math.floor(s.invuln * 14) % 2) c2.globalAlpha = .45;
      const bounce = s.jumping ? 0 : Math.sin(s.t * 12) * 1.2;
      c2.translate(0, bounce);

      // 影子
      c2.save(); c2.globalAlpha *= .25; c2.fillStyle = C.ink;
      c2.beginPath(); c2.ellipse(4, GROUND - y, 62, 9, 0, 0, 7); c2.fill(); c2.restore();

      // 车轮
      const wheels = [[-32, -12], [42, -12]];
      for (const [wx, wy] of wheels) {
        c2.fillStyle = C.ink; c2.beginPath(); c2.arc(wx, wy, 17, 0, 7); c2.fill();
        c2.fillStyle = "#C8CCD8"; c2.beginPath(); c2.arc(wx, wy, 8, 0, 7); c2.fill();
        c2.strokeStyle = C.ink; c2.lineWidth = 2;
        const rot = s.dist / 22;
        c2.beginPath(); c2.moveTo(wx + Math.cos(rot) * 8, wy + Math.sin(rot) * 8); c2.lineTo(wx - Math.cos(rot) * 8, wy - Math.sin(rot) * 8); c2.stroke();
      }

      // 车身
      c2.fillStyle = C.cream; rr(c2, -58, -74, 118, 62, 14); c2.fill();
      c2.fillStyle = C.accent; rr(c2, -58, -40, 118, 12, 4); c2.fill();
      // 车头
      c2.fillStyle = C.cream; rr(c2, 46, -58, 22, 46, 10); c2.fill();
      c2.fillStyle = sky.night > .5 ? C.gold : C.sky; rr(c2, 50, -52, 14, 16, 4); c2.fill();
      // 车窗
      c2.fillStyle = sky.night > .5 ? "#4A5880" : C.sky; rr(c2, -44, -66, 34, 22, 5); c2.fill(); rr(c2, -4, -66, 32, 22, 5); c2.fill();
      c2.fillStyle = "rgba(255,255,255,.6)"; rr(c2, -42, -64, 12, 8, 3); c2.fill();
      // 车门
      c2.strokeStyle = "#D8D2C8"; c2.lineWidth = 1.5; rr(c2, -6, -42, 30, 26, 3); c2.stroke();
      // 车顶行李
      c2.fillStyle = C.brown || "#C9A06A"; rr(c2, -36, -84, 40, 10, 3); c2.fill();
      c2.fillStyle = C.green; rr(c2, -30, -90, 16, 8, 3); c2.fill();
      // 小旗
      c2.strokeStyle = C.ink; c2.lineWidth = 2; c2.beginPath(); c2.moveTo(-52, -74); c2.lineTo(-52, -100); c2.stroke();
      c2.fillStyle = C.lime; c2.beginPath(); c2.moveTo(-52, -100); c2.lineTo(-30, -95 + Math.sin(s.t * 8) * 3); c2.lineTo(-52, -88); c2.closePath(); c2.fill();
      // 车灯
      c2.fillStyle = C.gold; c2.beginPath(); c2.arc(66, -20, 5, 0, 7); c2.fill();
      if (sky.night > .5) { c2.globalAlpha *= .35; c2.beginPath(); c2.arc(66, -20, 14, 0, 7); c2.fill(); c2.globalAlpha = s.invuln > 0 && Math.floor(s.invuln * 14) % 2 ? .45 : 1; }
      // 猫（车窗里）
      c2.fillStyle = C.ink; c2.beginPath(); c2.arc(-27, -54, 5, 0, 7); c2.fill();
      c2.beginPath(); c2.moveTo(-31, -57); c2.lineTo(-30, -61); c2.lineTo(-27, -57); c2.lineTo(-24, -61); c2.lineTo(-23, -57); c2.fill();
      c2.restore();
    }

    // ---------- 循环 ----------
    function frame(now) {
      if (!cv.isConnected) { if (ro) ro.disconnect(); window.removeEventListener("keydown", onKey); return; }
      if (!last) last = now;
      let dt = (now - last) / 1000; last = now;
      if (dt > .05) dt = .05;
      update(dt); draw();
      raf = requestAnimationFrame(frame);
    }

    reset();
    raf = requestAnimationFrame(frame);

    // 静音包装
    window.__rtSoundOn = () => soundOn;
  }

  window.RoadTrip = { mount };
})();
