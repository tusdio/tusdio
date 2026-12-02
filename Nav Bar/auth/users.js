import { auth, db } from "./firebase-config.js";
import {
  onAuthStateChanged,
  signOut,
  GoogleAuthProvider,
  linkWithPopup
} from "https://www.gstatic.com/firebasejs/12.12.0/firebase-auth.js";
import {
  doc,
  getDoc,
  setDoc,
  onSnapshot,
  collection,
  addDoc,
  updateDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.12.0/firebase-firestore.js";

/* ============================================================
   LOGGER
   ============================================================ */
const LOG_PREFIX = "[TUSDIO:dashboard]";
const ts = () => new Date().toISOString();
const logger = {
  info: (msg, data) => console.info(`${LOG_PREFIX} ${ts()} ${msg}`, data ?? ""),
  warn: (msg, data) => console.warn(`${LOG_PREFIX} ${ts()} ${msg}`, data ?? ""),
  error: (msg, data) => console.error(`${LOG_PREFIX} ${ts()} ${msg}`, data ?? ""),
  trace: (msg, data) => console.debug(`${LOG_PREFIX} ${ts()} ${msg}`, data ?? "")
};

/* ============================================================
   SMALL SAFE HELPERS
   ============================================================ */
function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = String(str ?? "");
  return div.innerHTML;
}

