import { auth, db } from "../firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.12.0/firebase-auth.js";
import {
  collection, doc, addDoc, updateDoc, deleteDoc, onSnapshot
} from "https://www.gstatic.com/firebasejs/12.12.0/firebase-firestore.js";

/* TUSDIO — Freelancer JOBS (owner side). Injects itself into the Freelancers tab.
   Collection: `freelancer_jobs`. Freelancers see these in freelancer.html. */

const OWNER_EMAIL = "bittukhantusharkhan@gmail.com";
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const safeUrl = (u) => (/^https?:\/\//i.test(u || "") ? u : "");
const inr = (n) => "₹" + Number(n || 0).toLocaleString("en-IN");
const nowIso = () => new Date().toISOString();
const LABEL = { assigned: "Assigned", in_progress: "In progress", submitted: "Submitted — needs review", changes_requested: "Changes requested", approved: "Approved" };

let freelancers = [], jobs = [], started = false;

onAuthStateChanged(auth, (user) => {
  if (started || !user || String(user.email || "").toLowerCase() !== OWNER_EMAIL) return;
  started = true;
  mount();
  onSnapshot(collection(db, "freelancers"), (s) => { freelancers = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => String(a.name).localeCompare(String(b.name))); fillSelect(); });
  onSnapshot(collection(db, "freelancer_jobs"), (s) => { jobs = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""))); render(); },
    (e) => { console.error("[fl-jobs]", e); $("flJobsList").innerHTML = `<div class="mini-empty">Couldn't load jobs. Check Firestore rules for "freelancer_jobs".</div>`; });
});

function mount() {
  const panel = document.querySelector('[data-tab-panel="freelancers"]');
  if (!panel) return;
  const wrap = document.createElement("div");
  wrap.innerHTML = `
    <div class="card glass" style="margin-top:24px;">
      <div class="card-head"><h3>Assign a Job</h3></div>
      <form id="flJobForm" class="owner-form">
        <div class="form-grid">
          <div class="field"><label>Freelancer</label><select id="fjFreelancer" required></select></div>
          <div class="field"><label>Job title</label><input type="text" id="fjTitle" required /></div>
          <div class="field"><label>Project / client (what they may see)</label><input type="text" id="fjProject" /></div>
          <div class="field"><label>Pay (₹)</label><input type="number" id="fjAmount" min="0" /></div>
          <div class="field"><label>Deadline</label><input type="date" id="fjDeadline" /></div>
        </div>
        <div class="field"><label>Brief</label><textarea id="fjBrief" rows="3"></textarea></div>
        <div class="field"><label>Deliverables</label><textarea id="fjDeliver" rows="2" placeholder="e.g. 3 reels, 1080x1920, MP4"></textarea></div>
        <div class="owner-actions"><button type="submit" class="save-btn" id="fjSave">Assign Job</button></div>
        <p id="fjMsg" class="save-message"></p>
      </form>
    </div>
    <div class="panel-title-row" style="margin-top:28px;"><div><p class="eyebrow">Freelancers</p><h2>Jobs</h2></div></div>
    <div id="flJobsList" class="clients-grid"></div>`;
  panel.appendChild(wrap);

  $("flJobForm").addEventListener("submit", save);
  $("flJobsList").addEventListener("click", act);
}

function fillSelect() {
  const sel = $("fjFreelancer");
  if (!sel) return;
  const keep = sel.value;
  sel.innerHTML = `<option value="">Select…</option>` + freelancers.map((f) => `<option value="${f.id}">${esc(f.name)}${f.email ? "" : " (no email)"}</option>`).join("");
  sel.value = keep;
}

