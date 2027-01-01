import { auth, db } from "../firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.12.0/firebase-auth.js";
import {
  doc, getDoc, setDoc, arrayUnion, arrayRemove
} from "https://www.gstatic.com/firebasejs/12.12.0/firebase-firestore.js";

/* ============================================================
   1) ICON SET — minimal 1.6px line icons (replace emoji)
============================================================ */
const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/><path d="M10 20v-5h4v5"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r=".8" fill="currentColor"/>',
  kanban: '<rect x="3.5" y="4" width="5" height="16" rx="1.5"/><rect x="10" y="4" width="5" height="10" rx="1.5"/><rect x="16.5" y="4" width="4" height="13" rx="1.5"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  fileText: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
  pen: '<path d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17z"/><path d="m14 7 3 3"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M16 4.7a3.5 3.5 0 0 1 0 6.6M18 14.8c1.9.6 3.2 2.3 3.5 5.2"/>',
  user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c.5-3.6 3.3-5.5 7-5.5s6.5 1.9 7 5.5"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  message: '<path d="M21 11.5a8.4 8.4 0 0 1-12.2 7.5L3 20.5l1.6-5.3A8.4 8.4 0 1 1 21 11.5z"/>',
  inbox: '<path d="M3 13h5l1.5 3h5L16 13h5"/><path d="M5.5 5h13L21 13v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-5z"/>',
  files: '<rect x="8" y="3.5" width="12" height="14" rx="2"/><path d="M16 20.5H7a2 2 0 0 1-2-2V8"/>',
  star: '<path d="m12 3.5 2.7 5.5 6 .9-4.4 4.2 1 6-5.3-2.8-5.3 2.8 1-6L3.3 9.9l6-.9z"/>',
  checkSquare: '<rect x="3.5" y="3.5" width="17" height="17" rx="3"/><path d="m8 12.2 2.7 2.7L16 9.5"/>',
  timer: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.5 1.5M9.5 3h5"/>',
  bell: '<path d="M18 8a6 6 0 1 0-12 0c0 7-3 8.5-3 8.5h18S18 15 18 8"/><path d="M13.7 20a2 2 0 0 1-3.4 0"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r=".8"/><circle cx="4" cy="12" r=".8"/><circle cx="4" cy="18" r=".8"/>',
  dashboard: '<rect x="3.5" y="3.5" width="7" height="9" rx="1.8"/><rect x="13.5" y="3.5" width="7" height="5" rx="1.8"/><rect x="13.5" y="11.5" width="7" height="9" rx="1.8"/><rect x="3.5" y="15.5" width="7" height="5" rx="1.8"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  card: '<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 15h3"/>',
  trendDown: '<path d="m3 7 6 6 4-4 8 8"/><path d="M15 17h6v-6"/>',
  trendUp: '<path d="m3 17 6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  pie: '<path d="M12 3a9 9 0 1 0 9 9h-9z"/><path d="M15.5 3.6A9 9 0 0 1 20.4 8.5h-4.9z"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17"/><path d="M12 3.5c2.5 2.6 3.7 5.4 3.7 8.5s-1.2 5.9-3.7 8.5c-2.5-2.6-3.7-5.4-3.7-8.5S9.5 6.1 12 3.5z"/>',
  radio: '<circle cx="12" cy="12" r="2"/><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14"/>',
  gift: '<rect x="3.5" y="8" width="17" height="4" rx="1"/><path d="M5 12v8h14v-8M12 8v12"/><path d="M12 8S10.8 4 8.5 4a2 2 0 0 0 0 4zm0 0s1.2-4 3.5-4a2 2 0 0 1 0 4z"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-3"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  bars: '<path d="M5 20V11M12 20V4M19 20v-6"/>',
  shield: '<path d="M12 3 4.5 6v6c0 4.5 3.2 7.7 7.5 9 4.3-1.3 7.5-4.5 7.5-9V6z"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  eyeOff: '<path d="M4 4l16 16"/><path d="M9.8 5.8A9 9 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a15 15 0 0 1-2.6 3.3M6.2 7.6A15 15 0 0 0 2.5 12S6 18.5 12 18.5a9 9 0 0 0 3.3-.6"/><path d="M10 10a2.8 2.8 0 0 0 4 4"/>',
  arrowUpRight: '<path d="M7 17 17 7M8 7h9v9"/>',
  layers: '<path d="m12 3.5 9 4.5-9 4.5L3 8z"/><path d="m3 12 9 4.5 9-4.5"/><path d="m3 16 9 4.5 9-4.5"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  activity: '<path d="M3 12h4l2.5-7 5 14 2.5-7h4"/>',
  wallet: '<path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18a1.5 1.5 0 0 1 1.5 1.5V9"/><path d="M4 7.5V17a2 2 0 0 0 2 2h12.5a1.5 1.5 0 0 0 1.5-1.5v-8A1.5 1.5 0 0 0 18.5 8H6.5A2.5 2.5 0 0 1 4 7.5z"/><circle cx="16" cy="13.5" r="1" fill="currentColor"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  briefcase: '<rect x="3" y="7.5" width="18" height="12" rx="2.2"/><path d="M9 7.5V6a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 6v1.5"/><path d="M3 13h18"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>'
};