function escapeAttr(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")
    .replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function safeUrl(url) {
  const raw = String(url ?? "").trim();
  if (!raw) return "";
  try {
    const u = new URL(raw, window.location.href);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : "";
  } catch {
    return "";
  }
}

function storageGet(key) { try { return window.localStorage.getItem(key); } catch { return null; } }
function storageSet(key, value) { try { window.localStorage.setItem(key, value); } catch { /* ignore */ } }

// Same id rule the owner panel uses when it creates a client by email.
function makeDocId(email) {
  return (email || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "_");
}

/* ============================================================
   DOM REFERENCES
   ============================================================ */
const $ = (id) => document.getElementById(id);
const userName = $("userName");
const serviceName = $("serviceName");
const statusText = $("statusText");
const planNameDisplay = $("planNameDisplay");
const paymentStatusDisplay = $("paymentStatusDisplay");
const requestForm = $("requestForm");
const requestType = $("requestType");
const requestSubject = $("requestSubject");
const requestMessage = $("requestMessage");
const requestStatusMsg = $("requestStatusMsg");
const requestSubmitBtn = $("requestSubmitBtn");
const totalAmountDisplay = $("totalAmountDisplay");
const paidAmountDisplay = $("paidAmountDisplay");
const dueAmountDisplay = $("dueAmountDisplay");
const nextPaymentDue = $("nextPaymentDue");
const billingRingCircle = $("billingRingCircle");
const billingRingValue = $("billingRingValue");
const invoiceDownloadBtn = $("invoiceDownloadBtn");
const invoiceList = $("invoiceList");
const paymentHistory = $("paymentHistory");
const overviewService = $("overviewService");
const overviewPhase = $("overviewPhase");
const progressValue = $("progressValue");
const progressRingCircle = $("progressRingCircle");
const nextAction = $("nextAction");
const projectName = $("projectName");
const detailService = $("detailService");
const startDate = $("startDate");
const estimatedDelivery = $("estimatedDelivery");
const revisionRound = $("revisionRound");
const updatesFeed = $("updatesFeed");
const taskList = $("taskList");
const deliverablesGrid = $("deliverablesGrid");
const decisionList = $("decisionList");
const logoutBtn = $("logoutBtn");
const navUserArea = $("navUserArea");
const linkGoogleBtn = $("linkGoogleBtn");
const linkMessage = $("linkMessage");
const syncStatusDot = $("syncStatusDot");
const syncStatusText = $("syncStatusText");
const lastSyncedText = $("lastSyncedText");

const reviewTitle = $("reviewTitle");
const reviewStatusPill = $("reviewStatusPill");
const reviewPreview = $("reviewPreview");
const reviewDesc = $("reviewDesc");
const approveBtn = $("approveBtn");
const changesBtn = $("changesBtn");
const feedbackBtn = $("feedbackBtn");
const feedbackForm = $("feedbackForm");
const feedbackText = $("feedbackText");
const feedbackCancelBtn = $("feedbackCancelBtn");
const feedbackSendBtn = $("feedbackSendBtn");
const reviewStatusMsg = $("reviewStatusMsg");

const notifBellBtn = $("notifBellBtn");
const notifBellDot = $("notifBellDot");
const notifDrawer = $("notifDrawer");
const notifOverlay = $("notifOverlay");
const notifCloseBtn = $("notifCloseBtn");
const notifDrawerBody = $("notifDrawerBody");

const chatThread = $("chatThread");
const chatForm = $("chatForm");
const chatInput = $("chatInput");
const chatSendBtn = $("chatSendBtn");
const chatStatusMsg = $("chatStatusMsg");

const starRow = $("starRow");
const satisfactionMsg = $("satisfactionMsg");

const menuToggle = document.querySelector(".menu-toggle");
const nav = $("mainNav") || document.querySelector("header nav");
const OWNER_EMAIL = "bittukhantusharkhan@gmail.com";

/* ===== PAYMENT SETTINGS: change these 3 values ===== */
const PAYMENT_CONFIG = {
  upiId: "7000093126@ptaxis",
  payeeName: "TUSDIO",
  paypalUser: "TusharKhan981"
};

const PROGRESS_RING_CIRCUMFERENCE = 2 * Math.PI * 52;
const BILLING_RING_CIRCUMFERENCE = 2 * Math.PI * 52;

let unsubscribeClient = null;
let unsubscribeMessages = null;
let renderCount = 0;
let messageRenderCount = 0;
let currentUser = null;
/* The id of THIS client's document. Usually the Firebase uid, but clients the
   owner created by hand live under an email-based id — resolveClientDocId()
   finds whichever one exists so both kinds of account see the same data. */
let clientDocId = null;
let currentReviewState = null;
let chatListenerAttempts = 0;
let latestClientData = null;
let currentPayment = null;
let payOverride = null; // { amount, id, number } when paying one specific invoice
let lastDataSignature = "";
let lastTasksSignature = null;

let seenNotifCount = 0;
let latestNotifCount = 0;
let checkedTasks = new Set();

if (menuToggle && nav) {
  menuToggle.addEventListener("click", () => {
    const open = nav.classList.toggle("active");
    menuToggle.setAttribute("aria-expanded", String(open));
  });
}

/* ============================================================
   LIVE SYNC / CONNECTION STATUS
   ============================================================ */
function setSyncState(state, detail) {
  if (!syncStatusDot || !syncStatusText) return;
  syncStatusDot.classList.remove("is-live", "is-offline");

  if (state === "live") {
    syncStatusDot.classList.add("is-live");
    syncStatusText.textContent = "Live — connected to TUSDIO";
  } else if (state === "cached") {
    syncStatusText.textContent = "Showing cached data — reconnecting…";
  } else if (state === "offline") {
    syncStatusDot.classList.add("is-offline");
    syncStatusText.textContent = "Offline — check your connection";
  } else {
    syncStatusText.textContent = "Connecting…";
  }
  logger.trace("Sync state changed", { state, detail });
}

function markSynced() {
  if (!lastSyncedText) return;
  const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  lastSyncedText.textContent = `Synced ${time}`;
}

window.addEventListener("online", () => {
  logger.info("Browser reports connection restored");
  setSyncState("connecting");
  if (currentUser && clientDocId && !unsubscribeMessages) {
    chatListenerAttempts = 0;
    listenToMessages(clientDocId);
  }
});

window.addEventListener("offline", () => {
  logger.warn("Browser reports connection lost");
  setSyncState("offline");
});

/* ============================================================
   NAVBAR USER STATE
   ============================================================ */
function updateNavbarUserState(user) {
  if (!navUserArea) return;

  if (user) {
    const name = user.displayName || (user.email ? user.email.split("@")[0] : "User");
    const isOwner = (user.email || "").toLowerCase() === OWNER_EMAIL.toLowerCase();
    const dashboardLink = isOwner ? "./owner/owner.html" : "./users.html";

    navUserArea.innerHTML = `
      <div class="nav-user-box">
        <span class="nav-user-name">${escapeHtml(name)}</span>
        <a href="${dashboardLink}" class="nav-user-btn">Dashboard</a>
        <button id="logoutNavBtn" class="nav-user-btn" type="button">Logout</button>
      </div>
    `;

    $("logoutNavBtn")?.addEventListener("click", async () => {
      logger.info("Logout requested from navbar", { uid: user.uid });
      teardownListeners();
      await signOut(auth);
      window.location.href = "login.html";
    });
  } else {
    navUserArea.innerHTML = `<a href="./login.html">Login</a>`;
  }
}

function teardownListeners() {
  if (unsubscribeClient) { unsubscribeClient(); unsubscribeClient = null; }
  if (unsubscribeMessages) { unsubscribeMessages(); unsubscribeMessages = null; }
}

function showAccessRemoved() {
  logger.warn("Rendering access-removed state");
  teardownListeners();

  document.body.innerHTML = `
    <main style="min-height:100vh;display:grid;place-items:center;padding:24px;background:#000;color:#fff;font-family:-apple-system,BlinkMacSystemFont,'SF Pro Display',Arial,sans-serif;">
      <div style="max-width:520px;width:100%;padding:32px;border-radius:24px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);text-align:left;">
        <p style="color:#86868b;font-size:12px;letter-spacing:2px;text-transform:uppercase;margin-bottom:12px;">TUSDIO</p>
        <h1 style="font-size:32px;font-weight:600;margin-bottom:12px;">Access Removed</h1>
        <p style="color:#c8c8c8;line-height:1.8;margin-bottom:20px;">
          Your client dashboard is no longer active. Please contact TUSDIO if you think this is a mistake.
        </p>
        <button id="logoutNow" style="padding:14px 18px;border-radius:999px;border:1px solid #fff;background:#fff;color:#000;cursor:pointer;font-weight:600;">
          Logout
        </button>
      </div>
    </main>
  `;

  $("logoutNow")?.addEventListener("click", async () => {
    await signOut(auth);
    window.location.href = "login.html";
  });
}

/* A brand-new sign-in whose client record doesn't exist yet. Unlike
   "Access Removed" this keeps the live listener running, so the dashboard
   appears by itself the moment TUSDIO activates the account. */
function showPending(user) {
  if ($("pendingOverlay")) return;
  const el = document.createElement("div");
  el.id = "pendingOverlay";
  el.style.cssText = "position:fixed;inset:0;z-index:3000;display:grid;place-items:center;padding:24px;background:#000;color:#fff;font-family:-apple-system,BlinkMacSystemFont,'SF Pro Display',Arial,sans-serif;";
  el.innerHTML = `
    <div style="max-width:520px;width:100%;padding:32px;border-radius:24px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);">
      <p style="color:#86868b;font-size:12px;letter-spacing:2px;text-transform:uppercase;margin-bottom:12px;">TUSDIO</p>
      <h1 style="font-size:30px;font-weight:600;margin-bottom:12px;">You're signed in</h1>
      <p style="color:#c8c8c8;line-height:1.8;margin-bottom:8px;">
        We've let TUSDIO know you've arrived (${escapeHtml(user.email || "your account")}).
        Your project dashboard will appear here automatically as soon as it's activated.
      </p>
      <p style="color:#86868b;font-size:13px;margin-bottom:20px;">You can leave this page open.</p>
      <button id="pendingLogout" style="padding:14px 18px;border-radius:999px;border:1px solid #fff;background:#fff;color:#000;cursor:pointer;font-weight:600;">Logout</button>
    </div>`;
  document.body.appendChild(el);
  $("pendingLogout")?.addEventListener("click", async () => {
    teardownListeners();
    await signOut(auth);
    window.location.href = "login.html";
  });
}

function hidePending() { $("pendingOverlay")?.remove(); }

/* ============================================================
   ACCOUNT REGISTRATION — makes every sign-in visible to the owner
   ------------------------------------------------------------
   1. Finds the right client document (uid-based or email-based).
   2. Writes users/{uid} so the owner panel's "Recent sign-ins" sees the
      login even if no client record exists yet.
   3. If no client record exists anywhere, tries to create clients/{uid}.
   4. Stamps lastLoginAt / lastLoginProvider on the client record.
   Every write is best-effort: Firestore rules may block some of them and
   that must never break the dashboard.
   ============================================================ */
async function resolveClientDocId(user) {
  try {
    if ((await getDoc(doc(db, "clients", user.uid))).exists()) return user.uid;
  } catch (e) { logger.warn("uid client lookup failed", { code: e?.code }); }

  const emailId = makeDocId(user.email);
  if (emailId && emailId !== user.uid) {
    try {
      if ((await getDoc(doc(db, "clients", emailId))).exists()) return emailId;
    } catch (e) { logger.trace("email client lookup failed", { code: e?.code }); }
  }
  return user.uid;
}

async function registerLogin(user) {
  const providerId = user.providerData?.[0]?.providerId || "password";
  const provider = providerId.replace(".com", "");
  const email = (user.email || "").trim().toLowerCase();

  try {
    await setDoc(doc(db, "users", user.uid), {
      uid: user.uid,
      email,
      displayName: user.displayName || "",
      photoURL: user.photoURL || "",
      provider,
      lastLoginAt: new Date().toISOString(),
      updatedAt: serverTimestamp()
    }, { merge: true });
  } catch (e) { logger.trace("users/{uid} write skipped", { code: e?.code }); }

  const ref = doc(db, "clients", clientDocId);
  let exists = false;
  try { exists = (await getDoc(ref)).exists(); } catch { /* ignore */ }

  if (!exists) {
    if (email === OWNER_EMAIL.toLowerCase()) return;
    try {
      const name = user.displayName || (email ? email.split("@")[0] : "Client");
      await setDoc(ref, {
        name, email,
        service: "", projectName: "", phase: "Discovery", status: "Not started",
        nextAction: "TUSDIO will reach out shortly", progress: 0, access: "active",
        loginType: provider === "google" ? "Google" : provider,
        createdByOwner: false, priority: false,
        planName: "", paymentStatus: "Pending", totalAmount: 0, paidAmount: 0,
        decisions: [], updates: [], tasks: [], files: [],
        notifications: [{ text: `Welcome to TUSDIO, ${name}! Your dashboard is ready.`, type: "message", createdAt: new Date().toISOString() }],
        lastLoginAt: new Date().toISOString(), lastLoginProvider: provider,
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
      });
      logger.info("Created client record for new sign-in", { id: clientDocId });
    } catch (e) { logger.warn("Could not create client record (rules?)", { code: e?.code }); }
    return;
  }

  try {
    await updateDoc(ref, { lastLoginAt: new Date().toISOString(), lastLoginProvider: provider });
  } catch (e) { logger.trace("lastLoginAt stamp skipped", { code: e?.code }); }
}

/* ============================================================
   TIMELINE
   ============================================================ */
function updateTimeline(phase) {
  const steps = {
    discovery: $("step-discovery"),
    strategy: $("step-strategy"),
    design: $("step-design"),
    revisions: $("step-revisions"),
    delivery: $("step-delivery")
  };
  Object.values(steps).forEach((step) => step?.classList.remove("done", "active"));

  const normalized = (phase || "").toLowerCase().trim();
  const order = ["discovery", "strategy", "design", "revisions", "delivery"];
  const aliases = { "design direction": "design", "final delivery": "delivery" };
  const key = aliases[normalized] || normalized;
  const index = order.indexOf(key);

  if (index === -1) {
    logger.trace("Timeline phase not recognised", { phase });
    return;
  }
  order.forEach((stepKey, i) => {
    if (i < index) steps[stepKey]?.classList.add("done");
    if (i === index) steps[stepKey]?.classList.add("active");
  });
}

/* ============================================================
   RENDER HELPERS
   ============================================================ */
function renderDeliverables(files) {
  if (!deliverablesGrid) return;
  deliverablesGrid.innerHTML = "";

  if (!Array.isArray(files) || files.length === 0) {
    deliverablesGrid.innerHTML = `
      <div class="file-card">
        <strong>No files yet</strong>
        <p>TUSDIO will add deliverables here once they are ready.</p>
      </div>`;
    return;
  }

  const fragment = document.createDocumentFragment();

  files.forEach((file) => {
    const rawTitle = String(file?.title || "Untitled File").trim();
    const rawNote = String(file?.note || "Click to open file").trim();
    const link = safeUrl(file?.link || file?.url || file?.href || file?.downloadUrl || "");

    if (!link) {
      logger.warn("Skipped a deliverable with no usable link", { title: rawTitle });
      return;
    }

    const card = document.createElement("a");
    card.className = "file-card file-card-link";
    card.href = link;
    card.target = "_blank";
    card.rel = "noopener noreferrer";

    const lowerLink = link.split("?")[0].toLowerCase();
    const isImage = /\.(png|jpe?g|gif|webp|svg|avif)$/i.test(lowerLink);

    card.innerHTML = `
      ${isImage ? `<div class="file-card-preview"><img src="${escapeAttr(link)}" alt="${escapeAttr(rawTitle)} preview" loading="lazy"></div>` : ""}
      <div class="file-card-top">
        <strong>${escapeHtml(rawTitle)}</strong>
        <span class="file-badge">${isImage ? "Preview" : "Open"}</span>
      </div>
      <p>${escapeHtml(rawNote)}</p>
      <span class="file-open-btn">Open File</span>
    `;

    const img = card.querySelector("img");
    if (img) img.addEventListener("error", () => img.closest(".file-card-preview")?.remove());

    fragment.appendChild(card);
  });

  deliverablesGrid.appendChild(fragment);

  if (deliverablesGrid.innerHTML.trim() === "") {
    deliverablesGrid.innerHTML = `
      <div class="file-card">
        <strong>No valid files found</strong>
        <p>Please check the file links from the owner panel.</p>
      </div>`;
  }
}

/* ------------------------------------------------------------
   NOTIFICATIONS  (bell drawer + feed panel) — NEWEST FIRST
   ------------------------------------------------------------ */
function toMillis(value) {
  if (value == null || value === "") return null;
  if (typeof value.toMillis === "function") return value.toMillis();
  if (typeof value.toDate === "function") return value.toDate().getTime();
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") {
    if (value > 1e11) return value;
    if (value > 1e9) return value * 1000;
    return null;
  }
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value.trim())) {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

function formatNotifTime(ms, rawTime) {
  if (ms) {
    return new Date(ms).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  }
  return rawTime ? String(rawTime) : "";
}

function normalizeNotifications(data) {
  const items = [];
  let order = 0;

  if (Array.isArray(data.updates)) {
    data.updates.forEach((u) => items.push({ text: String(u), time: "", ms: null, icon: "📌", order: order++ }));
  }

  if (Array.isArray(data.notifications)) {
    data.notifications.forEach((n) => {
      if (typeof n === "string") {
        items.push({ text: n, time: "", ms: null, icon: "🔔", order: order++ });
      } else if (n && typeof n === "object") {
        const ms = toMillis(n.createdAt) ?? toMillis(n.timestamp) ?? toMillis(n.time);
        items.push({
          text: n.text || "Update from TUSDIO",
          time: formatNotifTime(ms, n.time),
          ms,
          icon: n.icon || iconForType(n.type),
          order: order++
        });
      }
    });
  }

  const allHaveTime = items.length > 0 && items.every((i) => i.ms != null);
  items.sort((a, b) => {
    if (allHaveTime && a.ms !== b.ms) return b.ms - a.ms;
    return b.order - a.order;
  });
  return items;
}

function iconForType(type) {
  const map = { files: "📁", revision: "↻", invoice: "🧾", feedback: "💬", approval: "✓", message: "💬" };
  return map[type] || "🔔";
}

function notifStorageKey() { return currentUser ? `tusdio_seen_notifs_${currentUser.uid}` : null; }

function loadSeenNotifCount() {
  const key = notifStorageKey();
  const stored = key ? Number(storageGet(key)) : 0;
  seenNotifCount = Number.isFinite(stored) && stored > 0 ? stored : 0;
}

function saveSeenNotifCount() {
  const key = notifStorageKey();
  if (key) storageSet(key, String(seenNotifCount));
}

function isNotifDrawerOpen() { return !!notifDrawer?.classList.contains("is-open"); }

function markNotificationsSeen() {
  seenNotifCount = latestNotifCount;
  saveSeenNotifCount();
  if (notifBellDot) notifBellDot.hidden = true;
  if (notifBellBtn) notifBellBtn.setAttribute("aria-label", "Notifications");
}

function renderNotifications(data) {
  const items = normalizeNotifications(data);
  latestNotifCount = items.length;

  if (seenNotifCount > items.length) {
    seenNotifCount = items.length;
    saveSeenNotifCount();
  }
  const unseenCount = Math.max(0, items.length - seenNotifCount);

  const fillContainer = (container, emptyHtml, limit) => {
    if (!container) return;
    container.innerHTML = "";
    if (items.length === 0) { container.innerHTML = emptyHtml; return; }
    const fragment = document.createDocumentFragment();
    const list = limit ? items.slice(0, limit) : items;
    list.forEach((item, index) => fragment.appendChild(buildNotificationEl(item, index < unseenCount)));
    container.appendChild(fragment);
  };

  fillContainer(updatesFeed, `
    <div class="update-item">
      <span class="update-icon">👋</span>
      <div class="update-body">
        <strong>You're all caught up</strong>
        <p>New updates from TUSDIO will show up here.</p>
      </div>
    </div>`);
  fillContainer(notifDrawerBody, `<p class="chat-empty">No notifications yet.</p>`);

  if (notifBellDot) {
    if (isNotifDrawerOpen()) {
      markNotificationsSeen();
    } else {
      notifBellDot.hidden = unseenCount === 0;
      if (notifBellBtn) {
        notifBellBtn.setAttribute("aria-label", unseenCount > 0 ? `Notifications (${unseenCount} new)` : "Notifications");
      }
    }
  }
  return items.length;
}

function buildNotificationEl(item, isNew) {
  const div = document.createElement("div");
  div.className = `update-item${isNew ? " is-new" : ""}`;
  div.innerHTML = `
    <span class="update-icon">${escapeHtml(item.icon)}</span>
    <div class="update-body">
      <div class="update-title-row">
        <strong>${escapeHtml(item.text)}</strong>
        ${isNew ? `<span class="new-tag">New</span>` : ""}
      </div>
      <p>${item.time ? escapeHtml(item.time) : "Updated by TUSDIO in your current workflow."}</p>
    </div>
  `;
  return div;
}

/* ------------------------------------------------------------
   Client tasks
   ------------------------------------------------------------ */
function tasksStorageKey() { return currentUser ? `tusdio_checked_tasks_${currentUser.uid}` : null; }

function loadCheckedTasks() {
  checkedTasks = new Set();
  const key = tasksStorageKey();
  if (!key) return;
  try {
    const parsed = JSON.parse(storageGet(key) || "[]");
    if (Array.isArray(parsed)) checkedTasks = new Set(parsed.map(String));
  } catch { checkedTasks = new Set(); }
}

function saveCheckedTasks() {
  const key = tasksStorageKey();
  if (key) storageSet(key, JSON.stringify([...checkedTasks]));
}

function renderTasks(tasks) {
  if (!taskList) return;

  const signature = JSON.stringify(tasks);
  if (signature === lastTasksSignature) return;
  lastTasksSignature = signature;

  taskList.innerHTML = "";

  if (!tasks.length) {
    taskList.innerHTML = `
      <div class="update-item">
        <span class="update-icon">✨</span>
        <div class="update-body">
          <strong>Nothing needed right now</strong>
          <p>Tasks from TUSDIO will appear here.</p>
        </div>
      </div>`;
    return;
  }

  const fragment = document.createDocumentFragment();
  tasks.forEach((task) => {
    const text = String(task);
    const label = document.createElement("label");
    label.className = "task-item";
    label.innerHTML = `
      <input type="checkbox" ${checkedTasks.has(text) ? "checked" : ""} />
      <span>${escapeHtml(text)}</span>
    `;
    const checkbox = label.querySelector("input");
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) checkedTasks.add(text);
      else checkedTasks.delete(text);
      saveCheckedTasks();
    });
    fragment.appendChild(label);
  });
  taskList.appendChild(fragment);
}

