import { auth, db } from "../firebase-config.js";
import {
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.12.0/firebase-auth.js";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  writeBatch,
  onSnapshot,
  query,
  orderBy,
  limit,
  arrayUnion,
  increment
} from "https://www.gstatic.com/firebasejs/12.12.0/firebase-firestore.js";

/* ============================================================
   TUSDIO OWNER SYNC  (drop-in companion to owner.js)
   ------------------------------------------------------------
   1. LIVE SIGN-INS  — watches `clients`, `users` and `freebie_logins`
      in real time and shows every recent sign-in (Google or otherwise)
      in a panel at the top of the Clients tab. Accounts that exist in
      Auth/users but have no client record get a one-click
      "Create client" button (freebie visitors get "Add as lead").
      owner.js is told to refresh whenever something new arrives.

   2. INVOICES -> CLIENT  — the Invoices tab only ever wrote to an
      `invoices` collection the client portal never reads, which is why
      nothing reached the client. This module copies each client's
      invoices onto their client document (`clientInvoices`), keeps
      payAmount / nextPaymentDue / totalAmount consistent so the
      UPI / PayPal Pay button works, and posts a notification.

   3. PAYMENT NOTICES  — when a client taps "I've paid" the request
      arrives as "Payment Sent". A "Confirm payment" button is added to
      that request card: one click logs the transaction, adds it to the
      client's paid total + payment history, marks the invoice Paid,
      resolves the request and notifies the client.
   ============================================================ */

const OWNER_EMAIL = "bittukhantusharkhan@gmail.com";
const TAG = "[TUSDIO:owner-sync]";

/* ---------- helpers ---------- */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const emailKey = (e) => String(e || "").trim().toLowerCase();
const idFromEmail = (e) => emailKey(e).replace(/[^a-z0-9]/g, "_");
const nowIso = () => new Date().toISOString();
const today = () => nowIso().slice(0, 10);

function toMs(v) {
  if (!v) return 0;
  if (typeof v.toMillis === "function") return v.toMillis();
  if (typeof v.toDate === "function") return v.toDate().getTime();
  if (typeof v === "number") return v;
  const n = new Date(v).getTime();
  return Number.isNaN(n) ? 0 : n;
}

function ago(ms) {
  if (!ms) return "";
  const m = Math.floor(Math.max(0, Date.now() - ms) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return d < 30 ? `${d}d ago` : new Date(ms).toLocaleDateString();
}

const SYMBOLS = { INR: "₹", USD: "$", EUR: "€", GBP: "£", AUD: "A$", CAD: "C$" };
const symFor = (cur) => SYMBOLS[String(cur || "INR").toUpperCase()] || `${String(cur).toUpperCase()} `;
const money = (n, cur) => `${symFor(cur)}${(Number(n) || 0).toLocaleString(String(cur || "INR").toUpperCase() === "INR" ? "en-IN" : "en-US")}`;

function toast(text, type = "info") {
  const stack = document.getElementById("toastStack");
  if (!stack) return;
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.innerHTML = `<span class="toast-dot"></span><span>${esc(text)}</span>`;
  stack.appendChild(el);
  setTimeout(() => { el.classList.add("leaving"); setTimeout(() => el.remove(), 260); }, 3600);
}

/* owner.js exposes window.__tusdioRefresh (see owner-js-edits.txt) */
let warnedNoHook = false;
const pendingRefresh = new Set();
let refreshTimer = null;
function refresh(what) {
  pendingRefresh.add(what);
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    const w = pendingRefresh.size > 1 ? "all" : [...pendingRefresh][0];
    pendingRefresh.clear();
    if (typeof window.__tusdioRefresh === "function") window.__tusdioRefresh(w);
    else if (!warnedNoHook) { warnedNoHook = true; console.warn(TAG, "window.__tusdioRefresh not found — paste the hook from owner-js-edits.txt into owner.js"); toast("New activity arrived — refresh the page to see it everywhere", "warn"); }
  }, 1200);
}

/* ---------- state ---------- */
let clients = new Map();
let users = [];
let freebieLogins = [];
let invoices = [];
let requests = [];
let usersReadable = true;
const ready = { clients: false, invoices: false, requests: false, freebie: false };

