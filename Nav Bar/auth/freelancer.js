import { auth, db } from "./firebase-config.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/12.12.0/firebase-auth.js";
import {
  collection, query, where, getDocs, getDoc, onSnapshot, doc, updateDoc, arrayUnion
} from "https://www.gstatic.com/firebasejs/12.12.0/firebase-firestore.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const safeUrl = (u) => (/^https?:\/\//i.test(String(u || "").trim()) ? String(u).trim() : "");
const inr = (n) => "₹" + Number(n || 0).toLocaleString("en-IN");
const nowIso = () => new Date().toISOString();

const STATUS = {
  assigned: ["New", "new"], in_progress: ["In progress", "progress"], submitted: ["Under review", "review"],
  changes_requested: ["Changes requested", "changes"], approved: ["Approved", "done"]
};
const ACTIVE = ["assigned", "in_progress", "changes_requested"];

let jobs = [], team = [], filter = "active", openSubmit = null, unsubJobs = null, meId = null;
const STEPS = ["Assigned", "In progress", "Review", "Approved"];
const STEP = { assigned: 0, in_progress: 1, changes_requested: 1, submitted: 2, approved: 3 };

function dueText(d) {
  const days = Math.round((new Date(d + "T00:00") - new Date().setHours(0, 0, 0, 0)) / 86400000);
  if (days < 0) return `${-days} day${days === -1 ? "" : "s"} overdue`;
  return days === 0 ? "due today" : days === 1 ? "due tomorrow" : `due in ${days} days`;
}
const steps = (s) => `<ol class="fl-steps">${STEPS.map((t, i) => `<li class="${i <= STEP[s] ? "on" : ""}">${t}</li>`).join("")}</ol>`;
const showLoad = (w) => document.querySelectorAll("#flLoad button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.w === w));


function setSync(text, ok) { $("flSync").textContent = text; $("flDot").classList.toggle("is-live", !!ok); }

function overlay(title, text, withLogout = true) {
  document.body.innerHTML = `<main style="min-height:100vh;display:grid;place-items:center;padding:24px;background:#000;color:#fff;font-family:-apple-system,BlinkMacSystemFont,Arial,sans-serif;">
    <div style="max-width:520px;width:100%;padding:32px;border-radius:24px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1);">
      <p style="color:#86868b;font-size:12px;letter-spacing:2px;text-transform:uppercase;margin-bottom:12px;">TUSDIO</p>
      <h1 style="font-size:28px;font-weight:600;margin-bottom:12px;">${esc(title)}</h1>
      <p style="color:#c8c8c8;line-height:1.8;margin-bottom:20px;">${esc(text)}</p>
      ${withLogout ? `<button id="ovLogout" style="padding:14px 18px;border-radius:999px;border:1px solid #fff;background:#fff;color:#000;cursor:pointer;">Logout</button>` : ""}
    </div></main>`;
  $("ovLogout")?.addEventListener("click", logout);
}

async function logout() {
  unsubJobs?.();
  await signOut(auth);
  window.location.href = "login.html";
}

onAuthStateChanged(auth, async (user) => {
  if (!user) { window.location.href = "login.html"; return; }
  const email = String(user.email || "").trim().toLowerCase();
  let me = null;
  try {
    const snap = await getDocs(query(collection(db, "freelancers"), where("email", "==", email)));
    if (!snap.empty) me = { id: snap.docs[0].id, ...snap.docs[0].data() };
  } catch (e) { console.error("[freelancer]", e); }

  if (!me) return overlay("No freelancer account", `${email || "This account"} isn't linked to a TUSDIO freelancer profile yet. Ask TUSDIO to add this email to your profile, and sign in with Google (or a verified email).`);
  if (me.access === "disabled") return overlay("Access removed", "Your freelancer access is no longer active. Contact TUSDIO if this is a mistake.");

  $("flNavName").textContent = me.name || email;
  $("flWelcome").textContent = me.name || "Freelancer";
  $("flRoleText").textContent = me.role || "—";
  $("flRateText").textContent = me.rate || "—";
  updateDoc(doc(db, "freelancers", me.id), { lastLoginAt: nowIso() }).catch(() => {});
  meId = me.id;
  showLoad(me.workload || "available");
  // Only the owner can create this record, so it decides who sees the team's jobs
  getDoc(doc(db, "coordinators", email)).then((c) => {
    if (!c.exists()) return;
    $("flTeamTab").hidden = false;
    onSnapshot(collection(db, "freelancer_jobs"), (s) => {
      team = s.docs.map((d) => ({ id: d.id, ...d.data() }));
      render();
    }, (err) => console.error("[team]", err));
  }).catch((err) => console.error("[coordinator]", err));

  setSync("Connecting…", false);
  unsubJobs = onSnapshot(query(collection(db, "freelancer_jobs"), where("freelancerEmail", "==", email)), (snap) => {
    jobs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    setSync("Live", true);
    render();
  }, (err) => {
    console.error("[freelancer]", err);
    setSync("Offline", false);
    $("flJobs").innerHTML = `<div class="fl-empty">Couldn't load your jobs. Please refresh or contact TUSDIO.</div>`;
  });
});

function render() {
  const isDone = (j) => j.status === "approved";
  const active = jobs.filter((j) => ACTIVE.includes(j.status));
  const review = jobs.filter((j) => j.status === "submitted");
  const sum = (arr) => arr.reduce((t, j) => t + (Number(j.amount) || 0), 0);
  $("stActive").textContent = active.length;
  $("stReview").textContent = review.length;
  $("stDue").textContent = inr(sum(jobs.filter((j) => isDone(j) && j.paymentStatus !== "paid")));
  $("stPaid").textContent = inr(sum(jobs.filter((j) => j.paymentStatus === "paid")));

  const next = active.filter((j) => j.deadline).sort((a, b) => a.deadline.localeCompare(b.deadline))[0];
  $("flNext").textContent = next ? `Next up: ${next.title}, ${dueText(next.deadline)}.`
    : active.length ? `You have ${active.length} active job${active.length > 1 ? "s" : ""}.` : "You're all caught up.";

  document.querySelectorAll(".fl-tab").forEach((t) => t.classList.toggle("is-active", t.dataset.f === filter));
  if (filter === "team") {
    // don't redraw over a note that is being typed
    if (document.activeElement?.name === "coordNote") return;
    const open = team.filter((j) => j.status !== "approved")
      .sort((a, b) => String(a.deadline || "9999").localeCompare(String(b.deadline || "9999")));
    $("flJobs").innerHTML = open.length ? open.map(teamCard).join("") : `<div class="fl-empty">No open team jobs.</div>`;
    return;
  }
  const rows = (filter === "active" ? active : filter === "review" ? review : jobs.filter(isDone))
    .sort((a, b) => String(a.deadline || "9999").localeCompare(String(b.deadline || "9999")));

  $("flJobs").innerHTML = rows.length
    ? rows.map(card).join("")
    : `<div class="fl-empty">${filter === "active" ? "No active jobs right now. New assignments will appear here." : "Nothing here yet."}</div>`;
}

function card(j) {
  const [label, cls] = STATUS[j.status] || [j.status, "new"];
  const paid = j.paymentStatus === "paid";
  const late = j.deadline && ACTIVE.includes(j.status) && j.deadline < new Date().toISOString().slice(0, 10);
  const subs = (j.submissions || []).map((s) =>
    `<div>${safeUrl(s.url) ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.url)}</a>` : esc(s.url)}${s.note ? ` — <small>${esc(s.note)}</small>` : ""}</div>`).join("");
  let actions = "";
  if (j.status === "assigned" || j.status === "changes_requested")
    actions = `<button class="save-btn" data-start="${j.id}" type="button">${j.status === "assigned" ? "Start job" : "Resume work"}</button>`;
  else if (j.status === "in_progress")
    actions = openSubmit === j.id ? "" : `<button class="save-btn" data-open="${j.id}" type="button">Submit work</button>`;
  const form = openSubmit === j.id && j.status === "in_progress" ? `
    <form class="fl-form" data-submit="${j.id}">
      <input type="text" name="url" placeholder="Link to your work (Drive, Figma, Dropbox…)" required />
      <textarea name="note" rows="2" placeholder="Note for TUSDIO (optional)"></textarea>
      <div class="fl-actions">
        <button type="submit" class="save-btn">Send for review</button>
        <button type="button" class="save-btn ghost-btn" data-cancel="1">Cancel</button>
      </div>
      <p class="save-message" data-msg></p>
    </form>` : "";
  return `
    <article class="fl-job">
      <div class="fl-job-head">
        <strong>${esc(j.title)}</strong>
        <span class="fl-pill ${cls}">${esc(label)}${paid ? " · Paid" : ""}</span>
      </div>
      ${steps(j.status)}
      <div class="fl-meta">
        ${j.projectName ? `<span>${esc(j.projectName)}</span>` : ""}
        ${j.deadline ? `<span class="${late ? "late" : ""}">Due ${esc(j.deadline)}${ACTIVE.includes(j.status) ? ", " + dueText(j.deadline) : ""}</span>` : ""}
        ${j.amount ? `<span>${inr(j.amount)}</span>` : ""}
      </div>
      ${j.brief ? `<div><div class="fl-label">Brief</div><div class="fl-text">${esc(j.brief)}</div></div>` : ""}
      ${j.deliverables ? `<div><div class="fl-label">Deliverables</div><div class="fl-text">${esc(j.deliverables)}</div></div>` : ""}
      ${j.status === "changes_requested" && j.feedback ? `<div class="fl-feedback"><div class="fl-label">Feedback from TUSDIO</div>${esc(j.feedback)}</div>` : ""}
      ${j.coordNote ? `<div><div class="fl-label">Note from your coordinator</div><div class="fl-text">${esc(j.coordNote)}</div></div>` : ""}
      ${subs ? `<div class="fl-subs"><div class="fl-label">Your submissions</div>${subs}</div>` : ""}
      ${actions ? `<div class="fl-actions">${actions}</div>` : ""}
      ${form}
    </article>`;
}

function teamCard(j) {
  const subs = (j.submissions || []).filter((s) => safeUrl(s.url))
    .map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.url)}</a>`).join("<br>");
  return `
    <article class="fl-job">
      <div class="fl-job-head"><strong>${esc(j.title)}</strong><span class="fl-pill">${esc(j.freelancerName)}</span></div>
      ${steps(j.status)}
      <div class="fl-meta">${j.deadline ? `<span>Due ${esc(j.deadline)}, ${dueText(j.deadline)}</span>` : ""}
        <a href="mailto:${esc(j.freelancerEmail)}?subject=${encodeURIComponent(j.title || "Job")}">Email them</a></div>
      ${subs ? `<div class="fl-subs">${subs}</div>` : ""}
      <form class="fl-form" data-team="${j.id}">
        <textarea name="coordNote" rows="2" placeholder="Note to the freelancer and owner">${esc(j.coordNote)}</textarea>
        <div class="fl-actions">
          <button type="submit" class="save-btn">Save note</button>
          ${j.status === "submitted" ? `<button type="submit" class="save-btn ghost-btn" value="changes">Request changes</button>` : ""}
        </div>
        <p class="save-message" data-msg></p>
      </form>
    </article>`;
}