/* ------------------------------------------------------------
   Decisions & Approvals log
   ------------------------------------------------------------ */
const DECISION_STATUS_META = {
  approved: { icon: "✓", label: "Approved", cls: "approved" },
  awaiting: { icon: "●", label: "Awaiting approval", cls: "awaiting" },
  upcoming: { icon: "○", label: "Upcoming", cls: "upcoming" }
};

function renderDecisions(decisions) {
  if (!decisionList) return;

  const list = Array.isArray(decisions) && decisions.length > 0
    ? decisions
    : [{ name: "No decisions logged yet", status: "upcoming" }];

  decisionList.innerHTML = "";
  const fragment = document.createDocumentFragment();

  list.forEach((d) => {
    const status = DECISION_STATUS_META[d?.status] ? d.status : "upcoming";
    const meta = DECISION_STATUS_META[status];
    const row = document.createElement("div");
    row.className = "decision-row";
    row.innerHTML = `
      <span class="decision-name">${escapeHtml(d?.name || "Untitled decision")}</span>
      <span class="decision-status ${meta.cls}">${meta.icon} ${meta.label}</span>
    `;
    fragment.appendChild(row);
  });
  decisionList.appendChild(fragment);
}

/* ------------------------------------------------------------
   Current Review — approval / feedback workflow
   ------------------------------------------------------------ */
