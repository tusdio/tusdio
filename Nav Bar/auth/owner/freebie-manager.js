import { auth, db } from "../firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.12.0/firebase-auth.js";
import {
  collection, getDocs, doc, setDoc, updateDoc, deleteDoc, writeBatch, serverTimestamp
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

/* The pictures the "Top categories" cards on the Freebie page start with (same as index.html).
   A picture saved here replaces the default; "Reset" brings the default back. */
const CATEGORY_DEFAULT_IMAGES = {
  Posters: "https://mrmockup.com/wp-content/uploads/2025/01/Free-Hanging-Poster-on-Wall-Mockup-02.jpg",
  BillBoards: "https://mrmockup.com/wp-content/uploads/2024/09/Free-Outdoor-Wide-Billboard-Mockup-02.jpg",
  Signs: "https://mrmockup.com/wp-content/uploads/2025/02/Free-Modern-Concrete-Building-Mockup-02.jpg",
  Magazines: "https://mrmockup.com/wp-content/uploads/2024/02/Free-Horizontal-Magazine-Mockup-02.jpg",
  Cosmetics: "https://unblast.com/wp-content/uploads/2022/10/Above-Each-Other-Cosmetic-Jars-Mockup-1024x870.jpg"
};

const $ = (id) => document.getElementById(id);
const form = $("freebieForm");

let uploaded = [];         // docs from Firestore with a `num` (uploaded from this page)
let overrides = new Map(); // builtin index -> override doc
let builtins = [];         // original array parsed from freebie.js
let builtinsError = "";
let editing = null;        // { kind: "uploaded", id } | { kind: "builtin", index }
let uploadedImage = "";
let isOwner = false;
let categoryImages = new Map();   // category name -> saved picture doc
const pendingCatImages = {};      // category name -> compressed picture chosen from this computer, not saved yet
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
  // The 5 starter categories are only forced in if freebie.js couldn't be read
  if (builtinsError || !builtins.length) DEFAULT_CATEGORIES.forEach(add);
  builtins.forEach((b) => b && b.tags && add(b.tags[0]));
  overrides.forEach((o) => !o.deleted && add(o.category));
  uploaded.forEach((f) => !f.deleted && add(f.category));
  categoryImages.forEach((_, name) => add(name));
  customCategories.forEach(add);

  // Starter categories keep their usual order, new ones come after
  const rank = (n) => {
    const i = DEFAULT_CATEGORIES.findIndex((c) => c.toLowerCase() === n.toLowerCase());
    return i === -1 ? 999 : i;
  };
  return [...seen.values()].sort((a, b) => rank(a) - rank(b));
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
  renderCategoryImages();   // the new category gets its own picture card right away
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
    // Category-card pictures live in the same collection but are not freebies
    categoryImages = new Map(all.filter((f) => f.categoryImage && f.category).map((f) => [f.category, f]));
    uploaded = all.filter((f) => !Number.isInteger(f.builtinIndex) && !f.categoryImage);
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
  renderCategoryImages();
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

/* One card, used by both the Live list and the Hidden list */
function cardHtml(f) {
  return `
    <div class="client-card">
      <img class="fm-thumb" src="${escapeHtml(f.img)}" alt="" loading="lazy" onerror="this.style.opacity='.25'">
      <div class="client-card-top">
        <strong>${escapeHtml(f.title)}</strong>
        <span class="badge ${f.hidden ? "pending" : "active"}">${f.hidden ? "Hidden" : "Live"}</span>
      </div>
      <small>${escapeHtml(catLabel(f.category))} • ${f.kind === "builtin" ? "Built-in" : "Uploaded"}${f.edited ? ` • <span class="fm-edited">edited</span>` : ""}</small>
      <div class="client-card-foot">
        <button class="link-btn" type="button" data-action="edit" data-id="${escapeHtml(f.id)}">Edit</button>
        <button class="link-btn" type="button" data-action="hide" data-id="${escapeHtml(f.id)}">${f.hidden ? "Unhide" : "Hide"}</button>
        ${f.kind === "builtin" && f.edited ? `<button class="link-btn" type="button" data-action="reset" data-id="${escapeHtml(f.id)}">Reset</button>` : ""}
        <button class="link-btn fm-delete" type="button" data-action="delete" data-id="${escapeHtml(f.id)}">Delete</button>
      </div>
    </div>
  `;
}

function render() {
  const term = $("listSearch").value.trim().toLowerCase();
  const source = $("listSource").value;
  const cat = $("listCategory").value;

  const rows = buildRows().filter((r) => {
    if (source === "builtin" && r.kind !== "builtin") return false;
    if (source === "uploaded" && r.kind !== "uploaded") return false;
    if (cat !== "all" && cleanCategory(r.category).toLowerCase() !== cat.toLowerCase()) return false;
    if (term && !(r.title || "").toLowerCase().includes(term)) return false;
    return true;
  });

  const live = rows.filter((r) => !r.hidden);
  const hiddenRows = rows.filter((r) => r.hidden);
  const notice = builtinsError ? `<div class="mini-empty">${escapeHtml(builtinsError)}</div>` : "";

  $("listCount").textContent = live.length;
  $("list").innerHTML = live.length
    ? notice + live.map(cardHtml).join("")
    : (notice || `<div class="mini-empty">No freebies match.</div>`);

  const hiddenCount = $("hiddenCount");
  const hiddenList = $("hiddenList");
  if (hiddenCount) hiddenCount.textContent = hiddenRows.length;
  if (hiddenList) {
    hiddenList.innerHTML = hiddenRows.length
      ? hiddenRows.map(cardHtml).join("")
      : `<div class="mini-empty">Nothing is hidden.</div>`;
  }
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

/* Handles Edit / Hide / Unhide / Reset / Delete for cards in BOTH lists */
async function onListClick(e) {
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
      const extra = row.kind === "builtin"
        ? "\n\nThis is a built-in freebie. It will be removed from the Freebie page and from this list."
        : "";
      if (!confirm(`Delete "${row.title}"?${extra}`)) return;

      if (row.kind === "builtin") {
        // The original stays in freebie.js; this marker makes the Freebie page skip it
        await setDoc(doc(db, "freebies", row.id), { builtinIndex: row.index, deleted: true, updatedAt: serverTimestamp() }, { merge: true });
        if (editing && editing.kind === "builtin" && editing.index === row.index) resetForm();
      } else {
        // Marked as deleted (not erased) so its number is never reused by a new freebie
        await updateDoc(doc(db, "freebies", row.id), { deleted: true, img: "" });
        if (editing && editing.kind === "uploaded" && editing.id === row.id) resetForm();
      }
    }
    await refresh();
  } catch (err) {
    console.error(err);
    say(`That didn't work (${err.code || err.message}).`);
  }
}

