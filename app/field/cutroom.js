// The Cut tab is a cut player. Two decks: one plays and the other waits on the
// next shot's first frame, so a cut is a swap and never a load. Playback only
// ever runs inside a shot's range: at its out point the deck stops and holds
// the frame until the next shot can play. A timeline shows every shot at its
// length over the film's sound, with a playhead to drag.
import { $, act, clock, esc, framing, icon, panel, thumb } from "./ui.js";
import { media } from "./playback.js";
import { captions } from "./timeline.js";
import { bedPlayer } from "./music.js";
import { duration, resolve, shotAt } from "./library.js";
import { changeEdge } from "./speech.js";
import { stripStats, trim } from "./editor.js";
import { remember } from "./actions.js";
import { api } from "./workspace.js";

const FRAME = 1 / 30, SHORTEST = .2, LOCAL = /^[0-9a-f]{32}$/;
const WAVES = new Map();
let room = null, quiet = true, waveQueue = Promise.resolve();

// Video gets the browser's few connections to the studio first. Thumbnails
// and waveforms wait until both decks have loaded, then load two at a time.
function reveal() {
  const images = [...document.querySelectorAll(".desk img[data-src]")];
  const next = () => {
    // Another reveal may have claimed timeline frames during a trim redraw.
    let im;
    do { im = images.shift(); } while (im && (!im.isConnected || !im.dataset.src));
    if (!im) return;
    im.onload = im.onerror = next;
    im.src = im.dataset.src;
    im.removeAttribute("data-src");
  };
  next();
  next();
}

const editing = c => c.view === "films" && c.mode === "Cut" && c.doc?.kind === "film";
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round = v => +v.toFixed(3);
const typing = el => el.closest?.("input, select, textarea, [contenteditable]");

// The shots that can play, in order, with where each starts in the film.
function sequence(c) {
  let at = 0;
  return c.doc.scenes.flatMap((scene, i) => {
    if (!scene.shot || !resolve(c.lib, scene)) return [];
    const item = { i, scene, start: at, len: duration(scene) };
    at += item.len;
    return [item];
  });
}

const button = (label, cut, glyph, cls = "") => `<button class="icon-button ${cls}" type="button" data-cut="${cut}"
  title="${esc(label)}" aria-label="${esc(label.replace(/ \(.*\)$/, ""))}">${icon(glyph)}</button>`;

export function cutPlayer(c) {
  const seq = sequence(c), total = seq.reduce((t, x) => t + x.len, 0);
  const ratio = (c.doc.ratio || "16:9").replace(":", "/");
  return `<div class="cut-player stack">
    <div class="viewer framed"><div class="picture cut-frame" style="--aspect:${esc(ratio)}">
      <video class="deck live" id="player" playsinline preload="auto"></video><video class="deck" playsinline preload="auto"></video>
      <span class="overline" data-overlay="title"></span><span class="subtitle" data-overlay="caption"></span></div></div>
    <div class="transport cluster">
      ${button("Previous shot (↑)", "prev", "skip-back")}${button("Previous frame (←)", "back", "frame-back")}
      ${button("Play (Space)", "play", "play", "primary")}
      ${button("Next frame (→)", "fwd", "frame-next")}${button("Next shot (↓)", "next", "skip-forward")}
      <span class="mono cut-clock"><span id="cut-clock">0:00.0</span> <span class="meta">/ ${clock(total)}</span></span>
      ${button("Mute (M)", "mute", c.cutMuted ? "volume-x" : "volume", "push")}
    </div>
    <p class="meta" id="cut-status" role="status"></p></div>`;
}