const REVIEW_STATUS_META = {
  awaiting: { label: "Awaiting your review", cls: "is-awaiting" },
  approved: { label: "Approved", cls: "is-approved" },
  changes_requested: { label: "Changes requested", cls: "is-changes" }
};

function renderCurrentReview(review) {
  const normalizedReview = review || null;
  currentReviewState = normalizedReview;

  if (!reviewTitle || !reviewStatusPill || !reviewDesc || !reviewPreview) return;

  if (!normalizedReview || !normalizedReview.title) {
    reviewTitle.textContent = "Nothing to review";
    reviewDesc.textContent = "Nothing is waiting on your review right now. New concepts will appear here as soon as they're ready.";
    reviewStatusPill.textContent = "—";
    reviewStatusPill.className = "review-status-pill is-none";
    reviewPreview.innerHTML = `<span class="review-preview-empty">No preview yet</span>`;
    reviewPreview.dataset.previewKey = "";
    if (feedbackForm) feedbackForm.hidden = true;
    setReviewActionsEnabled(false);
    return;
  }

  reviewTitle.textContent = normalizedReview.title;
  reviewDesc.textContent =
    normalizedReview.description || normalizedReview.desc ||
    "Please review the latest direction and let us know what you think.";

  const status = normalizedReview.status && REVIEW_STATUS_META[normalizedReview.status]
    ? normalizedReview.status : "awaiting";
  const meta = REVIEW_STATUS_META[status];
  reviewStatusPill.textContent = meta.label;
  reviewStatusPill.className = `review-status-pill ${meta.cls}`;

  const previewUrl = safeUrl(normalizedReview.image || normalizedReview.preview || "");
  const previewKey = `${previewUrl}|${normalizedReview.title}`;

  if (reviewPreview.dataset.previewKey !== previewKey) {
    reviewPreview.dataset.previewKey = previewKey;

    if (previewUrl) {
      reviewPreview.innerHTML = `<img src="${escapeAttr(previewUrl)}" alt="${escapeAttr(normalizedReview.title)} preview" />`;
      reviewPreview.querySelector("img")?.addEventListener("error", () => {
        reviewPreview.innerHTML = `
          <span class="review-preview-empty">
            Preview could not be loaded.<br>
            <a href="${escapeAttr(previewUrl)}" target="_blank" rel="noopener noreferrer">Open preview</a>
          </span>`;
      }, { once: true });
    } else {
      reviewPreview.innerHTML = `<span class="review-preview-empty">No preview image attached</span>`;
    }
  }

  setReviewActionsEnabled(status === "awaiting");
}

function setReviewActionsEnabled(enabled) {
  [approveBtn, changesBtn, feedbackBtn].forEach((btn) => { if (btn) btn.disabled = !enabled; });
}

function setReviewStatusMsg(text, kind) {
  if (!reviewStatusMsg) return;
  reviewStatusMsg.textContent = text;
  reviewStatusMsg.classList.remove("is-success", "is-error");
  if (kind === "success") reviewStatusMsg.classList.add("is-success");
  if (kind === "error") reviewStatusMsg.classList.add("is-error");
}

/* Every notice to the owner carries both clientUid and clientDocId so the
   owner panel can match it to the right client record either way. */
function requestBase(user) {
  return {
    clientUid: user.uid,
    clientDocId: clientDocId || user.uid,
    clientName: user.displayName || userName?.textContent || "Client",
    clientEmail: user.email || ""
  };
}

async function updateReviewStatus(newStatus, actionLabel) {
  if (!currentUser) return;
  setReviewActionsEnabled(false);

  try {
    logger.info(`Client action: ${actionLabel}`, { uid: currentUser.uid, newStatus });
    await updateDoc(doc(db, "clients", clientDocId), { "currentReview.status": newStatus });

    await addDoc(collection(db, "client_requests"), {
      ...requestBase(currentUser),
      type: "Approval Action",
      subject: currentReviewState?.title || "Current review",
      message: actionLabel,
      status: "New",
      createdAt: new Date().toISOString()
    });

    setReviewStatusMsg(`${actionLabel} recorded.`, "success");
  } catch (error) {
    logger.error("Failed to update review status", { message: error?.message });
    setReviewStatusMsg("Something went wrong. Please try again.", "error");
    const stillAwaiting = !currentReviewState?.status || currentReviewState.status === "awaiting";
    setReviewActionsEnabled(stillAwaiting);
  }
}

