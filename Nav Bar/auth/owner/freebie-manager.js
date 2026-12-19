import { auth, db } from "../firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.12.0/firebase-auth.js";
import {
  collection, getDocs, doc, setDoc, updateDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.12.0/firebase-firestore.js";

const OWNER_EMAIL = "bittukhantusharkhan@gmail.com";
const FIRST_NUM = 1000;         // uploaded freebies start here, so they never clash with the ones in code
const MAX_IMAGE_CHARS = 250000; // keeps each document small

/* Where the public freebie.js lives, relative to THIS page (owner folder).
   The built-in freebies are read from its `const freebies = [ ... ];` array,
   so there is only ever one copy of that list. Change this if your folders differ. */
const FREEBIE_JS_URL = "../../freebie/freebie.js";

/* Categories that always exist. Any other category is picked up automatically
   from the freebies themselves, or added with "+ Add new category…". */
const DEFAULT_CATEGORIES = ["Posters", "BillBoards", "Signs", "Magazines", "Cosmetics"];
const CATEGORY_LABELS = { BillBoards: "Billboards" };
const NEW_CATEGORY = "__new_category__";

const $ = (id) => document.getElementById(id);
const form = $("freebieForm");

let uploaded = [];         // docs from Firestore with a `num` (uploaded from this page)
let overrides = new Map(); // builtin index -> override doc
let builtins = [];         // original array parsed from freebie.js
let builtinsError = "";
let editing = null;        // { kind: "uploaded", id } | { kind: "builtin", index }
let uploadedImage = "";
let isOwner = false;
const customCategories = new Set(); // added here but not yet used by a saved freebie

const say = (text) => { $("message").textContent = text; };
const isHttps = (value) => value.startsWith("https://");
const catLabel = (name) => CATEGORY_LABELS[name] || name;

function escapeHtml(str) {
  return String(str ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

function showPreview(src) {
  $("preview").src = src || "";
  $("preview").style.display = src ? "block" : "none";
}

/* ---------------- CATEGORIES ---------------- */
function cleanCategory(raw) {
  return String(raw || "").replace(/\s+/g, " ").trim().slice(0, 30);
}

/* Every category in use, de-duplicated ignoring upper/lower case */
function allCategories() {
  const seen = new Map();
  const add = (name) => {
    const clean = cleanCategory(name);
    if (!clean) return;
    const key = clean.toLowerCase();
    if (!seen.has(key)) seen.set(key, clean);
  };
  DEFAULT_CATEGORIES.forEach(add);
  builtins.forEach((b) => b && b.tags && add(b.tags[0]));
  overrides.forEach((o) => !o.deleted && add(o.category));
  uploaded.forEach((f) => !f.deleted && add(f.category));
  customCategories.forEach(add);
  return [...seen.values()];
}

function populateCategorySelects() {
  const cats = allCategories();

  const formSelect = $("category");
  const keepForm = formSelect.value && formSelect.value !== NEW_CATEGORY ? formSelect.value : "";
  formSelect.innerHTML =
    cats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(catLabel(c))}</option>`).join("") +
    `<option value="${NEW_CATEGORY}">+ Add new category…</option>`;
  if (keepForm && cats.includes(keepForm)) formSelect.value = keepForm;
  formSelect.dataset.prev = formSelect.value;

  const filterSelect = $("listCategory");
  const keepFilter = filterSelect.value || "all";
  filterSelect.innerHTML =
    `<option value="all">All categories</option>` +
    cats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(catLabel(c))}</option>`).join("");
  filterSelect.value = keepFilter === "all" || cats.includes(keepFilter) ? keepFilter : "all";
}

function setCategory(value) {
  const clean = cleanCategory(value);
  if (clean && !allCategories().some((c) => c.toLowerCase() === clean.toLowerCase())) {
    customCategories.add(clean);
  }
  populateCategorySelects();
  const match = allCategories().find((c) => c.toLowerCase() === clean.toLowerCase());
  $("category").value = match || $("category").options[0].value;
  $("category").dataset.prev = $("category").value;
}

function showCatError(msg) {
  $("catAddError").textContent = msg;
  $("catAddError").hidden = !msg;
}

function openCatAdd() {
  $("catAddRow").hidden = false;
  showCatError("");
  $("catAddInput").value = "";
  $("catAddInput").focus();
}

function closeCatAdd() {
  $("catAddRow").hidden = true;
  showCatError("");
  $("catAddInput").value = "";
}

function addCategory() {
  const name = cleanCategory($("catAddInput").value);
  if (name.length < 2) return showCatError("Enter at least 2 characters.");

  const existing = allCategories().find((c) => c.toLowerCase() === name.toLowerCase());
  if (existing) {
    $("category").value = existing;
    $("category").dataset.prev = existing;
    closeCatAdd();
    say(`"${catLabel(existing)}" already exists, so I selected it.`);
    return;
  }

  customCategories.add(name);
  populateCategorySelects();
  $("category").value = name;
  $("category").dataset.prev = name;
  closeCatAdd();
  $("catAddHint").textContent = `"${name}" will be created when you save this freebie.`;
  $("catAddHint").hidden = false;
  say("");
}

$("category").addEventListener("change", () => {
  const select = $("category");
  if (select.value === NEW_CATEGORY) {
    select.value = select.dataset.prev || select.options[0].value;
    openCatAdd();
  } else {
    select.dataset.prev = select.value;
    $("catAddHint").hidden = true;
  }
});
$("catAddSave").addEventListener("click", addCategory);
$("catAddCancel").addEventListener("click", closeCatAdd);
$("catAddInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); addCategory(); }   // Enter must not submit the form
  if (e.key === "Escape") closeCatAdd();
});