const svg = (name) =>
  `<svg class="ui-ico" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ""}</svg>`;

/* ---- Sidebar + tab bar: keyed by data-tab (and a few special cases) ---- */
const NAV_ICON = {
  overview: "home", calendar: "calendar", leads: "target", pipeline: "kanban",
  followups: "clock", leadFinder: "search", pitchCoach: "message", proposals: "fileText", contracts: "pen", clients: "users",
  projects: "folder", messages: "message", requests: "inbox", files: "files",
  reviews: "star", tasks: "checkSquare", time: "timer", team: "user", freelancers: "briefcase",
  activity: "bell", audit: "list", financeOverview: "dashboard", invoices: "receipt",
  payments: "card", expenses: "trendDown", profitability: "pie",
  websiteIntelligence: "globe", leadSources: "radio", freebieDownloads: "gift",
  upload: "upload", referrals: "link", conversionAnalytics: "bars",
  owners: "shield", settings: "sliders", reports: "bars"
};

function navKey(el) {
  if (el.dataset.leadView) return "pipeline";
  if ((el.getAttribute("href") || "").includes("freebie-manager")) return "upload";
  if (el.dataset.tab === "activity" && /audit/i.test(el.textContent)) return "audit";
  return el.dataset.tab;
}

function iconizeStatic() {
  document.querySelectorAll(".side-link").forEach((el) => {
    const slot = el.querySelector(".side-ico");
    const icon = NAV_ICON[navKey(el)];
    if (slot && icon) slot.innerHTML = svg(icon);
  });

  document.querySelectorAll(".mtab-link").forEach((el) => {
    const slot = el.querySelector(".mtab-ico");
    if (!slot) return;
    const icon = el.id === "mobileMoreBtn" ? "menu" : NAV_ICON[el.dataset.tab];
    if (icon) slot.innerHTML = svg(icon);
  });

  const cmdkIco = document.querySelector(".cmdk-ico");
  if (cmdkIco) cmdkIco.innerHTML = svg("search");

  const menuToggle = document.getElementById("sidebarToggle");
  if (menuToggle) menuToggle.innerHTML = svg("menu");

  // Overview dashboard
  const statIcons = {
    "Projects": "layers", "Approved": "check", "Clients": "users",
    "Active Projects": "activity", "Month Revenue": "wallet", "Total Revenue": "trendUp"
  };
  document.querySelectorAll(".dashboard-stat").forEach((card) => {
    const label = card.querySelector(".stat-top span")?.textContent.trim();
    const slot = card.querySelector(".stat-icon");
    if (slot && statIcons[label]) slot.innerHTML = svg(statIcons[label]);
  });
  const widgetIcons = ["receipt", "wallet"];
  document.querySelectorAll(".finance-widget-icon").forEach((el, i) => {
    if (widgetIcons[i]) el.innerHTML = svg(widgetIcons[i]);
  });
  document.querySelectorAll(".overview-icon-btn").forEach((btn) => {
    const icon = btn.dataset.tab === "messages" ? "message" : "arrowUpRight";
    btn.innerHTML = svg(icon);
  });
  const newClientBtn = document.getElementById("qaNewClient");
  if (newClientBtn) newClientBtn.innerHTML = `${svg("plus")}<span>New Client</span>`;

  // Emoji / glyph labels in filter chips
  const setChip = (selector, text) => {
    const el = document.querySelector(selector);
    if (el) el.textContent = text;
  };
  setChip('[data-lead-filter="CLIENTS"]', "Clients");
  setChip('[data-filter="hidden"]', "Hidden");
  setChip('[data-filter="vip"]', "VIP");

  const summaryVip = document.getElementById("summaryVipToggleBtn");
  if (summaryVip) summaryVip.innerHTML = svg("star");
}

