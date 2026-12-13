/*
 * TUSDIO OWNER — PWA INSTALL + FIREBASE PUSH
 * Location: Nav Bar/auth/owner/pwa-push.js
 *
 * UI controls live in the Device & Notifications tab in owner.html.
 * This module deliberately does NOT create floating buttons or overlays.
 */
import { app, auth, db } from "../firebase-config.js";
import { getMessaging, getToken, isSupported, onMessage } from "https://www.gstatic.com/firebasejs/12.12.0/firebase-messaging.js";
import { doc, setDoc, serverTimestamp, arrayUnion } from "https://www.gstatic.com/firebasejs/12.12.0/firebase-firestore.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.12.0/firebase-auth.js";

const VAPID_KEY = "BHr8tvRedORwp4U2uPGTpABuv5wbspRugjbe4QV2vxt3meVr-yWrCfxZZdugO7ye6FnGoiaDPxpf4V-rnSMKrAE";
const SW_PATH = "/firebase-messaging-sw.js";
const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);
const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;

const installBtn = document.getElementById("tusdioInstallBtn");
const pushBtn = document.getElementById("tusdioPushBtn");
const installStatus = document.getElementById("tusdioInstallStatus");
const pushStatus = document.getElementById("tusdioPushStatus");
const installHelp = document.getElementById("tusdioInstallHelp");
const pushHelp = document.getElementById("tusdioPushHelp");
const feedback = document.getElementById("tusdioDeviceFeedback");

let deferredInstallPrompt = null;
let pushBusy = false;

function setStatus(element, message, tone = "") {
  if (!element) return;
  element.textContent = message;
  element.classList.remove("is-good", "is-warn", "is-bad");
  if (tone) element.classList.add(`is-${tone}`);
}

function announce(message) {
  if (feedback) feedback.textContent = message;
}

function refreshInstallUI() {
  if (!installBtn || !installStatus) return;

  if (isStandalone()) {
    installBtn.hidden = true;
    setStatus(installStatus, "TUSDIO is installed on this device.", "good");
    if (installHelp) installHelp.textContent = "You are using the installed TUSDIO app.";
    return;
  }

  if (isIOS) {
    installBtn.hidden = false;
    installBtn.textContent = "How to install TUSDIO";
    setStatus(installStatus, "Not installed as a Home Screen app yet.", "warn");
    if (installHelp) installHelp.textContent = "Open this page in Safari, tap Share, then choose Add to Home Screen.";
    return;
  }

  if (deferredInstallPrompt) {
    installBtn.hidden = false;
    installBtn.textContent = "Install TUSDIO";
    setStatus(installStatus, "TUSDIO is ready to install.", "good");
    if (installHelp) installHelp.textContent = "Your browser has made the installation option available.";
  } else {
    installBtn.hidden = true;
    setStatus(installStatus, "Installation prompt is not currently available.", "warn");
    if (installHelp) installHelp.textContent = "Use a supported browser and make sure the site is served over HTTPS with a valid web app manifest and service worker.";
  }
}

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;
  refreshInstallUI();
});

window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  refreshInstallUI();
  announce("TUSDIO was installed successfully.");
});

installBtn?.addEventListener("click", async () => {
  if (isStandalone()) {
    refreshInstallUI();
    return;
  }

  if (isIOS) {
    setStatus(installStatus, "On iPhone: open in Safari → Share → Add to Home Screen.", "warn");
    announce("Follow Safari's Share → Add to Home Screen steps, then open TUSDIO from your Home Screen.");
    return;
  }

  if (!deferredInstallPrompt) {
    announce("The browser has not offered an install prompt yet.");
    refreshInstallUI();
    return;
  }

  const promptEvent = deferredInstallPrompt;
  deferredInstallPrompt = null;
  installBtn.disabled = true;
  try {
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    if (choice?.outcome === "accepted") announce("TUSDIO installation was accepted.");
    else announce("TUSDIO installation was dismissed.");
  } catch (error) {
    console.error("[TUSDIO install]", error);
    announce("Could not start installation. Please try again in your browser menu.");
  } finally {
    installBtn.disabled = false;
    refreshInstallUI();
  }
});

/* ---------- In-app alert while the owner panel is open ----------
   When the panel is visible, Firebase does NOT show a system notification;
   it hands the message to the page. This shows a short in-app banner. */