export function cutTimeline(c) {
  const seq = sequence(c), total = seq.reduce((t, x) => t + x.len, 0) || 1;
  const step = [1, 2, 5, 10, 15, 30, 60].find(s => total / s <= 14 * (c.zoom || 1)) || 120;
  const ticks = Array.from({ length: Math.floor(total / step) + 1 }, (_, n) => n * step).filter(v => v / total < .97)
    .map(v => `<span class="tick mono" style="left:${(v / total * 100).toFixed(3)}%">${v ? clock(v).replace(/\.0$/, "") : "0"}</span>`).join("");
  const blocks = seq.map(x => `<button class="tl-clip${x.i === c.index ? " on" : ""}" type="button" data-clip="${x.i}"
    aria-label="Shot ${x.i + 1}, ${x.len.toFixed(1)} seconds${x.scene.locked ? ", locked" : ""}" aria-pressed="${x.i === c.index}"
    style="flex:${x.len.toFixed(3)} 1 0" title="${x.scene.locked ? "Locked · " : ""}${esc(x.scene.line || x.scene.label || "Shot " + (x.i + 1))} · ${x.len.toFixed(1)} s">
    ${thumb(shotAt(c.lib, x.scene, (x.scene.in + x.scene.out) / 2)).replace(' src="', ' data-src="')}
    ${x.scene.locked ? `<span class="tl-lock">${icon("lock", 13)}</span>` : ""}
    <span class="tl-name">Shot ${x.i + 1}</span><span class="mono">${x.len.toFixed(1)} s</span></button>`).join("");
  const zoom = `<select class="sm" id="tl-zoom" aria-label="Timeline zoom">${[[1, "Fit"], [2, "2×"], [4, "4×"], [8, "8×"]]
    .map(([v, n]) => `<option value="${v}"${v === (c.zoom || 1) ? " selected" : ""}>${n}</option>`).join("")}</select>`;
  return panel("Timeline", `<div class="tl-scroll" id="tl-scroll"><div class="tl" id="tl" style="width:${(c.zoom || 1) * 100}%">
      <div class="tl-ruler tl-scrub">${ticks}</div>
      <div class="tl-clips">${blocks}</div>
      <div class="tl-audio tl-scrub"><canvas id="tl-wave"></canvas></div>
      <div class="tl-head" id="tl-head"></div></div></div>`,
    `<span class="mono">${seq.length} ${seq.length === 1 ? "shot" : "shots"} · ${clock(seq.reduce((t, x) => t + x.len, 0))}</span> ${zoom}
     ${act("Review cut", "reviewCut", "", "sm")}${act("Full screen", "playCut", "", "sm", "maximize")}`, false);
}

// Waveforms load once per shot and repaint when they arrive.
function wave(id) {
  if (!LOCAL.test(id || "") || quiet) return null;
  if (!WAVES.has(id)) {
    const load = () => api("wave?id=" + encodeURIComponent(id))
      .then(w => { WAVES.set(id, w); room?.paint(); }, () => WAVES.set(id, null));
    WAVES.set(id, waveQueue = waveQueue.then(load));
  }
  const w = WAVES.get(id);
  return w instanceof Promise ? null : w;
}
const loudest = () => Math.max(.001, ...[...WAVES.values()].filter(w => w?.peaks).map(w => w.peaks.reduce((a, b) => Math.max(a, b), 0)));

function canvas2d(cv) {
  const box = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  cv.width = Math.ceil(box.width * dpr);
  cv.height = Math.ceil(box.height * dpr);
  const c2 = cv.getContext("2d");
  c2.scale(dpr, dpr);
  c2.fillStyle = getComputedStyle(cv).color;
  return { c2, w: box.width, h: box.height };
}

function paintWave(c2, w, a, b, x0, x1, h, max) {
  if (!w?.peaks?.length) { c2.fillRect(x0, h / 2, Math.max(0, x1 - x0 - 1), 1); return; }
  for (let x = Math.ceil(x0 / 3) * 3; x < x1 - 1; x += 3) {
    const j0 = Math.floor((a + ((x - x0) / (x1 - x0)) * (b - a)) * w.rate);
    const j1 = Math.max(j0 + 1, Math.ceil((a + ((x + 3 - x0) / (x1 - x0)) * (b - a)) * w.rate));
    let v = 0;
    for (let j = j0; j < j1; j++) v = Math.max(v, w.peaks[j] || 0);
    const bar = Math.max(1, Math.sqrt(v / max) * (h - 4));
    c2.fillRect(x, (h - bar) / 2, 1.5, bar);
  }
}