/* ---------------- IMAGES ---------------- */
/* Shrinks an uploaded picture so it fits inside a Firestore document */
async function compressImage(file) {
  const bitmap = await createImageBitmap(file);
  for (const [width, quality] of [[1200, 0.8], [1000, 0.72], [800, 0.65], [640, 0.6]]) {
    const scale = Math.min(1, width / bitmap.width);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL("image/jpeg", quality);
    if (data.length <= MAX_IMAGE_CHARS) return data;
  }
  throw new Error("This image is too detailed to compress. Try a smaller one or use a link.");
}

$("imgFile").addEventListener("change", async () => {
  const file = $("imgFile").files[0];
  uploadedImage = "";
  if (!file) return showPreview($("imgUrl").value.trim());
  $("saveBtn").disabled = true;
  say("Preparing image…");
  try {
    uploadedImage = await compressImage(file);
    $("imgUrl").value = "";
    showPreview(uploadedImage);
    say("Image ready.");
  } catch (err) {
    $("imgFile").value = "";
    say(err.message);
  }
  $("saveBtn").disabled = false;
});

$("imgUrl").addEventListener("input", () => {
  uploadedImage = "";
  $("imgFile").value = "";
  showPreview($("imgUrl").value.trim());
});

/* ---------------- BUILT-IN FREEBIES (read from freebie.js) ---------------- */
async function loadBuiltins() {
  try {
    const res = await fetch(FREEBIE_JS_URL, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    const start = text.indexOf("const freebies = [");
    const end = text.indexOf("\n];", start);
    if (start === -1 || end === -1) throw new Error("couldn't find the freebies array");
    const literal = text.slice(start + "const freebies = ".length, end + 2);
    const arr = new Function(`"use strict"; return ${literal};`)();
    if (!Array.isArray(arr)) throw new Error("freebies is not an array");
    builtins = arr;
    builtinsError = "";
  } catch (err) {
    console.error("Couldn't read built-in freebies", err);
    builtins = [];
    builtinsError = `Couldn't load the old freebies from ${FREEBIE_JS_URL} (${err.message}). Check FREEBIE_JS_URL at the top of freebie-manager.js.`;
  }
}

/* ---------------- DATA ---------------- */
async function fetchAll() {
  const snap = await getDocs(collection(db, "freebies"));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

async function refresh() {
  try {
    const all = await fetchAll();
    uploaded = all.filter((f) => !Number.isInteger(f.builtinIndex));
    overrides = new Map(all.filter((f) => Number.isInteger(f.builtinIndex)).map((f) => [f.builtinIndex, f]));
  } catch (err) {
    console.error(err);
    say(`Couldn't load freebies (${err.code || err.message}).`);
    return;
  }

  // Once a category is used by a real freebie it no longer needs to be remembered separately
  const used = new Set(allCategoriesFromData().map((c) => c.toLowerCase()));
  [...customCategories].forEach((c) => { if (used.has(c.toLowerCase())) customCategories.delete(c); });

  populateCategorySelects();
  render();
}

function allCategoriesFromData() {
  const out = [];
  builtins.forEach((b) => b && b.tags && out.push(b.tags[0]));
  overrides.forEach((o) => !o.deleted && o.category && out.push(o.category));
  uploaded.forEach((f) => !f.deleted && f.category && out.push(f.category));
  return out.map(cleanCategory).filter(Boolean);
}

/* Everything the list shows, as one shape */
function buildRows() {
  const rows = [];

  uploaded.filter((f) => !f.deleted).forEach((f) => rows.push({
    kind: "uploaded", id: f.id, order: Number(f.num) || 0,
    title: f.title, category: f.category, img: f.img, extraImg: f.extraImg || "",
    download: f.download, desc: f.desc || "", hidden: !!f.hidden, edited: false
  }));

  builtins.forEach((orig, index) => {
    if (!orig) return;
    const ov = overrides.get(index) || {};
    if (ov.deleted) return;
    const has = (k) => ov[k] !== undefined && ov[k] !== null;
    rows.push({
      kind: "builtin", id: `b${index}`, index, order: -1 - index,
      title: has("title") && ov.title ? ov.title : orig.title,
      category: has("category") && ov.category ? ov.category : (orig.tags && orig.tags[0]) || "Freebie",
      img: has("img") && ov.img ? ov.img : orig.img,
      extraImg: has("extraImg") ? ov.extraImg : (orig.extraImg || ""),
      download: has("download") && ov.download ? ov.download : orig.download,
      desc: has("desc") ? ov.desc : (orig.desc || ""),
      hidden: !!ov.hidden,
      edited: ["title", "category", "img", "extraImg", "download", "desc"].some(has)
    });
  });

  return rows.sort((a, b) => b.order - a.order);
}

function render() {
  const term = $("listSearch").value.trim().toLowerCase();
  const source = $("listSource").value;
  const cat = $("listCategory").value;

  const rows = buildRows().filter((r) => {
    if (source === "builtin" && r.kind !== "builtin") return false;
    if (source === "uploaded" && r.kind !== "uploaded") return false;
    if (source === "hidden" && !r.hidden) return false;
    if (cat !== "all" && cleanCategory(r.category).toLowerCase() !== cat.toLowerCase()) return false;
    if (term && !(r.title || "").toLowerCase().includes(term)) return false;
    return true;
  });

  $("listCount").textContent = rows.length;

  if (!rows.length) {
    $("list").innerHTML = `<div class="mini-empty">${builtinsError ? escapeHtml(builtinsError) : "No freebies match."}</div>`;
    return;
  }

  const notice = builtinsError ? `<div class="mini-empty">${escapeHtml(builtinsError)}</div>` : "";

  $("list").innerHTML = notice + rows.map((f) => `
    <div class="client-card">
      <img class="fm-thumb" src="${escapeHtml(f.img)}" alt="" loading="lazy" onerror="this.style.opacity='.25'">
      <div class="client-card-top">
        <strong>${escapeHtml(f.title)}</strong>
        <span class="badge ${f.hidden ? "pending" : "active"}">${f.hidden ? "Hidden" : "Live"}</span>
      </div>
      <small>${escapeHtml(catLabel(f.category))} • ${f.kind === "builtin" ? "Built-in" : "Uploaded"}${f.edited ? ` • <span class="fm-edited">edited</span>` : ""}</small>
      <div class="client-card-foot">
        <button class="link-btn" type="button" data-action="edit" data-id="${escapeHtml(f.id)}">Edit</button>
        <button class="link-btn" type="button" data-action="hide" data-id="${escapeHtml(f.id)}">${f.hidden ? "Show" : "Hide"}</button>
        ${f.kind === "builtin"
          ? (f.edited ? `<button class="link-btn" type="button" data-action="reset" data-id="${escapeHtml(f.id)}">Reset</button>` : "")
          : `<button class="link-btn" type="button" data-action="delete" data-id="${escapeHtml(f.id)}">Delete</button>`}
      </div>
    </div>
  `).join("");
}

$("listSearch").addEventListener("input", render);
["listSource", "listCategory"].forEach((id) => $(id).addEventListener("change", render));

/* ---------------- FORM ---------------- */
function resetForm() {
  form.reset();
  editing = null;
  uploadedImage = "";
  showPreview("");
  closeCatAdd();
  $("catAddHint").hidden = true;
  $("category").dataset.prev = $("category").value;
  $("formHeading").textContent = "Add a Freebie";
  $("saveBtn").textContent = "Publish Freebie";
  $("cancelBtn").hidden = true;
}

$("cancelBtn").addEventListener("click", () => { resetForm(); say(""); });

function rowById(id) {
  return buildRows().find((r) => r.id === id);
}

$("list").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-action]");
  if (!btn) return;
  const row = rowById(btn.dataset.id);
  if (!row) return;

  if (btn.dataset.action === "edit") {
    resetForm();
    editing = row.kind === "builtin" ? { kind: "builtin", index: row.index } : { kind: "uploaded", id: row.id };
    $("title").value = row.title || "";
    setCategory(row.category);
    $("download").value = row.download || "";
    $("extraImg").value = row.extraImg || "";
    $("desc").value = row.desc || "";
    if ((row.img || "").startsWith("data:")) uploadedImage = row.img;
    else $("imgUrl").value = row.img || "";
    showPreview(row.img);
    $("formHeading").textContent = row.kind === "builtin" ? "Edit Built-in Freebie" : "Edit Freebie";
    $("saveBtn").textContent = "Save Changes";
    $("cancelBtn").hidden = false;
    window.scrollTo({ top: 0, behavior: "smooth" });
    return;
  }

  if (!isOwner) return say("Only the primary owner can change freebies.");

  try {
    if (btn.dataset.action === "hide") {
      if (row.kind === "builtin") {
        await setDoc(doc(db, "freebies", row.id), { builtinIndex: row.index, hidden: !row.hidden, updatedAt: serverTimestamp() }, { merge: true });
      } else {
        await updateDoc(doc(db, "freebies", row.id), { hidden: !row.hidden });
      }
    } else if (btn.dataset.action === "reset") {
      if (!confirm(`Reset "${row.title}" back to the original version in freebie.js?`)) return;
      // Overwrites the override with an empty one (no merge) so every field falls back to the original
      await setDoc(doc(db, "freebies", row.id), { builtinIndex: row.index, hidden: row.hidden, updatedAt: serverTimestamp() });
      if (editing && editing.kind === "builtin" && editing.index === row.index) resetForm();
    } else if (btn.dataset.action === "delete") {
      if (!confirm(`Delete "${row.title}"?`)) return;
      // Marked as deleted (not erased) so its number is never reused by a new freebie
      await updateDoc(doc(db, "freebies", row.id), { deleted: true, img: "" });
      if (editing && editing.kind === "uploaded" && editing.id === row.id) resetForm();
    }
    await refresh();
  } catch (err) {
    console.error(err);
    say(`That didn't work (${err.code || err.message}).`);
  }
});

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!isOwner) return say("Only the primary owner can publish freebies.");

  const data = {
    title: $("title").value.trim(),
    category: cleanCategory($("category").value),
    download: $("download").value.trim(),
    img: uploadedImage || $("imgUrl").value.trim(),
    extraImg: $("extraImg").value.trim(),
    desc: $("desc").value.trim(),
    updatedAt: serverTimestamp()
  };

  if (!data.title) return say("Add a title.");
  if (!data.category || $("category").value === NEW_CATEGORY) return say("Choose a category.");
  if (!data.img) return say("Add a main image (link or upload).");
  if (!isHttps(data.download)) return say("The download link must start with https://");
  if (!uploadedImage && !isHttps(data.img)) return say("The image link must start with https://");
  if (data.extraImg && !isHttps(data.extraImg)) return say("The second image link must start with https://");

  $("saveBtn").disabled = true;
  say("Saving…");
  try {
    const wasEditing = !!editing;
    if (editing && editing.kind === "builtin") {
      // Stored as an override next to the original; freebie.js applies it on load
      await setDoc(doc(db, "freebies", `b${editing.index}`), { ...data, builtinIndex: editing.index }, { merge: true });
    } else if (editing) {
      await updateDoc(doc(db, "freebies", editing.id), data);
    } else {
      const all = await fetchAll();
      const num = Math.max(FIRST_NUM - 1, ...all.map((f) => Number(f.num) || 0)) + 1;
      await setDoc(doc(db, "freebies", String(num)), {
        ...data, num, hidden: false, deleted: false, createdAt: serverTimestamp()
      });
    }
    resetForm();
    say(wasEditing ? "Changes saved. They show on the Freebie page right away." : "Published. It's now on your Freebie page.");
    await refresh();
  } catch (err) {
    console.error(err);
    say(`Couldn't save (${err.code || err.message}).`);
  }
  $("saveBtn").disabled = false;
});

onAuthStateChanged(auth, async (user) => {
  if (!user) { window.location.href = "../login.html"; return; }
  // Your Firestore rules only let the primary owner write to "freebies"
  isOwner = (user.email || "").toLowerCase() === OWNER_EMAIL;
  if (!isOwner) { window.location.href = "../users.html"; return; }
  say("Loading freebies…");
  populateCategorySelects();
  await loadBuiltins();
  say("");
  await refresh();
});