approveBtn?.addEventListener("click", () => updateReviewStatus("approved", "Approved"));
changesBtn?.addEventListener("click", () => updateReviewStatus("changes_requested", "Requested changes"));

if (feedbackBtn && feedbackForm) {
  feedbackBtn.addEventListener("click", () => {
    feedbackForm.hidden = !feedbackForm.hidden;
    if (!feedbackForm.hidden) feedbackText?.focus();
  });
}

if (feedbackCancelBtn && feedbackForm) {
  feedbackCancelBtn.addEventListener("click", () => {
    feedbackForm.hidden = true;
    if (feedbackText) feedbackText.value = "";
  });
}

if (feedbackForm) {
  feedbackForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = feedbackText?.value.trim();
    if (!text || !currentUser) return;

    try {
      if (feedbackSendBtn) feedbackSendBtn.disabled = true;
      logger.info("Feedback submitted on current review", { uid: currentUser.uid });

      await addDoc(collection(db, "client_requests"), {
        ...requestBase(currentUser),
        type: "Feedback",
        subject: currentReviewState?.title || "Current review",
        message: text,
        status: "New",
        createdAt: new Date().toISOString()
      });

      try {
        await sendChatMessage(text, { fromFeedback: true });
      } catch (chatError) {
        logger.error("Feedback delivered, but chat mirror failed", { message: chatError?.message });
      }

      feedbackForm.hidden = true;
      feedbackText.value = "";
      setReviewStatusMsg("Feedback sent — thanks!", "success");
    } catch (error) {
      logger.error("Failed to send feedback", { message: error?.message });
      setReviewStatusMsg("Could not send feedback. Please try again.", "error");
    } finally {
      if (feedbackSendBtn) feedbackSendBtn.disabled = false;
    }
  });
}

/* ------------------------------------------------------------
   Notification drawer open/close
   ------------------------------------------------------------ */
function openNotifDrawer() {
  if (!notifDrawer || !notifOverlay) return;
  notifDrawer.classList.add("is-open");
  notifOverlay.classList.add("is-open");
  notifDrawer.setAttribute("aria-hidden", "false");
  markNotificationsSeen();
  notifCloseBtn?.focus();
}

function closeNotifDrawer() {
  if (!notifDrawer || !notifOverlay) return;
  notifDrawer.classList.remove("is-open");
  notifOverlay.classList.remove("is-open");
  notifDrawer.setAttribute("aria-hidden", "true");
  notifBellBtn?.focus();
}

notifBellBtn?.addEventListener("click", openNotifDrawer);
notifCloseBtn?.addEventListener("click", closeNotifDrawer);
notifOverlay?.addEventListener("click", closeNotifDrawer);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && isNotifDrawerOpen()) closeNotifDrawer();
});

/* ------------------------------------------------------------
   Payment pill + billing ring
   ------------------------------------------------------------ */
function setPaymentPill(status) {
  if (!paymentStatusDisplay) return;
  paymentStatusDisplay.classList.remove("pill-paid", "pill-pending", "pill-overdue");
  const normalized = (status || "").toLowerCase();

  if (normalized.includes("paid") && !normalized.includes("unpaid") && !normalized.includes("partially")) {
    paymentStatusDisplay.classList.add("pill-paid");
  } else if (normalized.includes("overdue") || normalized.includes("late")) {
    paymentStatusDisplay.classList.add("pill-overdue");
  } else {
    paymentStatusDisplay.classList.add("pill-pending");
  }
}

function renderBillingRing(percentPaid) {
  if (!billingRingCircle || !billingRingValue) return;
  const safe = Math.max(0, Math.min(percentPaid, 100));
  const offset = BILLING_RING_CIRCUMFERENCE * (1 - safe / 100);
  billingRingCircle.style.strokeDasharray = `${BILLING_RING_CIRCUMFERENCE}`;
  billingRingCircle.style.strokeDashoffset = `${offset}`;
  billingRingValue.textContent = `${Math.round(safe)}%`;
}

/* ------------------------------------------------------------
   INVOICES + PAYMENT HISTORY
   `clientInvoices` and `paymentHistory` are written onto the client
   document by owner-sync.js, which is how invoices created in the owner
   panel finally reach the client.
   ------------------------------------------------------------ */
function renderInvoices(data) {
  if (!invoiceList) return;
  const cur = String(data.currency || "INR").toUpperCase();
  const sym = currencySymbol(cur);
  const locale = cur === "INR" ? "en-IN" : "en-US";
  const list = Array.isArray(data.clientInvoices) ? data.clientInvoices : [];

  if (!list.length) {
    invoiceList.innerHTML = `<p class="invoice-empty">No invoices yet. When TUSDIO sends one, it will appear here.</p>`;
  } else {
    invoiceList.innerHTML = list.map((inv, idx) => {
      const status = String(inv.status || "Pending");
      const cls = status === "Paid" ? "pill-paid" : status === "Overdue" ? "pill-overdue" : "pill-pending";
      const payable = status === "Pending" || status === "Overdue";
      return `
        <div class="invoice-row">
          <div class="invoice-row-main">
            <strong>${escapeHtml(inv.number || "Invoice")}</strong>
            <span>${inv.dueDate ? "Due " + escapeHtml(inv.dueDate) : "No due date"}${inv.notes ? " · " + escapeHtml(inv.notes) : ""}</span>
          </div>
          <div class="invoice-row-side">
            <b>${sym}${(Number(inv.amount) || 0).toLocaleString(locale)}</b>
            <span class="status-pill ${cls}">${escapeHtml(status)}</span>
            ${payable ? `<button type="button" class="file-open-btn invoice-pay-btn" data-invoice-idx="${idx}">Pay</button>` : ""}
          </div>
        </div>`;
    }).join("");

    invoiceList.querySelectorAll("[data-invoice-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const inv = list[Number(btn.dataset.invoiceIdx)];
        if (inv) openPayModal({ amount: Number(inv.amount) || 0, id: inv.id || "", number: inv.number || "" });
      });
    });
  }

  if (paymentHistory) {
    const hist = Array.isArray(data.paymentHistory) ? [...data.paymentHistory].reverse() : [];
    paymentHistory.innerHTML = hist.length
      ? hist.slice(0, 20).map((p) => `
        <div class="invoice-row">
          <div class="invoice-row-main">
            <strong>${sym}${(Number(p.amount) || 0).toLocaleString(locale)} received</strong>
            <span>${escapeHtml(p.method || "")}${p.invoiceNumber ? " · " + escapeHtml(p.invoiceNumber) : ""}${p.reference ? " · Ref " + escapeHtml(p.reference) : ""}</span>
          </div>
          <div class="invoice-row-side"><span>${escapeHtml(p.date || "")}</span></div>
        </div>`).join("")
      : `<p class="invoice-empty">No payments recorded yet.</p>`;
  }
}

/* ============================================================
   MAIN RENDER
   ============================================================ */