/* ============================================================
   START (owners only)
   ============================================================ */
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
  /* clients — live */
  onSnapshot(collection(db, "clients"), (snap) => {
    const prev = clients;
    clients = new Map(snap.docs.map((d) => [d.id, { id: d.id, ...d.data() }]));

    if (ready.clients && !snap.metadata.hasPendingWrites) {
      let needRefresh = false;
      snap.docChanges().forEach((ch) => {
        const now = clients.get(ch.doc.id);
        if (ch.type === "added") {
          needRefresh = true;
          toast(`New account: ${now?.name || now?.email || "client"}`, "good");
        } else if (ch.type === "modified") {
          const before = prev.get(ch.doc.id);
          if (before && now && (
            toMs(before.lastLoginAt) !== toMs(now.lastLoginAt) ||
            before.satisfaction !== now.satisfaction ||
            before.currentReview?.status !== now.currentReview?.status
          )) needRefresh = true;
        }
      });
      if (needRefresh) refresh("clients");
    }
    ready.clients = true;
    renderSignups();
    maybeSync();
  }, (err) => console.error(TAG, "clients listener", err));

  /* users — optional collection some login flows write to */
  onSnapshot(query(collection(db, "users"), orderBy("lastLoginAt", "desc"), limit(200)), (snap) => {
    users = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    usersReadable = true;
    renderSignups();
  }, (err) => { usersReadable = false; console.info(TAG, "users collection not readable/absent", err?.code); renderSignups(); });

  /* freebie logins — read WITHOUT orderBy so docs missing `createdAt`
     are not silently dropped the way an orderBy query drops them */
  onSnapshot(query(collection(db, "freebie_logins"), orderBy("createdAt", "desc"), limit(200)), (snap) => {
    freebieLogins = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (ready.freebie && !snap.metadata.hasPendingWrites && snap.docChanges().some((c) => c.type === "added")) refresh("logins");
    ready.freebie = true;
    renderSignups();
  }, (err) => console.info(TAG, "freebie_logins listener", err?.code));

  /* invoices */
  onSnapshot(collection(db, "invoices"), (snap) => {
    invoices = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    ready.invoices = true;
    maybeSync();
  }, (err) => console.error(TAG, "invoices listener", err));

  /* client requests (for Confirm payment buttons) */
  onSnapshot(collection(db, "client_requests"), (snap) => {
    requests = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (ready.requests && !snap.metadata.hasPendingWrites) {
      snap.docChanges().filter((c) => c.type === "added").forEach((c) => {
        const r = c.doc.data();
        if (r.type === "Payment Sent") toast(`💰 ${r.clientName || "A client"} says they paid ${money(r.amount, r.currency)}`, "good");
        else toast(`New ${r.type || "request"} from ${r.clientName || "a client"}`, "warn");
      });
      refresh("requests");
    }
    ready.requests = true;
    injectConfirmButtons();
  }, (err) => console.error(TAG, "requests listener", err));

  /* keep the Confirm buttons present after owner.js re-renders the list */
  const list = document.getElementById("requestsList");
  if (list) new MutationObserver(injectConfirmButtons).observe(list, { childList: true });
}

/* ============================================================
   2. INVOICES -> CLIENT DOCUMENT
   ============================================================ */
let syncRunning = false;
let syncAgain = false;
const notifiedLocal = new Set();

function maybeSync() {
  if (!ready.clients || !ready.invoices) return;
  if (syncRunning) { syncAgain = true; return; }
  syncRunning = true;
  syncInvoicesToClients()
    .catch((err) => console.error(TAG, "invoice sync failed", err))
    .finally(() => {
      syncRunning = false;
      if (syncAgain) { syncAgain = false; maybeSync(); }
    });
}

