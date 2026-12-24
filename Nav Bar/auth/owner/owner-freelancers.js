import { auth, db } from "../firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.12.0/firebase-auth.js";
import {
  collection, doc, getDoc, addDoc, setDoc, updateDoc, deleteDoc, onSnapshot
} from "https://www.gstatic.com/firebasejs/12.12.0/firebase-firestore.js";

/* ============================================================
   TUSDIO — FREELANCERS tab (companion module, same pattern as owner-sync.js)
   Collection: `freelancers`. Reuses existing owner.css classes.
   ============================================================ */

const OWNER_EMAIL = "bittukhantusharkhan@gmail.com";
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const emailKey = (e) => String(e || "").trim().toLowerCase();
const idFromEmail = (e) => emailKey(e).replace(/[^a-z0-9]/g, "_");
const nowIso = () => new Date().toISOString();
const safeUrl = (u) => (/^https?:\/\//i.test(u || "") ? u : "");

function toast(text, type = "good") {
  const stack = $("toastStack");
  if (!stack) return;
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.innerHTML = `<span class="toast-dot"></span><span></span>`;
  el.lastElementChild.textContent = text;
  stack.appendChild(el);
  setTimeout(() => { el.classList.add("leaving"); setTimeout(() => el.remove(), 260); }, 3200);
}

let all = [];
let activeSkill = "";
let editingId = null;
let started = false;

onAuthStateChanged(auth, async (user) => {
  if (!user || started) return;
  const email = emailKey(user.email);
  let isOwner = email === OWNER_EMAIL.toLowerCase();
  if (!isOwner) {
    try { isOwner = (await getDoc(doc(db, "owners", idFromEmail(email)))).exists(); } catch { isOwner = false; }
  }
  if (!isOwner) return;
  started = true;
  start();
});

function start() {
  $("flRole")?.closest(".form-grid")?.insertAdjacentHTML("beforeend",
    `<div class="field"><label>Dashboard access</label><select id="flAccess">
      <option value="active">Freelancer</option>
      <option value="coordinator">Project coordinator</option>
      <option value="disabled">Access removed</option></select></div>`);
  onSnapshot(collection(db, "freelancers"), (snap) => {
    all = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
    render();
  }, (err) => {
    console.error("[freelancers]", err);
    const list = $("freelancersList");
    if (list) list.innerHTML = `<div class="mini-empty">Couldn't load freelancers. Check your Firestore rules for the "freelancers" collection.</div>`;
  });

  $("newFreelancerBtn")?.addEventListener("click", () => openForm());
  $("freelancerCancelBtn")?.addEventListener("click", closeForm);
  $("freelancerSearch")?.addEventListener("input", render);
  $("freelancerForm")?.addEventListener("submit", save);

  $("freelancerSkillChips")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-skill]");
    if (!b) return;
    activeSkill = b.dataset.skill;
    render();
  });

  $("freelancersList")?.addEventListener("click", async (e) => {
    const edit = e.target.closest("[data-fl-edit]");
    const del = e.target.closest("[data-fl-del]");
    if (edit) openForm(all.find((f) => f.id === edit.dataset.flEdit));
    if (del && confirm("Delete this freelancer?")) {
      const email = emailKey(all.find((f) => f.id === del.dataset.flDel)?.email);
      try {
        if (email) await deleteDoc(doc(db, "coordinators", email));
        await deleteDoc(doc(db, "freelancers", del.dataset.flDel)); toast("Freelancer deleted", "warn"); }
      catch (err) { console.error(err); toast("Couldn't delete — check Firestore rules", "danger"); }
    }
  });
}