// What we hear under a shot: its own sound, or the voice it carries.
const heard = scene => scene.voice ? { id: scene.voice.shot, a: scene.voice.in, b: scene.voice.out } : { id: scene.shot, a: scene.in, b: scene.out };

function createRoom(c, frame) {
  const seq = sequence(c), total = seq.reduce((t, x) => t + x.len, 0);
  const vids = [...frame.querySelectorAll("video.deck")];
  const music = bedPlayer(c.lib, c.doc, total);
  const status = $("#cut-status"), playButton = $('[data-cut="play"]');
  let live = 0, cur = 0, pos = 0, playing = false, frameId = 0, generation = 0, standby = null, standbyReady = null, gone = false;
  for (const v of vids) Object.assign(v, { voice: Object.assign(new Audio(), { preload: "auto" }), hasVoice: false, ticket: 0 });

  const at = k => seq[clamp(k, 0, seq.length - 1)];
  const indexOf = i => seq.findIndex(x => x.i === i);
  function locate(t) {
    const k = Math.max(0, seq.findLastIndex(x => x.start <= t + 1e-6));
    return { k, into: clamp(t - seq[k].start, 0, seq[k].len) };
  }
  function syncVoice(v, x, force) {
    if (!v.hasVoice) return;
    const target = clamp(x.scene.voice.in + v.currentTime - x.scene.in, x.scene.voice.in, x.scene.voice.out);
    if (force || Math.abs(v.voice.currentTime - target) > .08) v.voice.currentTime = target;
    if (playing && !v.paused && v.voice.paused) v.voice.play().catch(() => {});
  }
  async function park(v, x, time) {
    const ticket = ++v.ticket;
    delete v.dataset.i;
    const shot = resolve(c.lib, x.scene);
    const src = await media(shot, false);
    const voice = x.scene.voice && !x.scene.mute ? resolve(c.lib, x.scene.voice) : null;
    const sound = voice ? await media(voice, false) : null;
    if (gone || v.ticket !== ticket) return false;
    if (!src || (voice && !sound)) throw new Error(`Shot ${x.i + 1} needs a protected preview. Prepare it from the shot panel.`);
    v.style.cssText = framing(x.scene);
    v.hasVoice = !!sound;
    v.voice.pause();
    if (sound && (v.voice.error || !v.voice.src.endsWith(sound))) v.voice.src = sound;
    v.muted = !!c.cutMuted || !!x.scene.mute || v.hasVoice;
    v.voice.muted = !!c.cutMuted;
    if (v.error || !v.src.endsWith(src)) {
      v.src = src;
      await new Promise((ok, fail) => {
        // A deck is reused throughout the film. Retire both listeners together.
        const loaded = () => { v.removeEventListener("error", offline); ok(); };
        const offline = () => {
          v.removeEventListener("loadedmetadata", loaded);
          if (gone || v.ticket !== ticket) return ok();
          fail(new Error(`Shot ${x.i + 1} is offline. Reconnect its drive.`));
        };
        v.addEventListener("loadedmetadata", loaded, { once: true });
        v.addEventListener("error", offline, { once: true });
      });
      if (gone || v.ticket !== ticket) return false;
    }
    v.currentTime = time;
    v.dataset.i = x.i;
    syncVoice(v, x, true);
    return true;
  }
  function overlay(x, into) {
    frame.querySelector('[data-overlay="title"]').textContent = x.scene.title || "";
    frame.querySelector('[data-overlay="caption"]').textContent = captions(x.scene).find(([a, b]) => into >= a && into < b)?.[2] || "";
  }
  function setPos(t) {
    pos = clamp(t, 0, total);
    c.cutAt = { id: c.doc.id, pos };
    $("#cut-clock").textContent = clock(pos);
    const head = $("#tl-head");
    if (head) head.style.left = (pos / (total || 1) * 100).toFixed(3) + "%";
    const scroll = $("#tl-scroll");
    if (scroll && scroll.scrollWidth > scroll.clientWidth) {
      const x = head.parentElement.clientWidth * pos / (total || 1);
      if (x < scroll.scrollLeft || x > scroll.scrollLeft + scroll.clientWidth - 40) scroll.scrollLeft = Math.max(0, x - scroll.clientWidth * .2);
    }
    const x = at(cur);
    if (x) {
      overlay(x, pos - x.start);
      stripHead(x.i === Number($("#strip")?.dataset.index) ? x.scene.in + pos - x.start : null);
    }
  }
  function prepare() {
    const next = seq[cur + 1];
    standby = null;
    if (!next) return;
    standby = next.i + "@" + next.scene.in;
    standbyReady = park(vids[1 - live], next, next.scene.in).catch(() => false);
  }
  // Put shot k on screen, `into` seconds past its start.
  function show(k, into = 0, swap = false) {
    status.replaceChildren();
    cur = clamp(k, 0, seq.length - 1);
    const x = seq[cur];
    into = clamp(into, 0, x.len);
    let ready;
    if (swap && into === 0 && standby === x.i + "@" + x.scene.in) {
      const old = vids[live];
      old.pause();
      old.voice.pause();
      old.removeAttribute("id");
      old.classList.remove("live");
      live = 1 - live;
      vids[live].id = "player";
      vids[live].classList.add("live");
      ready = standbyReady;
    } else ready = park(vids[live], x, x.scene.in + into);
    if (c.index !== x.i) { c.index = x.i; follow(); }
    setPos(x.start + into);
    prepare();
    return ready;
  }
  function icons() {
    playButton.innerHTML = icon(playing ? "pause" : "play");
    playButton.setAttribute("aria-label", playing ? "Pause" : "Play");
  }
  function pause() {
    playing = false;
    generation++;
    for (const v of vids) { v.pause(); v.voice.pause(); }
    music?.(pos, false);
    icons();
    if (behind) follow();
  }
  function start(v) {
    syncVoice(v, seq[cur], true);
    if (v.hasVoice && !seq[cur].scene.mute) v.voice.play().catch(() => {});
    return v.play();
  }
  function reportError(error) {
    if (gone) return;
    status.innerHTML = `${esc(error.message)} ${act("Retry preview", "reloadPreview", "", "sm")}`;
  }
  function fail(error) {
    pause();
    reportError(error);
  }
  async function play() {
    if (!seq.length) return;
    status.textContent = "";
    if (pos >= total - .05) setPos(0);
    const { k, into } = locate(pos);
    playing = true;
    icons();
    const ticket = generation;
    const v = vids[live], x = seq[k];
    const parked = k === cur && Number(v.dataset.i) === x.i && Math.abs(v.currentTime - (x.scene.in + into)) < .1;
    try {
      if (!parked && await show(k, into) === false) return;
      if (ticket !== generation) return;
      await start(vids[live]);
    } catch (e) { if (ticket === generation) fail(e); return; }
    if (!frameId) frameId = requestAnimationFrame(tick);
  }
  function advance() {
    const v = vids[live];
    v.pause();
    v.voice.pause();
    if (cur + 1 >= seq.length) { pause(); setPos(total); return; }
    const ticket = generation;
    show(cur + 1, 0, true).then(ok => {
      if (ticket !== generation) return;
      if (ok === false) return fail(new Error(`Shot ${seq[cur].i + 1} did not load.`));
      return start(vids[live]);
    }).catch(e => { if (ticket === generation) fail(e); });
  }
  function tick() {
    frameId = 0;
    if (!playing || gone) return;
    const v = vids[live], x = seq[cur];
    if (v.error || (v.hasVoice && v.voice.error)) {
      fail(new Error(`Shot ${x.i + 1} lost its ${v.error ? "picture" : "narration"}. Reconnect the source.`));
      return;
    }
    if (Number(v.dataset.i) === x.i && !v.seeking && v.readyState >= 2) {
      if (v.currentTime >= x.scene.out - .012 || v.ended) advance();
      else { setPos(x.start + Math.max(0, v.currentTime - x.scene.in)); syncVoice(v, x); }
    }
    music?.(pos, playing && !v.paused);
    frameId = requestAnimationFrame(tick);
  }
  function goTo(t) {
    pause();
    if (!seq.length) return;
    const { k, into } = locate(clamp(t, 0, total));
    show(k, into).catch(reportError);
  }
  // While playing, only the timeline follows; the shot panel catches up on pause
  // so its strip never asks the studio for frames in the middle of a cut.
  let behind = false;
  function follow() {
    document.querySelectorAll(".tl-clip").forEach(b => {
      const active = Number(b.dataset.clip) === c.index;
      b.classList.toggle("on", active);
      b.setAttribute("aria-pressed", String(active));
    });
    if (playing) {
      behind = true;
      $("#trim").inert = true;
      $("#pause-edit").hidden = false;
      $("#pause-edit").textContent = "Pause to edit shot " + (c.index + 1);
      return;
    }
    $("#trim").inert = false;
    $("#pause-edit").hidden = true;
    behind = false;
    $("#trim").innerHTML = trim(c);
    mountStrip(c);
  }
  function paint() {
    const max = loudest(), cv = $("#tl-wave");
    if (cv) {
      const { c2, w, h } = canvas2d(cv);
      for (const x of seq) {
        const sound = heard(x.scene);
        c2.globalAlpha = x.scene.mute ? .28 : 1;
        paintWave(c2, wave(sound.id), sound.a, sound.b, x.start / (total || 1) * w, (x.start + x.len) / (total || 1) * w, h, max);
      }
    }
    const strip = $("#strip"), sc = $("#strip-wave"), scene = c.doc.scenes[c.index];
    if (strip && sc && scene) {
      const { c2, w, h } = canvas2d(sc);
      c2.globalAlpha = scene.mute ? .28 : 1;
      paintWave(c2, wave(scene.shot), Number(strip.dataset.from), Number(strip.dataset.to), 0, w, h, max);
    }
  }
  function peek(time) {
    pause();
    const v = vids[live], k = indexOf(c.index);
    if (k < 0) return;
    if (Number(v.dataset.i) === c.index) v.currentTime = time;
    else { cur = k; park(v, seq[k], time).catch(() => {}); }
    stripHead(time);
  }

  // Controls.
  frame.addEventListener("click", () => playing ? pause() : play());
  $("#pause-edit").onclick = pause;
  document.querySelector(".transport").addEventListener("click", e => {
    const cut = e.target.closest("[data-cut]")?.dataset.cut;
    if (cut) self.command(cut);
  });
  document.querySelector(".tl-clips")?.addEventListener("click", e => {
    const b = e.target.closest(".tl-clip");
    if (!b) return;
    pause();
    const k = indexOf(Number(b.dataset.clip));
    if (k >= 0) show(k, 0).catch(reportError);
  });
  document.querySelectorAll(".tl-scrub").forEach(el => el.addEventListener("pointerdown", e => {
    if (e.button !== 0) return;
    const box = $("#tl").getBoundingClientRect(), timeAt = x => clamp((x - box.left) / box.width, 0, 1) * total;
    el.setPointerCapture(e.pointerId);
    goTo(timeAt(e.clientX));
    el.onpointermove = ev => goTo(timeAt(ev.clientX));
    el.onpointerup = el.onpointercancel = () => { el.onpointermove = el.onpointerup = el.onpointercancel = null; };
  }));
  $("#tl-zoom")?.addEventListener("change", e => {
    c.zoom = Number(e.target.value) || 1;
    $("#tl").style.width = c.zoom * 100 + "%";
    paint();
  });
  const resize = () => paint();
  window.addEventListener("resize", resize);

  const self = {
    play, pause, goTo, paint, peek,
    get playing() { return playing; },
    startOf: i => seq[indexOf(i)]?.start ?? 0,
    toggle: () => playing ? pause() : play(),
    step: d => goTo(pos + d),
    clip(d) {
      if (!seq.length) return;
      const into = pos - at(cur).start;
      const k = d < 0 && into > .3 ? cur : cur + d;
      if (k < 0 || k >= seq.length) return;
      pause();
      show(k, 0).catch(reportError);
    },
    mute() {
      c.cutMuted = !c.cutMuted;
      for (const v of vids) {
        const x = seq.find(s => s.i === Number(v.dataset.i));
        v.voice.muted = !!c.cutMuted;
        v.muted = !!c.cutMuted || v.hasVoice || !!x?.scene.mute;
      }
      $('[data-cut="mute"]').innerHTML = icon(c.cutMuted ? "volume-x" : "volume");
    },
    command(cut) {
      if (cut === "play") return self.toggle();
      if (cut === "prev" || cut === "next") return self.clip(cut === "prev" ? -1 : 1);
      if (cut === "back" || cut === "fwd") return self.step(cut === "back" ? -FRAME : FRAME);
      if (cut === "mute") return self.mute();
    },
    dispose() {
      gone = true;
      pause();
      cancelAnimationFrame(frameId);
      for (const v of vids) { v.voice.removeAttribute("src"); v.voice.load(); }
      window.removeEventListener("resize", resize);
    },
  };

  // Start where the editor left off in this film, or at the selected shot.
  if (seq.length) {
    const k = Math.max(0, indexOf(c.index));
    const saved = c.cutAt?.id === c.doc.id ? c.cutAt.pos : null;
    const inside = saved != null && saved >= seq[k].start && saved <= seq[k].start + seq[k].len;
    const first = show(k, inside ? saved - seq[k].start : 0).catch(reportError);
    if (quiet) Promise.race([Promise.all([first, standbyReady]), new Promise(ok => setTimeout(ok, 4000))])
      .then(() => { if (gone) return; quiet = false; reveal(); paint(); });
  } else status.textContent = "Add footage to a line to play the cut.";
  if (!quiet) { reveal(); requestAnimationFrame(paint); }
  return self;
}