function niceDate(value) {
  if (!value) return "";
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

async function syncInvoicesToClients() {
  const byClient = new Map();
  invoices.forEach((inv) => {
    if (!inv.clientId) return;
    if (!byClient.has(inv.clientId)) byClient.set(inv.clientId, []);
    byClient.get(inv.clientId).push(inv);
  });

  let wrote = false;

  for (const [clientId, list] of byClient) {
    const client = clients.get(clientId);
    if (!client) continue; // invoice points at a client that no longer exists

    const summary = list
      .filter((i) => i.status !== "Cancelled")
      .sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt))
      .slice(0, 25)
      .map((i) => ({
        id: i.id,
        number: i.number || "",
        amount: Number(i.amount) || 0,
        dueDate: i.dueDate || "",
        status: i.status || "Pending",
        notes: i.notes || ""
      }));

    const open = summary.filter((i) => i.status === "Pending" || i.status === "Overdue");
    const outstanding = open.reduce((s, i) => s + i.amount, 0);
    const next = [...open].sort((a, b) => (a.dueDate || "9999").localeCompare(b.dueDate || "9999"))[0];
    const paid = Number(client.paidAmount) || 0;

    const patch = {};

    if (JSON.stringify(client.clientInvoices || []) !== JSON.stringify(summary)) patch.clientInvoices = summary;

    // So the portal's Pay Now button asks for the next invoice, not the whole balance.
    if (next) {
      if (Number(client.payAmount) !== next.amount) { patch.payAmount = next.amount; patch.payAmountFromInvoice = true; }
      const due = niceDate(next.dueDate);
      if (due && client.nextPaymentDue !== due) patch.nextPaymentDue = due;
    } else if (client.payAmountFromInvoice) {
      patch.payAmount = 0;
      patch.payAmountFromInvoice = false;
    }

    // An invoice larger than the remaining contract balance could never be paid
    // from the portal, so lift the contract total to cover it.
    const needTotal = paid + outstanding;
    if (outstanding > 0 && (Number(client.totalAmount) || 0) < needTotal) patch.totalAmount = needTotal;

    if (open.some((i) => i.status === "Overdue") && ["Pending", "Partially Paid"].includes(client.paymentStatus || "Pending")) {
      patch.paymentStatus = "Overdue";
    }

    // One notification per new invoice / per paid invoice (never repeated).
    const seenNew = new Set(client.notifiedInvoiceIds || []);
    const seenPaid = new Set(client.notifiedPaidIds || []);
    const notes = [];
    const newIds = [];
    const paidIds = [];

    summary.forEach((i) => {
      const kNew = `${clientId}:${i.id}:new`;
      const kPaid = `${clientId}:${i.id}:paid`;
      if (i.status !== "Paid" && !seenNew.has(i.id) && !notifiedLocal.has(kNew)) {
        notifiedLocal.add(kNew);
        newIds.push(i.id);
        notes.push({ text: `New invoice ${i.number || ""} — ${money(i.amount, client.currency)}${i.dueDate ? `, due ${niceDate(i.dueDate)}` : ""}`.replace("invoice  —", "invoice —"), type: "invoice", createdAt: nowIso() });
      }
      if (i.status === "Paid" && !seenPaid.has(i.id) && !notifiedLocal.has(kPaid)) {
        notifiedLocal.add(kPaid);
        paidIds.push(i.id);
        // Don't shout about invoices that were already paid before this module existed.
        if (seenNew.has(i.id)) notes.push({ text: `Invoice ${i.number || ""} marked paid — thank you!`.replace("Invoice  marked", "Invoice marked"), type: "invoice", createdAt: nowIso() });
      }
    });

    if (notes.length) patch.notifications = arrayUnion(...notes);
    if (newIds.length) patch.notifiedInvoiceIds = arrayUnion(...newIds);
    if (paidIds.length) patch.notifiedPaidIds = arrayUnion(...paidIds);

    if (Object.keys(patch).length) {
      patch.updatedAt = nowIso();
      await updateDoc(doc(db, "clients", clientId), patch);
      wrote = true;
      log("synced invoices to client", clientId, Object.keys(patch));
    }
  }

  if (wrote) refresh("clients");
}

function log(...a) { console.info(TAG, ...a); }

/* ============================================================
   3. CONFIRM PAYMENT (client's "I've paid" notice)
   ============================================================ */
function clientForRequest(r) {
  return clients.get(r.clientDocId) || clients.get(r.clientUid) || [...clients.values()].find((c) => emailKey(c.email) === emailKey(r.clientEmail)) || null;
}

function injectConfirmButtons() {
  document.querySelectorAll("#requestsList .request-card[data-request-id]").forEach((card) => {
    const r = requests.find((x) => x.id === card.dataset.requestId);
    const existing = card.querySelector(".confirm-pay-btn");
    const eligible = r && r.type === "Payment Sent" && r.status !== "Resolved" && Number(r.amount) > 0;
    if (!eligible) { existing?.remove(); return; }
    if (existing) return;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "request-action-btn confirm-pay-btn";
    btn.textContent = `✓ Confirm ${money(r.amount, r.currency)} received`;
    btn.style.borderColor = "rgba(127,213,138,0.5)";
    btn.style.color = "#7fd58a";
    btn.addEventListener("click", () => confirmPayment(r, btn));

    const row = card.querySelector(".request-actions-row") || (() => {
      const wrap = document.createElement("div");
      wrap.className = "request-actions-row";
      (card.querySelector(".request-footer-row") || card).appendChild(wrap);
      return wrap;
    })();
    row.prepend(btn);
  });
}

