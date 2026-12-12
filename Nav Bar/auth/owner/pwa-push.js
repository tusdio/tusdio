/*
 * TUSDIO owner PWA + push setup.
 * Place at: Nav Bar/auth/owner/pwa-push.js
 *
 * Required one-line change in ../firebase-config.js:
 *   export { app, auth, db };
 * (Your existing file currently exports auth and db only.)
 *
 * Replace VAPID_KEY below with the Web Push certificate key from:
 * Firebase Console -> Project settings -> Cloud Messaging -> Web Push certificates.
 */
import { app, auth, db } from "../firebase-config.js";
import {
  getMessaging,
  getToken,
  isSupported
} from "https://www.gstatic.com/firebasejs/12.12.0/firebase-messaging.js";
import {
  doc,
  setDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.12.0/firebase-firestore.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.12.0/firebase-auth.js";

const VAPID_KEY = "BHr8tvRedORwp4U2uPGTpABuv5wbspRugjbe4QV2vxt3meVr-yWrCfxZZdugO7ye6FnGoiaDPxpf4V-rnSMKrAE";
const SW_PATH = "/firebase-messaging-sw.js";

const style = document.createElement("style");
style.textContent = `
  #tusdioPwaTools{position:fixed;right:18px;bottom:18px;z-index:99999;display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;max-width:calc(100vw - 36px)}
  #tusdioPwaTools button{border:1px solid #444;background:#111;color:#fff;border-radius:999px;padding:11px 15px;font:600 12px/1.2 system-ui;box-shadow:0 8px 28px #0003;cursor:pointer}
  #tusdioPwaTools button:disabled{opacity:.55;cursor:wait}
  #tusdioPwaStatus{position:fixed;right:18px;bottom:68px;z-index:99999;background:#171717;color:#eee;border:1px solid #444;border-radius:10px;padding:10px 13px;max-width:min(340px,calc(100vw - 36px));font:12px/1.5 system-ui;display:none}
`;
document.head.appendChild(style);

const tools = document.createElement("div");
tools.id = "tusdioPwaTools";
tools.innerHTML = `
  <button type="button" id="tusdioInstallBtn" hidden>Install TUSDIO</button>
  <button type="button" id="tusdioPushBtn">Enable notifications</button>
`;
document.body.appendChild(tools);

const statusBox = document.createElement("div");
statusBox.id = "tusdioPwaStatus";
document.body.appendChild(statusBox);

function showStatus(message) {
  statusBox.textContent = message;
  statusBox.style.display = "block";
  clearTimeout(showStatus.timer);
  showStatus.timer = setTimeout(() => { statusBox.style.display = "none"; }, 6000);
}

let deferredInstallPrompt = null;
const installBtn = document.getElementById("tusdioInstallBtn");
const pushBtn = document.getElementById("tusdioPushBtn");

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;
  installBtn.hidden = false;
});

installBtn.addEventListener("click", async () => {
  if (!deferredInstallPrompt) {
    showStatus("On iPhone: open this site in Safari, tap Share, then Add to Home Screen.");
    return;
  }
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  installBtn.hidden = true;
});

if (window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone) {
  installBtn.hidden = true;
}

async function enablePush() {
  if (!("Notification" in window) || !("serviceWorker" in navigator)) {
    showStatus("This browser does not support web push notifications.");
    return;
  }
  if (VAPID_KEY.startsWith("REPLACE_")) {
    showStatus("Add your Firebase Web Push VAPID key in pwa-push.js first.");
    return;
  }
  if (!auth.currentUser) {
    showStatus("Sign in to your TUSDIO owner account first.");
    return;
  }
  const supported = await isSupported().catch(() => false);
  if (!supported) {
    showStatus("Firebase Messaging is not supported in this browser. On iPhone, install the site to Home Screen and open it from there.");
    return;
  }

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    showStatus("Notifications were not allowed. You can enable them later in browser settings.");
    return;
  }

  const registration = await navigator.serviceWorker.register(SW_PATH, { scope: "/" });
  const messaging = getMessaging(app);
  const token = await getToken(messaging, {
    vapidKey: VAPID_KEY,
    serviceWorkerRegistration: registration
  });

  if (!token) {
    showStatus("No push token was returned. Check Firebase Messaging and VAPID setup.");
    return;
  }

  await setDoc(doc(db, "owner_push_tokens", auth.currentUser.uid), {
    uid: auth.currentUser.uid,
    email: auth.currentUser.email || "",
    token,
    platform: /iPhone|iPad|iPod/i.test(navigator.userAgent) ? "ios-web" : "web",
    updatedAt: serverTimestamp()
  }, { merge: true });

  showStatus("Notifications enabled on this device.");
  pushBtn.textContent = "Notifications enabled";
}

pushBtn.addEventListener("click", async () => {
  pushBtn.disabled = true;
  try {
    await enablePush();
  } catch (error) {
    console.error("[TUSDIO push]", error);
    showStatus(`Could not enable notifications: ${error.message || "unknown error"}`);
  } finally {
    pushBtn.disabled = false;
  }
});

onAuthStateChanged(auth, (user) => {
  pushBtn.hidden = !user;
  if (!user) pushBtn.textContent = "Sign in to enable notifications";
});