$("flLoad").addEventListener("click", async (e) => {
  const w = e.target.closest("[data-w]")?.dataset.w;
  if (!w || !meId) return;
  try {
    await updateDoc(doc(db, "freelancers", meId), { workload: w, workloadAt: nowIso() });
    showLoad(w);
  } catch (err) { console.error(err); alert("Couldn't update your availability."); }
});

$("flJobs").addEventListener("submit", async (e) => {
  const form = e.target.closest("[data-team]");
  if (!form) return;
  e.preventDefault();
  const msg = form.querySelector("[data-msg]");
  const note = form.coordNote.value.trim();
  const changes = e.submitter?.value === "changes";
  if (changes && !note) { msg.textContent = "Write what should change first."; return; }
  try {
    await updateDoc(doc(db, "freelancer_jobs", form.dataset.team), {
      coordNote: note, updatedAt: nowIso(),
      ...(changes ? { status: "changes_requested", feedback: note } : {})
    });
    msg.textContent = changes ? "Changes requested." : "Note saved.";
  } catch (err) { console.error(err); msg.textContent = "Couldn't save. Ask TUSDIO to check your access."; }
});

$("flTabs").addEventListener("click", (e) => {
  const b = e.target.closest("[data-f]");
  if (b) { filter = b.dataset.f; render(); }
});