/* ---- Buttons that owner.js re-renders constantly (client cards) ---- */
function iconizeDynamic() {
  document.querySelectorAll(".msg-shortcut-btn:not([data-ico])").forEach((b) => {
    b.innerHTML = svg("message");
    b.dataset.ico = "1";
  });
  document.querySelectorAll(".hide-toggle-btn:not([data-ico])").forEach((b) => {
    const isHidden = b.textContent.includes("🙈");
    b.innerHTML = svg(isHidden ? "eyeOff" : "eye");
    b.dataset.ico = "1";
  });
  document.querySelectorAll(".vip-star:not([data-ico])").forEach((b) => {
    b.innerHTML = svg("star");
    b.dataset.ico = "1";
  });
}

let rafQueued = false;
new MutationObserver(() => {
  if (rafQueued) return;
  rafQueued = true;
  requestAnimationFrame(() => { rafQueued = false; iconizeDynamic(); });
}).observe(document.body, { childList: true, subtree: true });

/* ============================================================
   2) COLLAPSIBLE SIDEBAR GROUPS (remembered between visits)
============================================================ */
const NAV_STATE_KEY = "tusdio.navCollapsed";

function readCollapsed() {
  try { return JSON.parse(localStorage.getItem(NAV_STATE_KEY) || "[]"); } catch { return []; }
}
function writeCollapsed(list) {
  try { localStorage.setItem(NAV_STATE_KEY, JSON.stringify(list)); } catch { /* storage unavailable */ }
}

function initNavGroups() {
  const collapsed = new Set(readCollapsed());

  document.querySelectorAll(".sidebar-group").forEach((group) => {
    const label = group.querySelector(".sidebar-group-label");
    if (!label) return;
    const key = label.textContent.trim();

    label.setAttribute("role", "button");
    label.setAttribute("tabindex", "0");
    label.insertAdjacentHTML("beforeend", svg("chevron").replace('class="ui-ico"', 'class="ui-ico grp-chev"'));

    const apply = (isCollapsed) => {
      group.classList.toggle("is-collapsed", isCollapsed);
      label.setAttribute("aria-expanded", String(!isCollapsed));
    };
    apply(collapsed.has(key));

    const toggle = () => {
      const next = !group.classList.contains("is-collapsed");
      apply(next);
      next ? collapsed.add(key) : collapsed.delete(key);
      writeCollapsed([...collapsed]);
    };
    label.addEventListener("click", toggle);
    label.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); }
    });
  });

  // Never hide the section the person is currently in.
  const revealActive = () => {
    const active = document.querySelector(".side-link.is-active");
    const group = active?.closest(".sidebar-group");
    if (group?.classList.contains("is-collapsed")) {
      group.classList.remove("is-collapsed");
      group.querySelector(".sidebar-group-label")?.setAttribute("aria-expanded", "true");
    }
  };
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-tab]")) setTimeout(revealActive, 0);
  });
  revealActive();
}

/* ============================================================
   3) CUSTOM CATEGORIES
   Adds "+ Add custom…" to the Expense category and Lead source
   selects. New values are saved to settings/business so they
   follow you across devices, with a localStorage fallback.
============================================================ */
const CATEGORY_FIELDS = [
  { selectId: "expenseCategory", key: "expenseCategories", noun: "category" },
  { selectId: "leadSource", key: "leadSources", noun: "source" }
];
const SENTINEL = "__add_custom__";
const settingsRef = () => doc(db, "settings", "business");

function toast(text, type = "good") {
  const stack = document.getElementById("toastStack");
  if (!stack) return;
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.innerHTML = `<span class="toast-dot"></span><span></span>`;
  el.lastElementChild.textContent = text;
  stack.appendChild(el);
  setTimeout(() => {
    el.classList.add("leaving");
    setTimeout(() => el.remove(), 260);
  }, 3200);
}