function render() {
  const q = ($("freelancerSearch")?.value || "").trim().toLowerCase();
  const skills = [...new Set(all.flatMap((f) => f.skills || []))].sort((a, b) => a.localeCompare(b));
  if (activeSkill && !skills.includes(activeSkill)) activeSkill = "";

  $("freelancerSkillChips").innerHTML =
    `<button class="chip ${activeSkill ? "" : "is-active"}" data-skill="" type="button">All</button>` +
    skills.map((s) => `<button class="chip ${s === activeSkill ? "is-active" : ""}" data-skill="${esc(s)}" type="button">${esc(s)}</button>`).join("");

  const rows = all.filter((f) =>
    (!activeSkill || (f.skills || []).includes(activeSkill)) &&
    (!q || [f.name, f.role, f.notes, f.email, f.phone, (f.skills || []).join(" ")].join(" ").toLowerCase().includes(q)));

  const list = $("freelancersList");
  if (!rows.length) {
    list.innerHTML = `<div class="mini-empty">${all.length ? "No freelancer matches your search." : "No freelancers saved yet. Add your first contact."}</div>`;
    return;
  }

  list.innerHTML = rows.map((f) => {
    const digits = String(f.phone || "").replace(/\D/g, "");
    const links = [
      f.phone ? `<a class="request-action-btn" href="tel:${esc(f.phone)}">Call</a>` : "",
      digits ? `<a class="request-action-btn" href="https://wa.me/${digits.length === 10 ? "91" + digits : digits}" target="_blank" rel="noopener">WhatsApp</a>` : "",
      f.email ? `<a class="request-action-btn" href="mailto:${esc(f.email)}">Email</a>` : "",
      safeUrl(f.portfolio) ? `<a class="request-action-btn" href="${esc(f.portfolio)}" target="_blank" rel="noopener">Portfolio</a>` : "",
      safeUrl(f.other) ? `<a class="request-action-btn" href="${esc(f.other)}" target="_blank" rel="noopener">Link</a>` : ""
    ].join("");
    const role = f.access === "disabled" ? "Access removed" : f.coordinator ? "Project coordinator" : "";
    const load = { available: "Available now", busy: "Busy", away: "Away" }[f.workload];
    const meta = [role, load, f.rate, f.availability].filter(Boolean).join(" · ");
    return `
      <div class="client-card" style="cursor:default;">
        <div class="client-card-top">
          <div class="client-identity">
            <div class="client-avatar">${esc((f.name || "?").trim().slice(0, 2).toUpperCase())}</div>
            <div class="client-identity-text"><strong>${esc(f.name)}</strong><small>${esc(f.role)}</small></div>
          </div>
        </div>
        ${(f.skills || []).length ? `<div class="lead-card-tags">${f.skills.map((s) => `<span class="lead-tag">${esc(s)}</span>`).join("")}</div>` : ""}
        ${meta ? `<small>${esc(meta)}</small>` : ""}
        ${f.notes ? `<small style="white-space:pre-wrap;color:#b8b8b8;">${esc(f.notes)}</small>` : ""}
        ${links ? `<div class="request-actions-row" style="margin-top:4px;">${links}</div>` : ""}
        <div class="request-actions-row" style="margin-top:4px;">
          <button class="request-action-btn" data-fl-edit="${f.id}" type="button">Edit</button>
          <button class="request-action-btn" data-fl-del="${f.id}" type="button" style="color:#ff8a8a;">Delete</button>
        </div>
      </div>`;
  }).join("");
}

function openForm(f) {
  editingId = f?.id || null;
  $("freelancerFormTitle").textContent = f ? "Edit Freelancer" : "Add a Freelancer";
  $("freelancerForm").reset();
  $("freelancerMessage").textContent = "";
  const set = (id, v) => { $(id).value = v || ""; };
  set("flName", f?.name); set("flRole", f?.role); set("flPhone", f?.phone); set("flEmail", f?.email);
  set("flSkills", (f?.skills || []).join(", ")); set("flPortfolio", f?.portfolio); set("flOther", f?.other);
  set("flRate", f?.rate); set("flAvailability", f?.availability); set("flNotes", f?.notes);
  $("flAccess").value = f?.access === "disabled" ? "disabled" : f?.coordinator ? "coordinator" : "active";
  $("freelancerFormCard").hidden = false;
  $("flName").focus();
  $("freelancerFormCard").scrollIntoView({ behavior: "smooth", block: "start" });
}

function closeForm() {
  $("freelancerFormCard").hidden = true;
  editingId = null;
}

async function save(e) {
  e.preventDefault();
  const v = (id) => $(id).value.trim();
  const data = {
    name: v("flName"), role: v("flRole"), phone: v("flPhone"), email: v("flEmail").toLowerCase(),
    skills: v("flSkills").split(",").map((s) => s.trim()).filter(Boolean),
    portfolio: v("flPortfolio"), other: v("flOther"),
    rate: v("flRate"), availability: v("flAvailability"), notes: v("flNotes"),
    access: v("flAccess") === "disabled" ? "disabled" : "active",
    coordinator: v("flAccess") === "coordinator",
    updatedAt: nowIso()
  };
  if (data.coordinator && !data.email) { $("freelancerMessage").textContent = "A coordinator needs an email to sign in."; return; }
  const oldEmail = emailKey(all.find((f) => f.id === editingId)?.email);
  const btn = $("freelancerSaveBtn");
  btn.disabled = true;
  try {
    if (editingId) await updateDoc(doc(db, "freelancers", editingId), data);
    else await addDoc(collection(db, "freelancers"), { ...data, createdAt: nowIso() });
    if (oldEmail && (oldEmail !== data.email || !data.coordinator)) await deleteDoc(doc(db, "coordinators", oldEmail));
    if (data.coordinator) await setDoc(doc(db, "coordinators", data.email), { name: data.name, updatedAt: nowIso() });
    toast(editingId ? "Freelancer updated" : "Freelancer saved", "good");
    closeForm();
  } catch (err) {
    console.error("[freelancers]", err);
    $("freelancerMessage").textContent = "Couldn't save — check Firestore rules.";
  }
  btn.disabled = false;
}