$("flJobs").addEventListener("click", async (e) => {
  const start = e.target.closest("[data-start]");
  const open = e.target.closest("[data-open]");
  if (open) { openSubmit = open.dataset.open; render(); return; }
  if (e.target.closest("[data-cancel]")) { openSubmit = null; render(); return; }
  if (start) {
    start.disabled = true;
    try { await updateDoc(doc(db, "freelancer_jobs", start.dataset.start), { status: "in_progress", updatedAt: nowIso() }); }
    catch (err) { console.error(err); start.disabled = false; }
  }
});

$("flJobs").addEventListener("submit", async (e) => {
  const form = e.target.closest("[data-submit]");
  if (!form) return;
  e.preventDefault();
  const msg = form.querySelector("[data-msg]");
  const url = form.url.value.trim();
  if (!safeUrl(url)) { msg.textContent = "Please paste a full link starting with https://"; return; }
  form.querySelector("button[type=submit]").disabled = true;
  try {
    await updateDoc(doc(db, "freelancer_jobs", form.dataset.submit), {
      status: "submitted",
      submissions: arrayUnion({ url, note: form.note.value.trim(), at: nowIso() }),
      updatedAt: nowIso()
    });
    openSubmit = null;
  } catch (err) {
    console.error(err);
    msg.textContent = "Couldn't submit — please try again.";
    form.querySelector("button[type=submit]").disabled = false;
  }
});

$("flLogoutBtn").addEventListener("click", logout);