$("list").addEventListener("click", onListClick);
if ($("hiddenList")) $("hiddenList").addEventListener("click", onListClick);

/* ---------------- CATEGORY IMAGES ("Top categories" cards on the Freebie page) ---------------- */
function catDocId(name) {
  return `cat_${String(name).replace(/[^A-Za-z0-9]+/g, "_")}`;
}

/* Picture of the first live freebie in a category (used when no picture was chosen) */
function firstImageFor(name) {
  const row = buildRows().find((r) => !r.hidden && r.img && cleanCategory(r.category).toLowerCase() === name.toLowerCase());
  return row ? row.img : "";
}

function catCardHtml(name) {
  const saved = categoryImages.get(name);
  const hasCustom = !!(saved && saved.img);
  // custom picture -> starter picture -> first freebie of that category
  const src = hasCustom ? saved.img : (CATEGORY_DEFAULT_IMAGES[name] || firstImageFor(name));
  return `
    <div class="client-card" data-cat-card="${escapeHtml(name)}">
      <img class="fm-thumb" src="${escapeHtml(src)}" alt="" loading="lazy" onerror="this.style.opacity='.25'">
      <div class="client-card-top">
        <strong>${escapeHtml(catLabel(name))}</strong>
        <span class="badge ${hasCustom ? "active" : "pending"}">${hasCustom ? "Custom" : "Default"}</span>
      </div>
      <div class="field"><input type="url" class="fm-cat-url" placeholder="New image link https://….jpg"></div>
      <div class="field"><input type="file" class="fm-cat-file" accept="image/*"></div>
      <div class="client-card-foot">
        <button class="link-btn" type="button" data-cat-action="save">Save image</button>
        <button class="link-btn" type="button" data-cat-action="rename">Rename</button>
        ${hasCustom ? `<button class="link-btn" type="button" data-cat-action="reset">Reset to default</button>` : ""}
      </div>
    </div>
  `;
}

function renderCategoryImages() {
  const list = $("catImgList");
  if (!list) return;
  list.innerHTML = allCategories().map(catCardHtml).join("");
}