function showForegroundToast(title, body) {
  let host = document.getElementById("tusdioPushToastHost");
  if (!host) {
    host = document.createElement("div");
    host.id = "tusdioPushToastHost";
    host.style.cssText = "position:fixed;left:12px;right:12px;top:calc(env(safe-area-inset-top,0px) + 76px);z-index:2000;display:grid;gap:8px;pointer-events:none;max-width:420px;margin:0 auto;";
    document.body.appendChild(host);
  }
  const card = document.createElement("div");
  card.setAttribute("role", "status");
  card.style.cssText = "pointer-events:auto;background:#111;color:#fff;border:1px solid rgba(255,255,255,.14);border-radius:14px;padding:12px 14px;box-shadow:0 10px 30px rgba(0,0,0,.45);font:14px/1.35 Arial,Helvetica,sans-serif;";
  const t = document.createElement("strong");
  t.textContent = title;
  t.style.display = "block";
  const b = document.createElement("span");
  b.textContent = body;
  b.style.opacity = ".8";
  card.append(t, b);
  host.appendChild(card);
  setTimeout(() => card.remove(), 6000);
}

let foregroundBound = false;
async function bindForegroundMessages() {
  if (foregroundBound) return;
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  if (!(await isSupported().catch(() => false))) return;
  foregroundBound = true;
  onMessage(getMessaging(app), (payload) => {
    const n = payload.notification || {};
    const d = payload.data || {};
    showForegroundToast(n.title || d.title || "TUSDIO", n.body || d.body || "");
  });
}

function refreshPushUI(user = auth.currentUser) {
  if (!pushBtn || !pushStatus) return;

  if (!user) {
    pushBtn.hidden = true;
    setStatus(pushStatus, "Sign in to your TUSDIO owner account to configure notifications.", "warn");
    return;
  }

  pushBtn.hidden = false;
  if (!("Notification" in window)) {
    pushBtn.disabled = true;
    pushBtn.textContent = "Notifications unavailable";
    setStatus(pushStatus, "This browser does not support web notifications.", "bad");
    return;
  }

  pushBtn.disabled = pushBusy;
  if (Notification.permission === "granted") {
    pushBtn.textContent = "Refresh notification setup";
    setStatus(pushStatus, "Notification permission is allowed on this device.", "good");
  } else if (Notification.permission === "denied") {
    pushBtn.textContent = "Open notification settings";
    setStatus(pushStatus, "Notifications are blocked. Change the permission in device or browser settings.", "bad");
  } else {
    pushBtn.textContent = "Enable notifications";
    setStatus(pushStatus, "Notifications have not been enabled on this device.", "warn");
  }
}

/* ---------- Helpers: every step has a timeout + a clear error ---------- */
const STEP_TIMEOUT = { sw: 12000, token: 20000, save: 15000 };

function withTimeout(promise, ms, message) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// Dev servers often answer unknown paths with index.html (status 200), which
// makes service worker registration fail or hang. Check the file first.
async function checkServiceWorkerFile() {
  let res;
  try {
    res = await fetch(SW_PATH, { cache: "no-store" });
  } catch {
    throw new Error(`Could not load ${SW_PATH}. Is your local server running?`);
  }
  const type = res.headers.get("content-type") || "";
  if (!res.ok || !/javascript|ecmascript/i.test(type)) {
    throw new Error(
      `${SW_PATH} was not found at the site root (got ${res.status} ${type || "no content-type"}). ` +
      `Put firebase-messaging-sw.js in the folder your server serves as "/".`
    );
  }
}

// Resolves when the worker is active; rejects (instead of hanging) if it fails to install.
function waitForActive(registration) {
  return new Promise((resolve, reject) => {
    const worker = registration.installing || registration.waiting || registration.active;
    if (!worker) return reject(new Error("The service worker did not start."));
    if (worker.state === "activated") return resolve(registration);
    worker.addEventListener("statechange", () => {
      if (worker.state === "activated") resolve(registration);
      if (worker.state === "redundant") {
        reject(new Error(
          "The service worker failed to install. Open Develop → Show Web Inspector → Console (or Develop → Service Workers) to see the script error. " +
          "Usually the Firebase config inside firebase-messaging-sw.js is missing or wrong."
        ));
      }
    });
  });
}

let swPromise = null;
function ensureServiceWorker() {
  if (!swPromise) {
    swPromise = (async () => {
      await checkServiceWorkerFile();
      const registration = await navigator.serviceWorker.register(SW_PATH, { scope: "/" });
      return withTimeout(
        waitForActive(registration),
        STEP_TIMEOUT.sw,
        `The service worker never became active (state: ${registration.installing?.state || registration.waiting?.state || registration.active?.state || "unknown"}). Check firebase-messaging-sw.js for errors in the console.`
      );
    })();
    swPromise.catch(() => { swPromise = null; }); // allow a retry after a failure
  }
  return swPromise;
}

