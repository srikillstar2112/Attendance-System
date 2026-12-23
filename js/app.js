/* Facial Attendance System — fully on-device.
   Uses @vladmandic/face-api (TensorFlow.js) for face detection + 128-d descriptors.
   Enrolled members and the attendance log live in localStorage; nothing is uploaded. */
(() => {
  "use strict";

  const MODEL_URL = "https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/model";
  const MATCH_THRESHOLD = 0.5;      // lower = stricter (euclidean distance)
  const STORE_MEMBERS = "fas_members";
  const STORE_LOG = "fas_log";

  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];

  let modelsReady = false;
  let faceapi = null;
  const cams = { attend: null, enroll: null };   // MediaStream per panel
  let attendLoop = null;
  let enrollLoop = null;
  let pendingSamples = [];                        // descriptors captured during enrol
  let matcher = null;

  // ---------- storage ----------
  const loadMembers = () => JSON.parse(localStorage.getItem(STORE_MEMBERS) || "[]");
  const saveMembers = (m) => localStorage.setItem(STORE_MEMBERS, JSON.stringify(m));
  const loadLog = () => JSON.parse(localStorage.getItem(STORE_LOG) || "[]");
  const saveLog = (l) => localStorage.setItem(STORE_LOG, JSON.stringify(l));

  // ---------- model load ----------
  async function loadModels() {
    const banner = $("#modelBanner");
    if (typeof window.faceapi === "undefined") {
      banner.textContent = "Could not load the face-recognition library (check your connection).";
      banner.classList.add("err");
      return false;
    }
    faceapi = window.faceapi;
    try {
      await faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL);
      await faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL);
      await faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL);
      modelsReady = true;
      banner.textContent = "Recognition models ready.";
      banner.classList.add("ok");
      setTimeout(() => banner.classList.add("hidden"), 1800);
      rebuildMatcher();
      return true;
    } catch (err) {
      console.error(err);
      banner.textContent = "Failed to load recognition models. Reload to retry.";
      banner.classList.add("err");
      return false;
    }
  }

  function rebuildMatcher() {
    const members = loadMembers();
    if (!faceapi || !members.length) { matcher = null; return; }
    const labeled = members.map((m) =>
      new faceapi.LabeledFaceDescriptors(
        m.id ? `${m.name} (${m.id})` : m.name,
        m.descriptors.map((d) => new Float32Array(d))
      )
    );
    matcher = new faceapi.FaceMatcher(labeled, MATCH_THRESHOLD);
  }

  // ---------- camera helpers ----------
  async function startCam(which) {
    const video = $(`#${which}Video`);
    const off = $(`#${which}Off`);
    if (!navigator.mediaDevices?.getUserMedia) {
      toast("Camera needs HTTPS or localhost.", "red");
      return false;
    }
    if (!modelsReady) { toast("Models still loading…", "gold"); return false; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
      cams[which] = stream;
      video.srcObject = stream;
      await video.play().catch(() => {});
      off.classList.add("hidden");
      return true;
    } catch (err) {
      const map = {
        NotAllowedError: "Camera permission denied.",
        NotFoundError: "No camera found.",
        NotReadableError: "Camera is used by another app.",
      };
      toast(map[err.name] || `Camera error: ${err.message}`, "red");
      return false;
    }
  }

  function stopCam(which) {
    (cams[which]?.getTracks?.() || []).forEach((t) => t.stop());
    cams[which] = null;
    const v = $(`#${which}Video`);
    if (v) v.srcObject = null;
  }

  function sizeOverlay(which) {
    const v = $(`#${which}Video`), c = $(`#${which}Overlay`);
    c.width = v.videoWidth || 640;
    c.height = v.videoHeight || 480;
    return faceapi.matchDimensions(c, { width: c.width, height: c.height }), c;
  }

  // ---------- ATTEND ----------
  async function attendTick() {
    if (!cams.attend) return;
    const v = $("#attendVideo");
    if (v.readyState < 2) { attendLoop = requestAnimationFrame(attendTick); return; }
    const c = sizeOverlay("attend");
    const ctx = c.getContext("2d");

    const det = await faceapi
      .detectSingleFace(v, new faceapi.TinyFaceDetectorOptions())
      .withFaceLandmarks()
      .withFaceDescriptor();

    ctx.clearRect(0, 0, c.width, c.height);
    if (det) {
      const resized = faceapi.resizeResults(det, { width: c.width, height: c.height });
      drawBox(ctx, resized.detection.box);
      handleRecognition(det.descriptor);
    } else {
      setRecog("idle");
    }
    if (cams.attend) attendLoop = setTimeout(() => requestAnimationFrame(attendTick), 350);
  }

  let lastMarkMsgAt = 0;
  function handleRecognition(descriptor) {
    if (!matcher) { setRecog("nomembers"); return; }
    const best = matcher.findBestMatch(descriptor);
    if (best.label === "unknown") { setRecog("unknown"); return; }

    const todayStr = new Date().toISOString().slice(0, 10);
    const label = best.label;
    const log = loadLog();
    const already = log.some((r) => r.label === label && r.date === todayStr);

    if (already) {
      setRecog("dupe", label);
    } else {
      const now = new Date();
      const member = resolveMember(label);
      log.push({
        label,
        name: member?.name || label,
        id: member?.id || "",
        date: todayStr,
        time: now.toTimeString().slice(0, 8),
        ts: now.getTime(),
      });
      saveLog(log);
      setRecog("present", label);
      if (Date.now() - lastMarkMsgAt > 1500) {
        toast(`Marked present: ${label}`, "green");
        lastMarkMsgAt = Date.now();
      }
      refreshStats();
      renderLog();
    }
  }

  function resolveMember(label) {
    const members = loadMembers();
    return members.find((m) => (m.id ? `${m.name} (${m.id})` : m.name) === label);
  }

  function setRecog(state, label = "") {
    const box = $("#recogBox");
    box.className = "recog";
    const map = {
      idle: ['<span class="recog__idle">Looking for a face…</span>', ""],
      nomembers: ['<span class="recog__idle">No members enrolled yet.</span>', ""],
      unknown: ['<div class="recog__name">Unknown</div><div class="recog__state">Not enrolled</div>', "unknown"],
      present: [`<div class="recog__name">${esc(label)}</div><div class="recog__state">✓ Present</div>`, "present"],
      dupe: [`<div class="recog__name">${esc(label)}</div><div class="recog__state">Already marked today</div>`, "dupe"],
    };
    const [html, cls] = map[state] || map.idle;
    box.innerHTML = html;
    if (cls) box.classList.add(cls);
  }

  // ---------- ENROLL ----------
  async function enrollTick() {
    if (!cams.enroll) return;
    const v = $("#enrollVideo");
    if (v.readyState < 2) { enrollLoop = requestAnimationFrame(enrollTick); return; }
    const c = sizeOverlay("enroll");
    const ctx = c.getContext("2d");
    const det = await faceapi.detectSingleFace(v, new faceapi.TinyFaceDetectorOptions()).withFaceLandmarks();
    ctx.clearRect(0, 0, c.width, c.height);
    $("#captureBtn").disabled = !det;
    if (det) {
      const resized = faceapi.resizeResults(det, { width: c.width, height: c.height });
      drawBox(ctx, resized.detection.box, "#2f7a52");
    }
    if (cams.enroll) enrollLoop = setTimeout(() => requestAnimationFrame(enrollTick), 200);
  }

  async function captureSample() {
    const v = $("#enrollVideo");
    const det = await faceapi
      .detectSingleFace(v, new faceapi.TinyFaceDetectorOptions())
      .withFaceLandmarks()
      .withFaceDescriptor();
    if (!det) { enrollMsg("No face detected — try again.", "err"); return; }
    pendingSamples.push([...det.descriptor]);
    $("#sampleCount").textContent = `${pendingSamples.length} sample${pendingSamples.length > 1 ? "s" : ""}`;
    $("#saveMemberBtn").disabled = pendingSamples.length < 3 || !$("#enrollName").value.trim();
    enrollMsg(`Captured sample ${pendingSamples.length}.`, "ok");
  }

  function saveMember() {
    const name = $("#enrollName").value.trim();
    if (!name) { enrollMsg("Enter a name.", "err"); return; }
    if (pendingSamples.length < 3) { enrollMsg("Capture at least 3 samples.", "err"); return; }
    const members = loadMembers();
    const id = $("#enrollId").value.trim();
    if (members.some((m) => m.name === name && m.id === id)) {
      enrollMsg("A member with this name and ID already exists.", "err");
      return;
    }
    members.push({ name, id, descriptors: pendingSamples, enrolled: Date.now() });
    saveMembers(members);
    rebuildMatcher();
    pendingSamples = [];
    $("#enrollName").value = "";
    $("#enrollId").value = "";
    $("#sampleCount").textContent = "0 samples";
    $("#saveMemberBtn").disabled = true;
    enrollMsg(`Saved ${name}.`, "ok");
    toast(`Enrolled ${name}`, "green");
    refreshStats();
    renderMembers();
  }

  function enrollMsg(t, kind) {
    const el = $("#enrollMsg");
    el.textContent = t;
    el.className = `msg ${kind || ""}`;
  }

  // ---------- LOG / members ----------
  function renderLog() {
    const body = $("#logBody");
    const dateFilter = $("#logDate").value;
    const q = $("#logSearch").value.trim().toLowerCase();
    let rows = loadLog().sort((a, b) => b.ts - a.ts);
    if (dateFilter) rows = rows.filter((r) => r.date === dateFilter);
    if (q) rows = rows.filter((r) => (r.name + " " + r.id).toLowerCase().includes(q));

    body.innerHTML = "";
    $("#logEmpty").style.display = rows.length ? "none" : "block";
    for (const r of rows) {
      const tr = document.createElement("tr");
      tr.innerHTML = `<td>${esc(r.name)}</td><td>${esc(r.id || "—")}</td><td>${r.date}</td><td>${r.time}</td>`;
      body.appendChild(tr);
    }
  }

  function renderMembers() {
    const ul = $("#memberList");
    const members = loadMembers();
    ul.innerHTML = "";
    if (!members.length) {
      ul.innerHTML = '<li style="border:none;background:none;color:var(--ink-soft)">No members enrolled.</li>';
      return;
    }
    members.forEach((m, i) => {
      const li = document.createElement("li");
      li.innerHTML = `<span>${esc(m.name)}${m.id ? " · " + esc(m.id) : ""}</span>`;
      const del = document.createElement("button");
      del.textContent = "✕";
      del.title = "Remove member";
      del.addEventListener("click", () => {
        if (!confirm(`Remove ${m.name}? Their past attendance stays in the log.`)) return;
        const arr = loadMembers();
        arr.splice(i, 1);
        saveMembers(arr);
        rebuildMatcher();
        renderMembers();
        refreshStats();
      });
      li.appendChild(del);
      ul.appendChild(li);
    });
  }

  function refreshStats() {
    const today = new Date().toISOString().slice(0, 10);
    $("#statEnrolled").textContent = loadMembers().length;
    $("#statToday").textContent = new Set(loadLog().filter((r) => r.date === today).map((r) => r.label)).size;
    $("#attendHint").textContent = loadMembers().length
      ? "Point the camera at an enrolled member to mark them present."
      : "Enrol at least one member first, then start the camera.";
  }

  function exportCsv() {
    const rows = loadLog().sort((a, b) => a.ts - b.ts);
    if (!rows.length) { toast("Nothing to export.", "gold"); return; }
    const out = [["Name", "ID", "Date", "Time"]];
    rows.forEach((r) => out.push([r.name, r.id, r.date, r.time]));
    const csv = out.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `attendance-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  // ---------- drawing / utils ----------
  function drawBox(ctx, box, color = "#1f3a5f") {
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.strokeRect(box.x, box.y, box.width, box.height);
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  let toastTimer = null;
  function toast(msg, cls = "") {
    const t = $("#toast");
    t.textContent = msg;
    t.className = `toast show ${cls}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.className = "toast"), 2600);
  }

  // ---------- tabs ----------
  function switchTab(name) {
    $$(".tab").forEach((t) => t.classList.toggle("is-active", t.dataset.tab === name));
    $$(".panel").forEach((p) => p.classList.toggle("is-active", p.dataset.panel === name));
    // pause cameras on panels we left
    if (name !== "attend") { stopCam("attend"); cancelAnimationFrame(attendLoop); clearTimeout(attendLoop); $("#attendOff").classList.remove("hidden"); }
    if (name !== "enroll") { stopCam("enroll"); cancelAnimationFrame(enrollLoop); clearTimeout(enrollLoop); $("#enrollOff").classList.remove("hidden"); }
    if (name === "log") { renderLog(); renderMembers(); }
  }

  // ---------- wire up ----------
  function init() {
    $$(".tab").forEach((t) => t.addEventListener("click", () => switchTab(t.dataset.tab)));

    $("#attendStart").addEventListener("click", async () => {
      if (await startCam("attend")) attendTick();
    });
    $("#enrollStart").addEventListener("click", async () => {
      if (await startCam("enroll")) enrollTick();
    });
    $("#captureBtn").addEventListener("click", captureSample);
    $("#saveMemberBtn").addEventListener("click", saveMember);
    $("#enrollName").addEventListener("input", () => {
      $("#saveMemberBtn").disabled = pendingSamples.length < 3 || !$("#enrollName").value.trim();
    });

    $("#logDate").addEventListener("change", renderLog);
    $("#logSearch").addEventListener("input", renderLog);
    $("#exportBtn").addEventListener("click", exportCsv);
    $("#clearLogBtn").addEventListener("click", () => {
      if (confirm("Clear the entire attendance log? This cannot be undone.")) {
        saveLog([]); renderLog(); refreshStats(); toast("Log cleared.", "gold");
      }
    });

    // clock
    const tick = () => ($("#clock").textContent = new Date().toLocaleString());
    tick(); setInterval(tick, 1000);

    refreshStats();
    renderMembers();
    renderLog();
    loadModels();
    window.addEventListener("beforeunload", () => { stopCam("attend"); stopCam("enroll"); });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