function cacheKey(cfg) { return `tusdio.custom.${cfg.key}`; }
function readCache(cfg) {
  try { return JSON.parse(localStorage.getItem(cacheKey(cfg)) || "[]"); } catch { return []; }
}
function writeCache(cfg, list) {
  try { localStorage.setItem(cacheKey(cfg), JSON.stringify(list)); } catch { /* storage unavailable */ }
}

function cleanName(raw) {
  return String(raw || "").replace(/\s+/g, " ").trim().slice(0, 30);
}

function setupCategoryField(cfg) {
  const select = document.getElementById(cfg.selectId);
  const field = select?.closest(".field");
  if (!select || !field) return;

  let custom = readCache(cfg);
  select.dataset.prev = select.value;

  field.insertAdjacentHTML("beforeend", `
    <div class="cat-add" hidden>
      <input type="text" class="cat-add-input" maxlength="30" placeholder="New ${cfg.noun} name" autocomplete="off" />
      <button type="button" class="cat-add-save">Add</button>
      <button type="button" class="cat-add-cancel">Cancel</button>
    </div>
    <div class="cat-add-error" hidden></div>
    <div class="cat-custom-list"></div>
  `);

  const addRow = field.querySelector(".cat-add");
  const input = field.querySelector(".cat-add-input");
  const saveBtn = field.querySelector(".cat-add-save");
  const cancelBtn = field.querySelector(".cat-add-cancel");
  const errorEl = field.querySelector(".cat-add-error");
  const chipList = field.querySelector(".cat-custom-list");

  const builtInValues = () =>
    [...select.options]
      .filter((o) => !o.classList.contains("custom-opt") && o.value !== SENTINEL)
      .map((o) => (o.value || o.textContent).trim().toLowerCase());

  function render() {
    const keep = select.value && select.value !== SENTINEL ? select.value : select.dataset.prev;
    select.querySelectorAll(".custom-opt, option[value='" + SENTINEL + "']").forEach((o) => o.remove());

    custom.forEach((name) => {
      const opt = document.createElement("option");
      opt.value = name;
      opt.textContent = name;
      opt.className = "custom-opt";
      select.appendChild(opt);
    });
    const add = document.createElement("option");
    add.value = SENTINEL;
    add.textContent = `+ Add custom ${cfg.noun}…`;
    select.appendChild(add);

    if ([...select.options].some((o) => o.value === keep)) select.value = keep;

    chipList.innerHTML = custom.map((name, i) => `
      <span class="cat-chip">${name.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]))}
        <button type="button" data-remove="${i}" aria-label="Remove ${cfg.noun}" title="Remove from list">${svg("x")}</button>
      </span>
    `).join("");
  }

  const showError = (msg) => { errorEl.textContent = msg; errorEl.hidden = !msg; };
  const openAdd = () => { addRow.hidden = false; showError(""); input.value = ""; input.focus(); };
  const closeAdd = () => { addRow.hidden = true; showError(""); input.value = ""; };

  async function persist(op) {
    writeCache(cfg, custom);
    try {
      await setDoc(settingsRef(), { [cfg.key]: op }, { merge: true });
      return true;
    } catch (err) {
      console.error(`Couldn't save ${cfg.key}`, err);
      toast("Saved on this device only — couldn't reach the server", "warn");
      return false;
    }
  }

  async function addCategory() {
    const name = cleanName(input.value);
    if (name.length < 2) { showError(`Enter at least 2 characters.`); return; }

    const lower = name.toLowerCase();
    const existing = [...select.options].find(
      (o) => o.value !== SENTINEL && (o.value || o.textContent).trim().toLowerCase() === lower
    );
    if (existing) {
      select.value = existing.value;
      select.dataset.prev = existing.value;
      closeAdd();
      toast(`"${existing.textContent.trim()}" already exists — selected it`, "info");
      return;
    }

    custom.push(name);
    render();
    select.value = name;
    select.dataset.prev = name;
    closeAdd();
    const ok = await persist(arrayUnion(name));
    if (ok) toast(`Added ${cfg.noun}: ${name}`, "good");
  }

  async function removeCategory(index) {
    const [name] = custom.splice(index, 1);
    if (!name) return;
    const wasSelected = select.value === name;
    render();
    if (wasSelected) { select.selectedIndex = 0; select.dataset.prev = select.value; }
    const ok = await persist(arrayRemove(name));
    if (ok) toast(`Removed "${name}" from the list. Existing entries keep it.`, "warn");
  }

  select.addEventListener("change", () => {
    if (select.value === SENTINEL) {
      select.value = select.dataset.prev || select.options[0]?.value || "";
      openAdd();
    } else {
      select.dataset.prev = select.value;
    }
  });

  saveBtn.addEventListener("click", addCategory);
  cancelBtn.addEventListener("click", closeAdd);
  input.addEventListener("keydown", (e) => {
    // Enter must not submit the surrounding form.
    if (e.key === "Enter") { e.preventDefault(); addCategory(); }
    if (e.key === "Escape") { e.stopPropagation(); closeAdd(); }
  });
  chipList.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-remove]");
    if (btn) removeCategory(Number(btn.dataset.remove));
  });

  render();

  // Merge in whatever is stored on the server once we're signed in.
  cfg._merge = (remote) => {
    const seen = new Set(custom.map((n) => n.toLowerCase()));
    const builtIn = new Set(builtInValues());
    (remote || []).forEach((n) => {
      const name = cleanName(n);
      const lower = name.toLowerCase();
      if (name && !seen.has(lower) && !builtIn.has(lower)) { custom.push(name); seen.add(lower); }
    });
    writeCache(cfg, custom);
    render();
  };
}