async function save(e) {
  e.preventDefault();
  const f = freelancers.find((x) => x.id === $("fjFreelancer").value);
  const msg = $("fjMsg");
  if (!f) { msg.textContent = "Pick a freelancer."; return; }
  if (!f.email) { msg.textContent = "Add this freelancer's email first — they sign in with it."; return; }
  const v = (id) => $(id).value.trim();
  $("fjSave").disabled = true;
  try {
    await addDoc(collection(db, "freelancer_jobs"), {
      freelancerId: f.id, freelancerEmail: String(f.email).trim().toLowerCase(), freelancerName: f.name || "",
      title: v("fjTitle"), projectName: v("fjProject"), brief: v("fjBrief"), deliverables: v("fjDeliver"),
      amount: Number(v("fjAmount")) || 0, deadline: v("fjDeadline"),
      status: "assigned", paymentStatus: "unpaid", feedback: "", submissions: [],
      createdAt: nowIso(), updatedAt: nowIso()
    });
    $("flJobForm").reset();
    msg.textContent = "Job assigned.";
  } catch (err) { console.error(err); msg.textContent = "Couldn't save — check Firestore rules."; }
  $("fjSave").disabled = false;
}

async function act(e) {
  const b = e.target.closest("[data-j]");
  if (!b) return;
  const ref = doc(db, "freelancer_jobs", b.dataset.id);
  try {
    if (b.dataset.j === "approve") await updateDoc(ref, { status: "approved", feedback: "", updatedAt: nowIso() });
    if (b.dataset.j === "changes") {
      const fb = prompt("What should they change?");
      if (!fb) return;
      await updateDoc(ref, { status: "changes_requested", feedback: fb, updatedAt: nowIso() });
    }
    if (b.dataset.j === "paid") await updateDoc(ref, { paymentStatus: "paid", paidAt: nowIso(), updatedAt: nowIso() });
    if (b.dataset.j === "del" && confirm("Delete this job?")) await deleteDoc(ref);
  } catch (err) { console.error(err); alert("Couldn't update — check Firestore rules."); }
}

function render() {
  const list = $("flJobsList");
  if (!list) return;
  if (!jobs.length) { list.innerHTML = `<div class="mini-empty">No jobs yet. Assign the first one above.</div>`; return; }
  list.innerHTML = jobs.map((j) => {
    const subs = (j.submissions || []).map((s) => safeUrl(s.url)
      ? `<a href="${esc(s.url)}" target="_blank" rel="noopener" style="color:#fff;word-break:break-all;">${esc(s.url)}</a>${s.note ? ` <small>— ${esc(s.note)}</small>` : ""}` : esc(s.url)).join("<br>");
    const btn = (k, t, x = "") => `<button class="request-action-btn" data-j="${k}" data-id="${j.id}" type="button" ${x}>${t}</button>`;
    return `
      <div class="client-card" style="cursor:default;">
        <div class="client-identity-text"><strong>${esc(j.title)}</strong><small>${esc(j.freelancerName)}${j.projectName ? " · " + esc(j.projectName) : ""}</small></div>
        <div class="lead-card-tags"><span class="lead-tag">${esc(LABEL[j.status] || j.status)}</span><span class="lead-tag">${j.paymentStatus === "paid" ? "Paid" : "Unpaid"}</span></div>
        <small>${[j.amount ? inr(j.amount) : "", j.deadline ? "Due " + esc(j.deadline) : ""].filter(Boolean).join(" · ")}</small>
        ${subs ? `<small>${subs}</small>` : ""}
        ${j.coordNote ? `<small>Coordinator: ${esc(j.coordNote)}</small>` : ""}
        ${j.feedback && j.status === "changes_requested" ? `<small style="color:#ff8a8a;">Feedback sent: ${esc(j.feedback)}</small>` : ""}
        <div class="request-actions-row" style="margin-top:4px;">
          ${j.status === "submitted" ? btn("approve", "Approve") + btn("changes", "Request changes") : ""}
          ${j.status === "approved" && j.paymentStatus !== "paid" ? btn("paid", "Mark paid") : ""}
          ${btn("del", "Delete", 'style="color:#ff8a8a;"')}
        </div>
      </div>`;
  }).join("");
}