function renderClientData(user, data, meta) {
  renderCount += 1;
  latestClientData = data;
  logger.trace(`Render #${renderCount}`, { fromCache: meta?.fromCache, uid: user.uid });

  const progress = Number(data.progress) || 0;
  const safeProgress = Math.max(0, Math.min(progress, 100));
  const tasks = Array.isArray(data.tasks) ? data.tasks : [];
  const files = Array.isArray(data.files) ? data.files : [];
  const totalAmount = Number(data.totalAmount) || 0;
  const paidAmount = Number(data.paidAmount) || 0;
  const dueAmount = Math.max(totalAmount - paidAmount, 0);
  const percentPaid = totalAmount > 0 ? (paidAmount / totalAmount) * 100 : 0;

  if (userName) userName.textContent = data.name || user.displayName || user.email || "Client";
  if (serviceName) serviceName.textContent = data.service || "Not selected yet";
  if (statusText) statusText.textContent = data.status || "Not started";
  if (overviewService) overviewService.textContent = data.service || "Not selected yet";
  if (overviewPhase) overviewPhase.textContent = data.phase || "Not set";

  if (progressValue) progressValue.textContent = `${safeProgress}%`;
  if (progressRingCircle) {
    const offset = PROGRESS_RING_CIRCUMFERENCE * (1 - safeProgress / 100);
    progressRingCircle.style.strokeDasharray = `${PROGRESS_RING_CIRCUMFERENCE}`;
    progressRingCircle.style.strokeDashoffset = `${offset}`;
  }

  if (projectName) projectName.textContent = data.projectName || "New Project";
  if (detailService) detailService.textContent = data.service || "Not selected yet";
  if (startDate) startDate.textContent = data.startDate || "Not set";
  if (estimatedDelivery) estimatedDelivery.textContent = data.estimatedDelivery || "Not set";
  if (revisionRound) revisionRound.textContent = data.revisionRound || "Not set";
  if (nextAction) {
    nextAction.textContent = data.nextAction || (tasks.length > 0 ? String(tasks[0]) : "No pending action");
  }

  if (planNameDisplay) planNameDisplay.textContent = data.planName || "Not assigned";
  if (paymentStatusDisplay) {
    paymentStatusDisplay.textContent = data.paymentStatus || "Pending";
    setPaymentPill(data.paymentStatus);
  }

  const sym = currencySymbol(data.currency);
  const locale = String(data.currency || "INR").toUpperCase() === "INR" ? "en-IN" : "en-US";
  if (totalAmountDisplay) totalAmountDisplay.textContent = `${sym}${totalAmount.toLocaleString(locale)}`;
  if (paidAmountDisplay) paidAmountDisplay.textContent = `${sym}${paidAmount.toLocaleString(locale)}`;
  if (dueAmountDisplay) dueAmountDisplay.textContent = `${sym}${dueAmount.toLocaleString(locale)}`;

  if (nextPaymentDue) {
    nextPaymentDue.textContent = dueAmount > 0 ? (data.nextPaymentDue || "Not scheduled") : "Fully paid";
  }
  renderBillingRing(percentPaid);

  if (invoiceDownloadBtn) {
    const invoiceUrl = safeUrl(data.invoiceLink);
    if (invoiceUrl) {
      invoiceDownloadBtn.href = invoiceUrl;
      invoiceDownloadBtn.textContent = "Download Invoice";
      invoiceDownloadBtn.style.pointerEvents = "auto";
      invoiceDownloadBtn.style.opacity = "1";
      invoiceDownloadBtn.removeAttribute("aria-disabled");
      invoiceDownloadBtn.removeAttribute("tabindex");
    } else {
      invoiceDownloadBtn.href = "#";
      invoiceDownloadBtn.textContent = "Invoice Not Available";
      invoiceDownloadBtn.style.pointerEvents = "none";
      invoiceDownloadBtn.style.opacity = "0.5";
      invoiceDownloadBtn.setAttribute("aria-disabled", "true");
      invoiceDownloadBtn.setAttribute("tabindex", "-1");
    }
  }

  renderInvoices(data);
  renderNotifications(data);
  renderTasks(tasks);
  renderDeliverables(files);
  renderDecisions(data.decisions);
  renderCurrentReview(data.currentReview || data.review || null);
  updateTimeline(data.phase);
  renderSatisfaction(data.satisfaction);
  updatePayButton();
}

/* ============================================================
   SATISFACTION RATING
   ============================================================ */
function renderSatisfaction(rating) {
  if (!starRow) return;
  const value = Number(rating) || 0;
  [...starRow.querySelectorAll(".star-btn")].forEach((btn) => {
    btn.classList.toggle("is-filled", Number(btn.dataset.value) <= value);
  });
  if (value > 0 && satisfactionMsg) {
    satisfactionMsg.textContent = `You rated this project ${value} out of 5. Thanks for the feedback!`;
  }
}

if (starRow) {
  starRow.addEventListener("click", async (e) => {
    const btn = e.target.closest(".star-btn");
    if (!btn || !currentUser) return;

    const value = Number(btn.dataset.value);
    logger.info("Satisfaction rating submitted", { uid: currentUser.uid, value });

    try {
      await updateDoc(doc(db, "clients", clientDocId), { satisfaction: value });

      await addDoc(collection(db, "client_requests"), {
        ...requestBase(currentUser),
        type: "Satisfaction Rating",
        subject: "Project satisfaction rating",
        message: `Client rated the project ${value}/5.`,
        rating: value,
        status: "New",
        createdAt: new Date().toISOString()
      });

      if (satisfactionMsg) satisfactionMsg.textContent = `You rated this project ${value} out of 5. Thanks for the feedback!`;
    } catch (error) {
      logger.error("Failed to save satisfaction rating", { message: error?.message });
      if (satisfactionMsg) satisfactionMsg.textContent = "Could not save your rating. Please try again.";
    }
  });
}

/* ============================================================
   MESSAGES / CHAT  (clients/{clientDocId}/messages)
   ============================================================ */
function setChatStatus(text, kind) {
  if (!chatStatusMsg) return;
  chatStatusMsg.textContent = text;
  chatStatusMsg.classList.remove("is-success", "is-error");
  if (kind === "success") chatStatusMsg.classList.add("is-success");
  if (kind === "error") chatStatusMsg.classList.add("is-error");
}

function friendlyFirestoreError(error) {
  const code = error?.code || "";
  if (code.includes("permission-denied")) return "Messages are blocked by permissions. Please contact TUSDIO to enable chat access.";
  if (code.includes("failed-precondition")) return "Messages need a one-time setup on our end. Please try again shortly.";
  if (code.includes("unavailable") || code.includes("deadline-exceeded")) return "Couldn't reach the server. Check your connection and try again.";
  return "Something went wrong loading messages. Please refresh the page.";
}

function readMessage(docSnap) { return docSnap.data({ serverTimestamps: "estimate" }); }

function messageMillis(value) {
  if (!value) return 0;
  if (typeof value?.toMillis === "function") return value.toMillis();
  if (typeof value?.toDate === "function") return value.toDate().getTime();
  const n = new Date(value).getTime();
  return Number.isNaN(n) ? 0 : n;
}

function renderChatMessages(docs) {
  if (!chatThread) return;
  messageRenderCount += 1;
  logger.trace(`Chat render #${messageRenderCount}`, { count: docs.length });

  if (docs.length === 0) {
    chatThread.innerHTML = `<p class="chat-empty" id="chatEmpty">No messages yet — start the conversation below.</p>`;
    return;
  }

  chatThread.innerHTML = "";
  const fragment = document.createDocumentFragment();

  docs.forEach((docSnap) => {
    const m = readMessage(docSnap);
    const senderValue = (m.sender ?? m.role ?? m.from ?? m.author ?? "").toString().toLowerCase();
    const isClient = senderValue === "client" || senderValue === "user";

    const bubble = document.createElement("div");
    bubble.className = `chat-bubble ${isClient ? "from-client" : "from-tusdio"}`;

    let timeLabel = "";
    const created = m.createdAt;
    if (created?.toDate) {
      timeLabel = created.toDate().toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
    }

    bubble.innerHTML = `
      ${escapeHtml(m.text || "")}
      <span class="chat-meta">${isClient ? "You" : "TUSDIO"}${timeLabel ? " · " + escapeHtml(timeLabel) : ""}</span>
    `;
    fragment.appendChild(bubble);
  });

  chatThread.appendChild(fragment);
  chatThread.scrollTop = chatThread.scrollHeight;
}

