/* TUSDIO Firebase Messaging service worker.
   Keep this file at the WEBSITE ROOT: /firebase-messaging-sw.js
   Same Firebase Web App config as Nav Bar/auth/firebase-config.js.
   Never put service-account keys here. */

importScripts("https://www.gstatic.com/firebasejs/12.12.0/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/12.12.0/firebase-messaging-compat.js");

firebase.initializeApp({
  apiKey: "AIzaSyBNwoaMS6w2US-1f41xRQO3sSLRFTpHRhw",
  authDomain: "tusdio-18735.firebaseapp.com",
  projectId: "tusdio-18735",
  storageBucket: "tusdio-18735.firebasestorage.app",
  messagingSenderId: "963407940803",
  appId: "1:963407940803:web:4fa505db9d766592eb6676"
});

const messaging = firebase.messaging();
const OWNER_URL = "/Nav%20Bar/auth/owner/owner.html";

messaging.onBackgroundMessage((payload) => {
  // A message with a "notification" block (e.g. a test from the Firebase
  // Console) is already displayed by Firebase itself. Showing another one
  // here is what caused the duplicate banners, so skip it.
  if (payload.notification) return;

  // Data-only messages (sent by the Cloud Functions) are shown here, once.
  const data = payload.data || {};
  return self.registration.showNotification(data.title || "TUSDIO", {
    body: data.body || "You have a new business update.",
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    tag: data.tag || undefined, // same tag = replaces instead of stacking
    data: { url: data.url || OWNER_URL }
  });
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || OWNER_URL, self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await clients.matchAll({ type: "window", includeUncontrolled: true });
    // Only reuse a tab that is already the owner panel; never hijack other tabs.
    const ownerTab = windows.find((c) => c.url.includes("/owner/owner.html"));
    if (ownerTab) {
      try { await ownerTab.focus(); return; } catch (_) { /* fall through */ }
    }
    if (clients.openWindow) await clients.openWindow(target);
  })());
});