/* Renames a category on every freebie that uses it (built-in + uploaded), and moves its picture */
async function renameCategory(oldName) {
  const typed = prompt(`Rename "${catLabel(oldName)}" to:`, catLabel(oldName));
  if (typed === null) return;
  const newName = cleanCategory(typed);
  if (newName.length < 2) return say("Enter at least 2 characters.");
  if (newName === oldName) return;

  const isOld = (c) => cleanCategory(c).toLowerCase() === oldName.toLowerCase();
  const clash = allCategories().find((c) => c.toLowerCase() === newName.toLowerCase() && !isOld(c));
  if (clash) return say(`"${catLabel(clash)}" already exists. Pick a different name.`);

  const batch = writeBatch(db);
  let count = 0;

  // Built-in freebies: stored as an override next to the original
  builtins.forEach((orig, index) => {
    if (!orig) return;
    const ov = overrides.get(index) || {};
    if (ov.deleted) return;
    const current = ov.category ? ov.category : (orig.tags && orig.tags[0]);
    if (isOld(current)) {
      batch.set(doc(db, "freebies", `b${index}`),
        { builtinIndex: index, category: newName, updatedAt: serverTimestamp() }, { merge: true });
      count++;
    }
  });

  // Freebies uploaded from this page
  uploaded.forEach((f) => {
    if (f.deleted || !isOld(f.category)) return;
    batch.update(doc(db, "freebies", f.id), { category: newName });
    count++;
  });

  // Move the category picture to the new name
  const savedEntry = [...categoryImages.entries()].find(([k]) => isOld(k));
  const saved = savedEntry && savedEntry[1];
  const keepImg = (saved && saved.img) || CATEGORY_DEFAULT_IMAGES[oldName] || "";
  if (saved) batch.delete(doc(db, "freebies", saved.id));
  if (keepImg) {
    batch.set(doc(db, "freebies", catDocId(newName)),
      { categoryImage: true, category: newName, img: keepImg, updatedAt: serverTimestamp() });
  }

  [...customCategories].filter(isOld).forEach((c) => customCategories.delete(c));
  if (!count && !keepImg) customCategories.add(newName);
  delete pendingCatImages[oldName];

  say("Renaming…");
  await batch.commit();
  say(`Renamed to "${newName}" (${count} freebie${count === 1 ? "" : "s"} updated).`);
  await refresh();
}

function setCatThumb(card, src) {
  const thumb = card.querySelector(".fm-thumb");
  thumb.src = src;
  thumb.style.opacity = "1";
}

if ($("catImgList")) {
  // Picture chosen from this computer: shrink it, preview it, keep it until "Save image"
  $("catImgList").addEventListener("change", async (e) => {
    if (!e.target.classList.contains("fm-cat-file")) return;
    const card = e.target.closest("[data-cat-card]");
    const name = card.dataset.catCard;
    const file = e.target.files[0];
    delete pendingCatImages[name];
    if (!file) return;
    say("Preparing image…");
    try {
      pendingCatImages[name] = await compressImage(file);
      card.querySelector(".fm-cat-url").value = "";
      setCatThumb(card, pendingCatImages[name]);
      say(`Image ready for ${catLabel(name)}. Press "Save image" to use it.`);
    } catch (err) {
      e.target.value = "";
      say(err.message);
    }
  });

  // Picture typed/pasted as a link: preview it
  $("catImgList").addEventListener("input", (e) => {
    if (!e.target.classList.contains("fm-cat-url")) return;
    const card = e.target.closest("[data-cat-card]");
    delete pendingCatImages[card.dataset.catCard];
    card.querySelector(".fm-cat-file").value = "";
    const value = e.target.value.trim();
    if (isHttps(value)) setCatThumb(card, value);
  });

  $("catImgList").addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-cat-action]");
    if (!btn) return;
    if (!isOwner) return say("Only the primary owner can change category images.");

    const card = btn.closest("[data-cat-card]");
    const name = card.dataset.catCard;

    try {
      if (btn.dataset.catAction === "rename") {
        await renameCategory(name);
        return;
      }

      if (btn.dataset.catAction === "save") {
        const img = pendingCatImages[name] || card.querySelector(".fm-cat-url").value.trim();
        if (!img) return say("Add an image link or upload a picture first.");
        if (!pendingCatImages[name] && !isHttps(img)) return say("The image link must start with https://");

        btn.disabled = true;
        say("Saving…");
        await setDoc(doc(db, "freebies", catDocId(name)), {
          categoryImage: true, category: name, img, updatedAt: serverTimestamp()
        });
        delete pendingCatImages[name];
        say(`${catLabel(name)} image saved. It shows on the Freebie page right away.`);
      } else if (btn.dataset.catAction === "reset") {
        if (!confirm(`Bring back the original ${catLabel(name)} picture?`)) return;
        await deleteDoc(doc(db, "freebies", catDocId(name)));
        delete pendingCatImages[name];
        say(`${catLabel(name)} is back to its original picture.`);
      }
      await refresh();
    } catch (err) {
      console.error(err);
      say(`Couldn't save (${err.code || err.message}).`);
      btn.disabled = false;
    }
  });
}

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