async function loadRemoteCategories() {
  try {
    const snap = await getDoc(settingsRef());
    if (!snap.exists()) return;
    const data = snap.data();
    CATEGORY_FIELDS.forEach((cfg) => cfg._merge?.(data[cfg.key]));
  } catch (err) {
    console.error("Couldn't load custom categories", err);
  }
}

/* ============================================================
   4) MOBILE SIDEBAR SCROLL (iPhone)
   - Locks the page behind the drawer while it is open.
   - Stops swipes on the dimmed area from scrolling the page.
   - Keeps the drawer scroll from chaining into the page on iOS
     versions without overscroll-behavior support (the 1px
     boundary nudge), so it always scrolls up and down.
   Works with owner.js's open/close code by watching the
   `show` class; nothing in owner.js needs to change.
============================================================ */
function initMobileSidebarScroll() {
  const sidebar = document.getElementById("sidebar");
  const overlay = document.getElementById("sidebarOverlay");
  if (!sidebar) return;

  const root = document.documentElement;
  const mq = window.matchMedia("(max-width: 900px)");

  const syncLock = () => {
    const open = mq.matches && sidebar.classList.contains("show");
    root.classList.toggle("tusdio-nav-open", open);
    document.body.classList.toggle("tusdio-nav-open", open);
  };

  new MutationObserver(syncLock).observe(sidebar, {
    attributes: true,
    attributeFilter: ["class"]
  });
  if (mq.addEventListener) mq.addEventListener("change", syncLock);
  else if (mq.addListener) mq.addListener(syncLock);
  syncLock();

  // Dimmed area: never let a swipe reach the page underneath.
  overlay?.addEventListener("touchmove", (e) => e.preventDefault(), { passive: false });

  // Drawer: nudge off the exact top/bottom edge before a gesture starts so
  // iOS keeps the touch inside the drawer instead of passing it to the page.
  sidebar.addEventListener("touchstart", () => {
    const max = sidebar.scrollHeight - sidebar.clientHeight;
    if (max <= 0) return;
    if (sidebar.scrollTop <= 0) sidebar.scrollTop = 1;
    else if (sidebar.scrollTop >= max) sidebar.scrollTop = max - 1;
  }, { passive: true });

  // If the drawer is longer than the screen, make sure a dragged touch
  // that starts on a row still scrolls (rows are buttons).
  sidebar.addEventListener("touchmove", (e) => e.stopPropagation(), { passive: true });
}

/* ============================================================
   INIT
============================================================ */
iconizeStatic();
iconizeDynamic();
initNavGroups();
initMobileSidebarScroll();
CATEGORY_FIELDS.forEach(setupCategoryField);

onAuthStateChanged(auth, (user) => {
  if (user) loadRemoteCategories();
});