async function enablePush() {
  const user = auth.currentUser;
  if (!user) throw new Error("Sign in to your TUSDIO owner account first.");
  if (!("Notification" in window) || !("serviceWorker" in navigator)) {
    throw new Error("This browser does not support the required notification features.");
  }
  if (!VAPID_KEY || VAPID_KEY.startsWith("REPLACE_")) {
    throw new Error("Add your Firebase Web Push VAPID key in pwa-push.js.");
  }
  if (isIOS && !isStandalone()) {
    throw new Error("On iPhone, first add TUSDIO to your Home Screen using Safari → Share → Add to Home Screen, then open the installed app.");
  }
  if (Notification.permission === "denied") {
    throw new Error("Notifications are blocked. Enable them in your device or browser settings before trying again.");
  }

  // Call requestPermission directly from this button interaction when needed.
  setStatus(pushStatus, "Step 0 of 3: checking notification permission…", "warn");
  const permission = Notification.permission === "granted"
    ? "granted"
    : await withTimeout(
        Notification.requestPermission(),
        30000,
        "The permission prompt did not appear. On iPhone, open TUSDIO from the Home Screen icon (not Safari) and tap the button again, or turn notifications on in Settings → Notifications → TUSDIO."
      );
  if (permission !== "granted") throw new Error("Notification permission was not granted.");

  const supported = await isSupported().catch(() => false);
  if (!supported) throw new Error("Firebase Messaging is not supported in this browser or device configuration.");

  console.log("[TUSDIO push] 1/3 preparing service worker…");
  setStatus(pushStatus, "Step 1 of 3: starting the notification service worker…", "warn");
  const registration = await ensureServiceWorker();

  console.log("[TUSDIO push] 2/3 requesting push token…");
  setStatus(pushStatus, "Step 2 of 3: getting this device's push token…", "warn");
  const messaging = getMessaging(app);
  const token = await withTimeout(
    getToken(messaging, { vapidKey: VAPID_KEY, serviceWorkerRegistration: registration }),
    STEP_TIMEOUT.token,
    "Getting the push token timed out. Common causes: the VAPID key does not belong to this Firebase project, " +
    "the Firebase API key blocks 127.0.0.1 / the Firebase Installations API is restricted, or Safari wants a fresh click (press the button again)."
  );
  if (!token) throw new Error("Firebase did not return a push token. Check Firebase Messaging and VAPID setup.");

  // Re-check auth after asynchronous work so a signed-out session isn't written.
  const activeUser = auth.currentUser;
  if (!activeUser || activeUser.uid !== user.uid) throw new Error("Your sign-in session changed. Sign in again and retry.");

  console.log("[TUSDIO push] 3/3 saving token…");
  setStatus(pushStatus, "Step 3 of 3: saving the token to your account…", "warn");
  const tokenDocRef = doc(db, "owner_push_tokens", activeUser.uid);
  const baseFields = {
    uid: activeUser.uid,
    email: activeUser.email || "",
    token,
    platform: isIOS ? "ios-web" : "web",
    updatedAt: serverTimestamp()
  };
  const saveTimeoutMessage = "Saving the token timed out. Check that your Firestore rules allow the owner to write owner_push_tokens/{uid}.";
  try {
    // `tokens` keeps every device you enable (iPhone, Mac…).
    await withTimeout(
      setDoc(tokenDocRef, { ...baseFields, tokens: arrayUnion(token) }, { merge: true }),
      STEP_TIMEOUT.save,
      saveTimeoutMessage
    );
  } catch (error) {
    // Strict Firestore rules may reject the extra `tokens` field: retry with
    // the original fields so enabling notifications still works.
    if (error && error.code !== "permission-denied") throw error;
    await withTimeout(setDoc(tokenDocRef, baseFields, { merge: true }), STEP_TIMEOUT.save, saveTimeoutMessage);
  }

  bindForegroundMessages();
  setStatus(pushStatus, "Notifications are enabled and this device token is saved.", "good");
  announce("Notifications enabled successfully on this device.");
}

pushBtn?.addEventListener("click", async () => {
  if (pushBusy) return;
  pushBusy = true;
  pushBtn.disabled = true;
  pushBtn.textContent = "Enabling…";
  try {
    await enablePush();
  } catch (error) {
    console.error("[TUSDIO push]", error);
    setStatus(pushStatus, error.message || "Could not enable notifications.", "warn");
    announce(error.message || "Could not enable notifications.");
  } finally {
    pushBusy = false;
    refreshPushUI();
  }
});

onAuthStateChanged(auth, (user) => {
  refreshPushUI(user);
  if (user) bindForegroundMessages();
  // Register the worker ahead of the click (needs no permission) so the
  // button press itself is fast and keeps its "user gesture" in Safari.
  if (user && "serviceWorker" in navigator && "Notification" in window && Notification.permission === "granted") {
    ensureServiceWorker().catch(() => {});
  }
});

if ("permissions" in navigator && navigator.permissions?.query) {
  navigator.permissions.query({ name: "notifications" }).then((permission) => {
    permission.onchange = () => refreshPushUI();
  }).catch(() => {});
}

refreshInstallUI();
refreshPushUI();
console.log("[TUSDIO] Device & Notifications module initialized.");