function listenToMessages(docId) {
  if (unsubscribeMessages) unsubscribeMessages();

  unsubscribeMessages = onSnapshot(
    collection(db, "clients", docId, "messages"),
    (snap) => {
      chatListenerAttempts = 0;
      setChatStatus("", "");
      const docs = snap.docs.slice()
        .sort((a, b) => messageMillis(readMessage(a).createdAt) - messageMillis(readMessage(b).createdAt));
      renderChatMessages(docs);
    },
    (error) => {
      logger.error("Messages listener error", { message: error?.message, code: error?.code });
      setChatStatus(friendlyFirestoreError(error), "error");
      unsubscribeMessages = null;

      if (error?.code !== "permission-denied" && chatListenerAttempts < 3) {
        chatListenerAttempts += 1;
        setTimeout(() => {
          if (clientDocId === docId && !unsubscribeMessages) listenToMessages(docId);
        }, chatListenerAttempts * 2000);
      }
    }
  );
}

async function sendChatMessage(text, opts = {}) {
  if (!currentUser || !text) return;
  await addDoc(collection(db, "clients", clientDocId, "messages"), {
    clientUid: currentUser.uid,
    sender: "client",
    text,
    createdAt: serverTimestamp(),
    viaFeedback: !!opts.fromFeedback
  });
}

if (chatForm) {
  chatForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = chatInput?.value.trim();

    if (!currentUser) { setChatStatus("Please log in first.", "error"); return; }
    if (!text) return;

    try {
      if (chatSendBtn) chatSendBtn.disabled = true;
      if (chatInput) chatInput.disabled = true;
      setChatStatus("Sending…", "");
      await sendChatMessage(text);
      chatInput.value = "";
      setChatStatus("", "");
    } catch (error) {
      logger.error("Failed to send chat message", { message: error?.message, code: error?.code });
      setChatStatus(friendlyFirestoreError(error), "error");
    } finally {
      if (chatSendBtn) chatSendBtn.disabled = false;
      if (chatInput) chatInput.disabled = false;
      chatInput?.focus();
    }
  });
}

/* ============================================================
   PAYMENTS — UPI (INR clients) / PayPal (international clients)
   ------------------------------------------------------------
   - "Pay Now" pays the next invoice (payAmount, set by owner-sync) or the
     full remaining balance.
   - Each invoice row also has its own "Pay" button for that exact amount.
   - "I've paid" sends a "Payment Sent" notice (with the invoice id) to the
     owner panel, which has a one-click "Confirm received" button.
   ============================================================ */
const payNowBtn = $("payNowBtn");
const payModal = $("payModal");
const payCloseBtn = $("payCloseBtn");
const payAmountText = $("payAmountText");
const payNoteText = $("payNoteText");
const payPaneUpiMobile = $("payPaneUpiMobile");
const payPaneUpiDesktop = $("payPaneUpiDesktop");
const payPanePaypal = $("payPanePaypal");
const upiOpenBtn = $("upiOpenBtn");
const payQr = $("payQr");
const payUpiId = $("payUpiId");
const copyUpiBtn = $("copyUpiBtn");
const paypalBtn = $("paypalBtn");
const paidForm = $("paidForm");
const paidRef = $("paidRef");
const paidSubmitBtn = $("paidSubmitBtn");
const paidMsg = $("paidMsg");

const CURRENCY_SYMBOLS = { INR: "₹", USD: "$", EUR: "€", GBP: "£", AUD: "A$", CAD: "C$" };

const IS_PHONE =
  /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

function currencySymbol(code) {
  const c = String(code || "INR").toUpperCase();
  return CURRENCY_SYMBOLS[c] || `${c} `;
}

function getPaymentDetails(data, override) {
  const total = Number(data?.totalAmount) || 0;
  const paid = Number(data?.paidAmount) || 0;
  const due = Math.max(total - paid, 0);
  const requested = Number(data?.payAmount) || 0;

  let amount;
  if (override && override.amount > 0) amount = override.amount;
  else amount = requested > 0 ? Math.min(requested, due) : due;
  amount = Math.round(amount * 100) / 100;

  const currency = String(data?.currency || "INR").toUpperCase();
  return {
    amount,
    currency,
    symbol: currencySymbol(currency),
    project: String(data?.projectName || "Project").trim(),
    isInr: currency === "INR",
    invoiceId: override?.id || "",
    invoiceNumber: override?.number || ""
  };
}

function formatMoney(p) {
  return `${p.symbol}${p.amount.toLocaleString(p.isInr ? "en-IN" : "en-US")}`;
}

function buildUpiLink(p) {
  const note = `TUSDIO ${p.invoiceNumber || p.project}`.slice(0, 40);
  return (
    `upi://pay?pa=${PAYMENT_CONFIG.upiId}` +
    `&pn=${encodeURIComponent(PAYMENT_CONFIG.payeeName)}` +
    `&am=${p.amount.toFixed(2)}` +
    `&cu=INR` +
    `&tn=${encodeURIComponent(note)}`
  );
}

function setPaidMsg(text, kind) {
  if (!paidMsg) return;
  paidMsg.textContent = text;
  paidMsg.classList.remove("is-success", "is-error");
  if (kind === "success") paidMsg.classList.add("is-success");
  if (kind === "error") paidMsg.classList.add("is-error");
}

function updatePayButton() {
  if (!payNowBtn) return;
  const p = getPaymentDetails(latestClientData, null);

  if (p.amount > 0) {
    payNowBtn.hidden = false;
    payNowBtn.textContent = `Pay ${formatMoney(p)}`;
  } else {
    payNowBtn.hidden = true;
  }

  if (payModal?.classList.contains("is-open")) {
    const live = getPaymentDetails(latestClientData, payOverride);
    if (live.amount > 0) renderPaymentModal();
    else closePayModal();
  }
}

function renderPaymentModal() {
  const p = getPaymentDetails(latestClientData, payOverride);
  currentPayment = p;

  payAmountText.textContent = formatMoney(p);
  payNoteText.textContent = p.invoiceNumber ? `${p.invoiceNumber} · ${p.project}` : p.project;
  [payPaneUpiMobile, payPaneUpiDesktop, payPanePaypal].forEach((el) => { if (el) el.hidden = true; });

  if (p.isInr) {
    const link = buildUpiLink(p);
    payUpiId.hidden = false;
    payUpiId.textContent = `UPI ID: ${PAYMENT_CONFIG.upiId}`;
    if (copyUpiBtn) copyUpiBtn.hidden = false;

    if (IS_PHONE) {
      upiOpenBtn.href = link;
      payPaneUpiMobile.hidden = false;
    } else {
      payPaneUpiDesktop.hidden = false;
      payQr.innerHTML = "";
      if (typeof QRCode !== "undefined") {
        new QRCode(payQr, { text: link, width: 200, height: 200, correctLevel: QRCode.CorrectLevel.M });
      } else {
        payQr.textContent = "QR unavailable. Pay to the UPI ID below.";
      }
    }
  } else {
    payUpiId.hidden = true;
    if (copyUpiBtn) copyUpiBtn.hidden = true;
    paypalBtn.href =
      `https://www.paypal.me/${encodeURIComponent(PAYMENT_CONFIG.paypalUser)}/` +
      `${p.amount.toFixed(2)}${p.currency}`;
    payPanePaypal.hidden = false;
  }
}

