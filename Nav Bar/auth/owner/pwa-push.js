/*
 * TUSDIO OWNER — PWA INSTALL + FIREBASE PUSH
 * Location: Nav Bar/auth/owner/pwa-push.js
 *
 * UI controls live in the Device & Notifications tab in owner.html.
 * This module deliberately does NOT create floating buttons or overlays.
 */
import { app, auth, db } from "../firebase-config.js";
import { getMessaging, getToken, isSupported } from "https://www.gstatic.com/firebasejs/12.12.0/firebase-messaging.js";
import { doc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.12.0/firebase-firestore.js";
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
  const permission = Notification.permission === "granted"
    ? "granted"
    : await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Notification permission was not granted.");

  const supported = await isSupported().catch(() => false);
  if (!supported) throw new Error("Firebase Messaging is not supported in this browser or device configuration.");

  const registration = await navigator.serviceWorker.register(SW_PATH, { scope: "/" });
  await navigator.serviceWorker.ready;
  const messaging = getMessaging(app);
  const token = await getToken(messaging, {
    vapidKey: VAPID_KEY,
    serviceWorkerRegistration: registration
  });
  if (!token) throw new Error("Firebase did not return a push token. Check Firebase Messaging and VAPID setup.");

  // Re-check auth after asynchronous work so a signed-out session isn't written.
  const activeUser = auth.currentUser;
  if (!activeUser || activeUser.uid !== user.uid) throw new Error("Your sign-in session changed. Sign in again and retry.");

  await setDoc(doc(db, "owner_push_tokens", activeUser.uid), {
    uid: activeUser.uid,
    email: activeUser.email || "",
    token,
    platform: isIOS ? "ios-web" : "web",
    updatedAt: serverTimestamp()
  }, { merge: true });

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

onAuthStateChanged(auth, (user) => refreshPushUI(user));

if ("permissions" in navigator && navigator.permissions?.query) {
  navigator.permissions.query({ name: "notifications" }).then((permission) => {
    permission.onchange = () => refreshPushUI();
  }).catch(() => {});
}

refreshInstallUI();
refreshPushUI();
console.log("[TUSDIO] Device & Notifications module initialized.");
