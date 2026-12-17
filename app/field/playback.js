// Each deck owns its media. Prime the next range while the current one plays.
// A cutaway has an independent audio source which follows picture seeks and pauses.
import { $, act, clock, esc, preview } from "./ui.js";
import { bedPlayer } from "./music.js";
import { captions } from "./timeline.js";
import { api } from "./workspace.js";
import { duration, resolve } from "./library.js";

export async function media(shot, prepare) {
  if (!shot) throw new Error("One of the sources is offline. Reconnect it or choose a different shot.");
  if (!shot.rec) return shot.video;
  const result = await (prepare ? api("preview", { id: shot.id }) : api("preview?id=" + encodeURIComponent(shot.id)));
  return result.video;
}

function bindVoice(video, audio, source, scene) {
  audio.preload = "auto";
  audio.src = source;
  video.muted = true;
  const sync = () => {
    const target = Math.min(scene.voice.out, Math.max(scene.voice.in, scene.voice.in + video.currentTime - scene.in));
    if (Math.abs(target - audio.currentTime) > .08) audio.currentTime = target;
  };
  sync();
  video.addEventListener("seeked", sync);
  video.addEventListener("ratechange", () => { audio.playbackRate = video.playbackRate; });
  video.addEventListener("playing", () => {
    sync();
    if (!scene.mute) audio.play().catch(() => { video.pause(); });
  });
  video.addEventListener("timeupdate", () => {
    if (video.currentTime >= scene.out || video.currentTime < scene.in) audio.pause();
    else if (!video.paused && !video.seeking && !scene.mute) {
      sync();
      if (audio.paused) audio.play().catch(() => video.pause());
    }
  });
  for (const event of ["waiting", "seeking", "pause", "ended"]) video.addEventListener(event, () => audio.pause());
  video.addEventListener("volumechange", () => {
    if (!video.muted) video.muted = true;
    audio.volume = video.volume;
  });
}

export async function loadPlayer(lib, scene, prepare = false, target = $("#player")) {
  const video = target;
  if (!video) return;
  const status = video.closest(".viewer").nextElementSibling;
  const shot = lib.shots.get(video.dataset.shot);
  const voice = resolve(lib, scene?.voice);
  const picture = video.closest(".picture");
  picture.classList.remove("unavailable");
  picture.setAttribute("aria-busy", "true");
  function unavailable(message) {
    picture.classList.add("unavailable");
    picture.setAttribute("aria-busy", "false");
    status.textContent = message;
    if (message && video.id === "player")
      status.insertAdjacentHTML("beforeend", " " + act("Retry preview", "reloadPreview", "", "sm"));
  }
  try {
    if (shot?.rec || voice?.rec) status.textContent = prepare ? "Preparing a protected preview…" : "Looking for a protected preview…";
    const src = await media(shot, prepare);
    const sound = scene?.voice && !scene.mute ? await media(voice, prepare) : null;
    if (!video.isConnected) return;
    if (!src || (scene?.voice && !scene.mute && !sound)) {
      video.controls = false;
      unavailable("");
      status.innerHTML = `<div class="cluster">${act("Prepare preview", "prepare", "", "sm")} <span class="meta">This recording needs a protected copy.</span></div>`;
      return false;
    }
    status.replaceChildren();
    const offline = () => unavailable("Source unavailable. Reconnect the drive or choose another shot.");
    video.onerror = offline;
    // A recording's poster can show an entirely different moment. Keep the
    // frame covered until the browser has decoded the selected in point.
    const start = Number(video.dataset.start);
    const waiting = setTimeout(() => {
      if (video.isConnected && !video.error && picture.ariaBusy === "true")
        status.textContent = "Loading preview…";
    }, 900);
    const reveal = () => {
      if (picture.classList.contains("unavailable") || video.seeking || video.readyState < 2 || video.currentTime + .05 < start) return;
      clearTimeout(waiting);
      for (const event of ["loadeddata", "seeked", "canplay", "playing"])
        video.removeEventListener(event, reveal);
      picture.setAttribute("aria-busy", "false");
      if (video.id === "player") video.controls = true;
      if (!video.error) status.replaceChildren();
    };
    for (const event of ["loadeddata", "seeked", "canplay", "playing"])
      video.addEventListener(event, reveal);
    if (scene?.cues?.length) {
      const node = video.closest(".viewer").querySelector('[data-overlay="caption"]');
      const update = () => {
        const at = video.currentTime - scene.in;
        node.textContent = captions(scene).find(([a,b]) => at >= a && at < b)?.[2] || "";
      };
      video.addEventListener("timeupdate", update);
      video.addEventListener("seeked", update);
    }
    video.muted = !!scene?.mute;
    video.src = src;
    video.currentTime = start;
    if (sound) {
      const audio = document.createElement("audio");
      video.after(audio);
      audio.onerror = offline;
      bindVoice(video, audio, sound, scene);
    }
    return true;
  } catch (e) {
    unavailable(e.message);
    return false;
  }
}

export function playRange(c) {
  const video = $("#player");
  const range = c.doc?.scenes ? c.trial || c.doc.scenes[c.index] : c.range;
  if (!video?.src || !range?.shot) throw new Error("Choose a playable shot first.");
  const end = range.out;
  video.currentTime = range.in;
  const watch = () => {
    if (!video.isConnected || video.paused) return;
    if (video.currentTime >= end) video.pause();
    else video.rangeTick = requestAnimationFrame(watch);
  };
  cancelAnimationFrame(video.rangeTick);
  return video.play().then(watch);
}

