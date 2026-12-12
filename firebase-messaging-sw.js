/* TUSDIO Firebase Messaging service worker.
   Keep this file at the WEBSITE ROOT: /firebase-messaging-sw.js
   Replace the placeholder values with the same Firebase Web App config
   used by Nav Bar/auth/firebase-config.js. Never put service-account keys here. */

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

messaging.onBackgroundMessage((payload) => {
  const title = payload.notification?.title || payload.data?.title || "TUSDIO";
  const body = payload.notification?.body || payload.data?.body || "You have a new business update.";
  const target = payload.data?.url || "/Nav%20Bar/auth/owner/owner.html";

  self.registration.showNotification(title, {
    body,
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    data: { url: target }
  });
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = event.notification.data?.url || "/Nav%20Bar/auth/owner/owner.html";
  event.waitUntil((async () => {
    const windows = await clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if ("focus" in client) {
        await client.focus();
        if ("navigate" in client) await client.navigate(target);
        return;
      }
    }
    if (clients.openWindow) await clients.openWindow(target);
  })());
});