export function disposeCut() {
  room?.dispose();
  room = null;
}

// Called after every redraw. Returns false when the Cut tab is not showing.
export function mountCut(c) {
  disposeCut();
  const frame = document.querySelector(".cut-frame");
  if (!frame || !editing(c)) return false;
  room = createRoom(c, frame);
  mountStrip(c);
  return true;
}

function stripHead(time) {
  const strip = $("#strip"), mark = $("#strip-head");
  if (!strip || !mark) return;
  const from = Number(strip.dataset.from), to = Number(strip.dataset.to);
  mark.hidden = time == null || time < from || time > to;
  if (!mark.hidden) mark.style.left = (((time - from) / (to - from || 1)) * 100).toFixed(3) + "%";
}

function commit(c, next, edge) {
  remember(c);
  c.doc.scenes[c.index] = next;
  const start = room?.startOf(c.index) ?? 0;
  c.cutAt = { id: c.doc.id, pos: start + (edge === "out" ? Math.max(0, duration(next) - FRAME) : 0) };
  c.store.edit(c.doc);
  c.draw();
}

// Drag either edge to trim, or the middle to slide the kept range. A shot
// carrying someone's voice keeps its length: any drag slides the picture.
function mountStrip(c) {
  const strip = $("#strip"), keep = $("#keep");
  const scene = c.doc?.scenes[c.index];
  if (!strip || !keep || !scene) return;
  if (c.focusEdge) { keep.querySelector(`[data-edge="${c.focusEdge}"]`)?.focus(); c.focusEdge = null; }
  const from = Number(strip.dataset.from), to = Number(strip.dataset.to), span = to - from || 1;
  const pct = v => (((v - from) / span) * 100).toFixed(3) + "%";
  const t = { in: scene.in, out: scene.out };
  const place = () => {
    keep.style.left = pct(t.in);
    keep.style.width = (((t.out - t.in) / span) * 100).toFixed(3) + "%";
    strip.querySelector('[data-shade="in"]').style.width = pct(t.in);
    strip.querySelector('[data-shade="out"]').style.left = pct(t.out);
    for (const edge of ["in", "out"]) keep.querySelector(`[data-edge="${edge}"]`).setAttribute("aria-valuenow", t[edge].toFixed(2));
    $("#strip-stats").textContent = stripStats({ ...scene, ...t });
    for (const key of ["in", "out"]) $("#trim-" + key).value = round(t[key]);
  };
  const shift = (edge, d, a0, b0) => {
    if (edge === "in" && !scene.voice) t.in = clamp(a0 + d, from, t.out - SHORTEST);
    else if (edge === "out" && !scene.voice) t.out = clamp(b0 + d, t.in + SHORTEST, to);
    else {
      t.in = clamp(a0 + d, from, to - (b0 - a0));
      t.out = t.in + (b0 - a0);
    }
    place();
    return edge === "out" && !scene.voice ? t.out - FRAME : t.in;
  };
  const result = () => scene.voice ? changeEdge(scene, "in", round(t.in)) : { ...scene, in: round(t.in), out: round(t.out) };
  keep.onpointerdown = e => {
    if (e.button !== 0) return;
    e.preventDefault();
    const edge = e.target.dataset.edge || "both", x0 = e.clientX, width = strip.getBoundingClientRect().width;
    const a0 = t.in, b0 = t.out;
    keep.setPointerCapture(e.pointerId);
    keep.classList.add("dragging");
    keep.onpointermove = ev => room?.peek(shift(edge, ((ev.clientX - x0) / width) * span, a0, b0));
    keep.onpointerup = keep.onpointercancel = () => {
      keep.onpointermove = keep.onpointerup = keep.onpointercancel = null;
      keep.classList.remove("dragging");
      if (round(t.in) !== scene.in || round(t.out) !== scene.out) commit(c, result(), edge);
    };
  };
  keep.onkeydown = e => {
    const edge = e.target.dataset.edge;
    const step = (e.shiftKey ? 1 : FRAME) * (e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0);
    if (!edge || !step) return;
    e.preventDefault();
    e.stopPropagation();
    room?.pause();
    shift(edge, step, t.in, t.out);
    c.focusEdge = edge;
    commit(c, result(), edge);
  };
  if (!quiet) reveal();
  room?.paint();
}