export function playCut(c, film = c.doc, start = 0) {
  const items = film.scenes.filter(t => t.shot);
  if (!items.length) throw new Error("Add a picture before playing the cut.");
  let total = 0;
  const times = items.map(t => { const start = total; total += duration(t); return start; });
  const music = bedPlayer(c.lib, film, total);
  const sheet = $("#sheet");
  $("#player")?.pause();
  sheet.classList.add("cinema");
  sheet.innerHTML = `<div class="stack">
    <div class="cluster"><h2>${esc(film.title || "Untitled film")}</h2>${act("Close", "close", "", "sm push")}</div>
    <div id="decks"></div>
    <div class="cluster"><button class="button sm" id="play-toggle">Pause</button>
    <input id="scrub" aria-label="Cut playhead" type="range" min="0" max="${total}" step="0.01" value="0">
    <span id="elapsed" class="mono"></span></div><div role="status" id="cut-status" class="meta"></div></div>`;
  const decks = $("#decks"), toggle = $("#play-toggle"), scrub = $("#scrub"), status = $("#cut-status");
  sheet.showModal();
  let active, upcoming, generation = 0, playing = true, frame;
  function dispose(deck) {
    if (!deck) return;
    deck.root.querySelectorAll("audio,video").forEach(el => el.pause());
    deck.root.remove();
  }
  function prime(index) {
    const scene = items[index], shot = resolve(c.lib, scene);
    const root = document.createElement("div");
    root.hidden = true;
    root.innerHTML = preview(shot, scene, film.ratio);
    const video = root.querySelector("video");
    if (!video) throw new Error("A shot is unavailable. Choose it again in the cut.");
    video.removeAttribute("id");
    video.controls = false;
    video.preload = "auto";
    decks.append(root);
    const ready = loadPlayer(c.lib, scene, false, video);
    return { root, video, ready, index, scene };
  }
  function pause() {
    playing = false;
    toggle.textContent = "Play";
    active?.video.pause();
    music?.(0, false);
    cancelAnimationFrame(frame);
  }
  function fail(e) {
    pause();
    status.textContent = e.message;
  }
  function tick() {
    if (!active || !sheet.open) return;
    const { video, index, scene } = active;
    const at = times[index] + Math.max(0, video.currentTime - scene.in);
    music?.(at, playing && !video.paused && video.readyState >= 2);
    scrub.value = at;
    $("#elapsed").textContent = clock(at) + " / " + clock(total);
    if (!playing) return;
    if (video.ended || video.currentTime >= scene.out - .012) {
      if (index + 1 === items.length) { pause(); toggle.textContent = "Replay"; return; }
      jump(index + 1).catch(fail);
    } else frame = requestAnimationFrame(tick);
  }
  async function jump(index, offset = 0) {
    music?.(0, false);
    const ticket = ++generation;
    cancelAnimationFrame(frame);
    dispose(active);
    if (upcoming?.index !== index) { dispose(upcoming); upcoming = null; }
    active = upcoming || prime(index);
    upcoming = null;
    active.root.hidden = false;
    status.textContent = `Shot ${index + 1} of ${items.length} · ${active.scene.line || active.scene.label || ""}`;
    const ready = await active.ready;
    if (ticket !== generation || !sheet.open) return;
    if (!ready) {
      const info = active.root.querySelector(".media-info");
      if (info.querySelector("button")) info.innerHTML = act("Prepare this shot", "prepare", index, "sm");
      throw new Error("Preview unavailable for shot " + (index + 1) + ".");
    }
    const v = active.video;
    v.addEventListener("error", () => {
      if (ticket === generation && sheet.open) fail(new Error("The source is offline. Reconnect it to continue."));
    }, { once: true });
    if (offset) v.currentTime = active.scene.in + offset;
    if (offset && !playing) v.addEventListener("seeked", tick, { once: true });
    if (index + 1 < items.length) upcoming = prime(index + 1);
    if (playing) {
      try { await v.play(); }
      catch (error) {
        if (ticket !== generation || !sheet.open || !playing) return;
        throw error;
      }
    }
    if (ticket === generation) tick();
  }
  function resume() {
    if (playing) return pause();
    playing = true;
    const replay = toggle.textContent === "Replay";
    toggle.textContent = "Pause";
    if (replay || !active?.video.src) jump(0).catch(fail);
    else if (active.video.error) jump(active.index).catch(fail);
    else active.video.play().then(tick).catch(fail);
  }
  toggle.onclick = resume;
  decks.onclick = e => { if (!e.target.closest("button")) resume(); };
  scrub.oninput = () => {
    const time = Number(scrub.value);
    const index = times.findLastIndex(start => start <= time);
    jump(index, time - times[index]).catch(fail);
  };
  sheet.onkeydown = e => {
    if (e.key === " " && e.target.tagName !== "BUTTON") { e.preventDefault(); resume(); }
  };
  sheet.addEventListener("close", () => {
    generation++;
    pause();
    dispose(active);
    dispose(upcoming);
    sheet.classList.remove("cinema");
    sheet.onkeydown = null;
  }, { once: true });
  jump(start).catch(fail);
}