function openPayModal(override) {
  if (!payModal || !latestClientData) return;
  // payNowBtn passes a click event — only accept a real invoice object
  payOverride = override && typeof override.amount === "number" ? override : null;
  renderPaymentModal();
  setPaidMsg("", "");
  payModal.classList.add("is-open");
  payModal.setAttribute("aria-hidden", "false");
}

function closePayModal() {
  if (!payModal) return;
  payModal.classList.remove("is-open");
  payModal.setAttribute("aria-hidden", "true");
  payOverride = null;
}

payNowBtn?.addEventListener("click", () => openPayModal(null));
payCloseBtn?.addEventListener("click", closePayModal);
payModal?.addEventListener("click", (e) => { if (e.target === payModal) closePayModal(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closePayModal(); });

copyUpiBtn?.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(PAYMENT_CONFIG.upiId);
    copyUpiBtn.textContent = "UPI ID copied ✓";
    setTimeout(() => { copyUpiBtn.textContent = "Copy UPI ID"; }, 2000);
  } catch {
    setPaidMsg(`UPI ID: ${PAYMENT_CONFIG.upiId}`, "");
  }
});

paidForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const user = auth.currentUser;
  const reference = paidRef?.value.trim();
  if (!user || !reference || !currentPayment) return;

  const method = currentPayment.isInr ? "UPI" : "PayPal";

  try {
    if (paidSubmitBtn) paidSubmitBtn.disabled = true;
    setPaidMsg("Sending…", "");

    await addDoc(collection(db, "client_requests"), {
      ...requestBase(user),
      type: "Payment Sent",
      subject: `Payment of ${formatMoney(currentPayment)}${currentPayment.invoiceNumber ? ` (${currentPayment.invoiceNumber})` : ""}`,
      message: `Client says they paid ${formatMoney(currentPayment)} via ${method}. Reference: ${reference}`,
      amount: currentPayment.amount,
      currency: currentPayment.currency,
      method,
      reference,
      invoiceId: currentPayment.invoiceId,
      invoiceNumber: currentPayment.invoiceNumber,
      status: "New",
      createdAt: new Date().toISOString()
    });

    logger.info("Payment confirmation sent", { uid: user.uid, method, reference });
    paidForm.reset();
    setPaidMsg("Thanks! We'll confirm your payment shortly.", "success");
  } catch (error) {
    logger.error("Failed to send payment confirmation", { message: error?.message });
    setPaidMsg("Could not send. Please try again.", "error");
  } finally {
    if (paidSubmitBtn) paidSubmitBtn.disabled = false;
  }
});

/* ============================================================
   AUTH + REALTIME LISTENER
   ============================================================ */
onAuthStateChanged(auth, async (user) => {
  updateNavbarUserState(user);
  currentUser = user;

  if (!user) {
    logger.info("No authenticated user, redirecting to login");
    window.location.href = "login.html";
    return;
  }

  logger.info("User authenticated", { uid: user.uid, email: user.email });

  teardownListeners();
  chatListenerAttempts = 0;
  lastDataSignature = "";
  lastTasksSignature = null;

  loadSeenNotifCount();
  loadCheckedTasks();
  setSyncState("connecting");

  clientDocId = await resolveClientDocId(user);
  logger.info("Client document resolved", { clientDocId });
  await registerLogin(user);

  unsubscribeClient = onSnapshot(
    doc(db, "clients", clientDocId),
    { includeMetadataChanges: true },
    (clientSnap) => {
      if (!clientSnap.exists()) {
        if (clientSnap.metadata.fromCache) { setSyncState("cached"); return; }
        logger.warn("Client document does not exist yet", { id: clientDocId });
        showPending(user);
        setSyncState("live");
        return;
      }

      hidePending();
      const data = clientSnap.data();

      if (data.access === "disabled") {
        logger.warn("Client access disabled by owner", { uid: user.uid });
        showAccessRemoved();
        return;
      }

      const fromCache = clientSnap.metadata.fromCache;
      const signature = JSON.stringify(data);

      if (signature !== lastDataSignature) {
        lastDataSignature = signature;
        renderClientData(user, data, { fromCache });
      }

      setSyncState(fromCache ? "cached" : "live");
      if (!fromCache) markSynced();
    },
    (error) => {
      logger.error("Realtime listener error", { message: error?.message, code: error?.code });
      if (error?.code === "permission-denied") { showAccessRemoved(); return; }
      setSyncState("offline", error?.code);
    }
  );

  listenToMessages(clientDocId);
});

/* ============================================================
   LOGOUT
   ============================================================ */
logoutBtn?.addEventListener("click", async () => {
  logger.info("Logout requested from dashboard");
  teardownListeners();
  await signOut(auth);
  window.location.href = "login.html";
});

/* ============================================================
   REQUEST FORM
   ============================================================ */
function setRequestStatus(text, kind) {
  if (!requestStatusMsg) return;
  requestStatusMsg.textContent = text;
  requestStatusMsg.classList.remove("is-success", "is-error");
  if (kind === "success") requestStatusMsg.classList.add("is-success");
  if (kind === "error") requestStatusMsg.classList.add("is-error");
}

requestForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const user = auth.currentUser;
  if (!user) { setRequestStatus("Please log in first.", "error"); return; }

  const type = requestType?.value || "";
  const subject = requestSubject?.value.trim() || "";
  const message = requestMessage?.value.trim() || "";

  if (!type || !subject || !message) { setRequestStatus("Please fill all fields.", "error"); return; }

  try {
    setRequestStatus("Sending request…", "");
    if (requestSubmitBtn) requestSubmitBtn.disabled = true;

    await addDoc(collection(db, "client_requests"), {
      ...requestBase(user),
      type, subject, message,
      status: "New",
      createdAt: new Date().toISOString()
    });

    logger.info("Client request submitted", { uid: user.uid, type, subject });
    requestForm.reset();
    setRequestStatus("Request sent successfully.", "success");
  } catch (error) {
    logger.error("Failed to submit client request", { message: error?.message });
    setRequestStatus("Failed to send request. Please try again.", "error");
  } finally {
    if (requestSubmitBtn) requestSubmitBtn.disabled = false;
  }
});

/* ============================================================
   LINK GOOGLE LOGIN
   ============================================================ */
linkGoogleBtn?.addEventListener("click", async () => {
  const user = auth.currentUser;
  if (!user) { if (linkMessage) linkMessage.textContent = "Please log in first."; return; }

  try {
    linkGoogleBtn.disabled = true;
    if (linkMessage) linkMessage.textContent = "Opening Google sign-in…";
    await linkWithPopup(user, new GoogleAuthProvider());
    logger.info("Google login linked", { uid: user.uid });
    if (linkMessage) linkMessage.textContent = "Google account linked successfully.";
  } catch (error) {
    logger.error("Failed to link Google login", { code: error?.code, message: error?.message });
    if (linkMessage) {
      linkMessage.textContent =
        error?.code === "auth/credential-already-in-use" ? "This Google account is already linked to another user."
        : error?.code === "auth/popup-closed-by-user" ? "Sign-in was cancelled."
        : "Could not link Google account. Please try again.";
    }
  } finally {
    linkGoogleBtn.disabled = false;
  }
});