// The Cut tab's keyboard, as in a timeline editor. Keys are ignored while
// typing, inside a dialog and away from the Cut tab.
export function cutKeys(c, e, run) {
  if (!room || !editing(c) || $("#sheet")?.open || typing(e.target) || e.defaultPrevented ||
    e.target.closest(".film-actions, [role=tablist]")) return;
  const key = e.key.toLowerCase();
  if ((e.metaKey || e.ctrlKey) && key === "z") {
    if (c.undo?.id !== c.doc.id) return;
    e.preventDefault();
    room.pause();
    return run("undo");
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const list = c.doc.scenes;
  // Space activates focused controls. Leave their native click intact.
  if (e.code === "Space" && e.target.closest("button, a")) return;
  if (e.code === "Space" || key === "k") {
    e.preventDefault();
    if (!e.repeat) room.toggle();
  } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
    if (e.target.dataset?.edge) return;
    e.preventDefault();
    room.step((e.key === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 1 : FRAME));
  } else if (key === "j" || key === "l") room.step(key === "l" ? 1 : -1);
  else if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); room.clip(e.key === "ArrowDown" ? 1 : -1); }
  else if (e.repeat) return;
  else if (key === "m") room.mute();
  else if (key === "i" || key === "o") { room.pause(); run("setEdge", key === "i" ? "in" : "out"); }
  else if (key === "[" && c.index > 0) { room.pause(); run("earlier"); }
  else if (key === "]" && c.index < list.length - 1) { room.pause(); run("later"); }
  else if (key === "s") { room.pause(); run("split"); }
  else if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); room.pause(); run("remove"); }
}

export const pauseCut = () => room?.pause();