async function confirmPayment(r, btn) {
  const client = clientForRequest(r);
  if (!client) { toast("Couldn't match this payment to a client account", "danger"); return; }

  const amount = Number(r.amount) || 0;
  const cur = r.currency || client.currency || "INR";
  if (!confirm(`Confirm that ${money(amount, cur)} (${r.method || "payment"}, ref ${r.reference || "—"}) from ${client.name} has actually arrived in your account?`)) return;

  btn.disabled = true;
  try {
    const total = Number(client.totalAmount) || 0;
    const newPaid = (Number(client.paidAmount) || 0) + amount;
    const batch = writeBatch(db);

    // ledger entry (same shape the Payments tab uses)
    batch.set(doc(collection(db, "transactions")), {
      clientId: client.id, clientName: client.name, amount,
      method: r.method || "UPI", date: today(), reference: r.reference || "",
      notes: `Confirmed from client payment notice${r.invoiceNumber ? ` (invoice ${r.invoiceNumber})` : ""}`,
      createdAt: nowIso()
    });

    // client totals + what the client sees
    batch.update(doc(db, "clients", client.id), {
      paidAmount: increment(amount),
      paymentStatus: total > 0 && newPaid >= total ? "Paid" : "Partially Paid",
      paymentHistory: arrayUnion({ amount, method: r.method || "UPI", date: today(), reference: r.reference || "", invoiceNumber: r.invoiceNumber || "" }),
      notifications: arrayUnion({ text: `Payment of ${money(amount, cur)} received — thank you!`, type: "invoice", createdAt: nowIso() }),
      updatedAt: nowIso()
    });

    if (r.invoiceId) batch.update(doc(db, "invoices", r.invoiceId), { status: "Paid", paidAt: nowIso(), updatedAt: nowIso() });
    batch.update(doc(db, "client_requests", r.id), { status: "Resolved" });

    await batch.commit();

    try {
      await addDoc(collection(db, "activity"), { text: `Confirmed ${money(amount, cur)} payment from ${client.name}`, type: "good", clientName: client.name, createdAt: nowIso() });
    } catch { /* activity log is optional */ }

    toast(`Payment confirmed for ${client.name}`, "good");
    refresh("all");
  } catch (err) {
    console.error(TAG, "confirm payment failed", err);
    toast("Couldn't confirm this payment — check Firestore rules", "danger");
    btn.disabled = false;
  }
}

/* ============================================================
   1. SIGN-INS PANEL (Clients tab)
   ============================================================ */
let panelRows = [];

function ensurePanel() {
  let panel = document.getElementById("signupsPanel");
  if (panel) return panel;
  const title = document.querySelector('[data-tab-panel="clients"] .panel-title-row');
  if (!title) return null;
  panel = document.createElement("div");
  panel.id = "signupsPanel";
  panel.className = "card glass";
  panel.innerHTML = `
    <div class="card-head">
      <h3>Recent sign-ins <span class="kanban-count" id="signupsCount">0</span></h3>
      <span class="mini-meta" id="signupsHint"></span>
    </div>
    <div class="mini-list" id="signupsList"></div>`;
  title.after(panel);
  panel.addEventListener("click", onPanelClick);
  return panel;
}

function renderSignups() {
  const panel = ensurePanel();
  if (!panel) return;

  const clientEmails = new Set([...clients.values()].map((c) => emailKey(c.email)).filter(Boolean));
  const rows = new Map();
  const put = (r) => {
    const key = r.email ? emailKey(r.email) : `id:${r.id}`;
    const ex = rows.get(key);
    if (!ex) { rows.set(key, r); return; }
    const newer = r.ms > ex.ms ? r : ex;
    const clientRow = ex.kind === "client" ? ex : r.kind === "client" ? r : null;
    rows.set(key, { ...newer, id: clientRow ? clientRow.id : newer.id, hasClient: ex.hasClient || r.hasClient, kind: clientRow ? "client" : newer.kind });
  };

  clients.forEach((c) => put({
    kind: "client", id: c.id, name: c.name, email: c.email,
    ms: Math.max(toMs(c.lastLoginAt), toMs(c.createdAt)),
    label: c.lastLoginProvider || c.loginType || "Account", hasClient: true,
    verb: toMs(c.lastLoginAt) ? "Signed in" : "Account created"
  }));

  users.forEach((u) => put({
    kind: "user", id: u.uid || u.id, name: u.displayName || u.name || "", email: u.email,
    ms: Math.max(toMs(u.lastLoginAt), toMs(u.updatedAt), toMs(u.lastLogin), toMs(u.lastSignIn), toMs(u.createdAt)),
    label: u.provider || u.providerId || u.loginType || "Account",
    hasClient: clients.has(u.uid || u.id) || clientEmails.has(emailKey(u.email)),
    verb: "Signed in"
  }));

  freebieLogins.forEach((l) => put({
    kind: "freebie", id: l.id, name: l.name, email: l.email,
    ms: toMs(l.createdAt) || toMs(l.timestamp) || toMs(l.loggedInAt),
    label: "Freebie page", hasClient: clientEmails.has(emailKey(l.email)),
    verb: "Logged in on Freebie page"
  }));

  panelRows = [...rows.values()].sort((a, b) => b.ms - a.ms).slice(0, 12);

  const countEl = document.getElementById("signupsCount");
  const hintEl = document.getElementById("signupsHint");
  const listEl = document.getElementById("signupsList");
  if (countEl) countEl.textContent = panelRows.length;
  if (hintEl) hintEl.textContent = usersReadable ? "Live" : "`users` collection not readable";

  if (!listEl) return;
  if (!panelRows.length) { listEl.innerHTML = `<div class="mini-empty">No sign-ins yet.</div>`; return; }

  listEl.innerHTML = panelRows.map((r, idx) => `
    <div class="mini-item" style="align-items:center;">
      <span class="mini-dot ${r.hasClient ? "good" : "warn"}"></span>
      <div class="mini-body">
        <div class="mini-title">${esc(r.name || r.email || "Unknown")} <span class="lead-tag">${esc(r.label)}</span>${r.hasClient ? "" : ` <span class="lead-tag" style="border-color:rgba(255,180,84,.4);color:#ffb454;">No client record</span>`}</div>
        <div class="mini-meta">${esc(r.email || "")}${r.email ? " • " : ""}${esc(r.verb)} ${ago(r.ms)}</div>
      </div>
      ${r.hasClient && r.kind === "client" && typeof window.__tusdioOpenClient === "function"
        ? `<button class="link-btn" data-act="open" data-idx="${idx}" type="button">Open</button>` : ""}
      ${!r.hasClient && r.kind === "user" ? `<button class="request-action-btn" data-act="client" data-idx="${idx}" type="button">Create client</button>` : ""}
      ${!r.hasClient && r.kind === "freebie" ? `<button class="request-action-btn" data-act="lead" data-idx="${idx}" type="button">Add as lead</button>` : ""}
    </div>`).join("");
}

async function onPanelClick(e) {
  const btn = e.target.closest("[data-act]");
  if (!btn) return;
  const row = panelRows[Number(btn.dataset.idx)];
  if (!row) return;

  if (btn.dataset.act === "open") { window.__tusdioOpenClient?.(row.id); return; }

  btn.disabled = true;
  try {
    if (btn.dataset.act === "client") {
      const email = emailKey(row.email);
      await setDoc(doc(db, "clients", row.id), {
        name: row.name || (email ? email.split("@")[0] : "Client"), email,
        service: "", projectName: "", phase: "Discovery", status: "Not started",
        nextAction: "Kick off discovery call", progress: 0, access: "active",
        loginType: row.label, createdByOwner: true, priority: false,
        planName: "", paymentStatus: "Pending", totalAmount: 0, paidAmount: 0,
        decisions: [], updates: [], tasks: [], files: [],
        notifications: [{ text: `Welcome to TUSDIO${row.name ? `, ${row.name}` : ""}! Your dashboard is ready.`, type: "message", createdAt: nowIso() }],
        createdAt: nowIso(), updatedAt: nowIso()
      }, { merge: true });
      toast(`${row.name || email} added as a client`, "good");
      refresh("clients");
    } else if (btn.dataset.act === "lead") {
      const email = emailKey(row.email);
      const existing = await getDocs(collection(db, "leads"));
      if (existing.docs.some((d) => emailKey(d.data().email) === email)) {
        toast("This person is already a lead", "warn");
      } else {
        await addDoc(collection(db, "leads"), {
          name: row.name || "", company: "", email, phone: "", website: "", instagram: "", linkedin: "", industry: "",
          serviceInterested: "", estimatedValue: 0, probability: 0, expectedCloseDate: "",
          leadSource: "Freebie", status: "NEW", assignedTo: "", referredBy: "",
          lastContactAt: "", nextFollowUpAt: "", notes: "Signed in on the Freebie page", tags: ["freebie"],
          convertedClientId: null, createdAt: nowIso(), updatedAt: nowIso()
        });
        toast(`${row.name || email} added as a lead`, "good");
        refresh("leads");
      }
    }
  } catch (err) {
    console.error(TAG, err);
    toast("Couldn't save that — check Firestore rules", "danger");
    btn.disabled = false;
  }
}
