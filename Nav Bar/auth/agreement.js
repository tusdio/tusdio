/* Used by agreement.html, and by users.html to add the menu link and reminder. */
import { auth, db } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.12.0/firebase-auth.js";
import { doc, getDoc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.12.0/firebase-firestore.js";

const $ = (id) => document.getElementById(id);
const onPage = !!$("agBody");

onAuthStateChanged(auth, async (user) => {
  if (!user) { if (onPage) location.href = "login.html"; return; }
  if (!onPage && !$("agLink")) {
    $("mainNav")?.insertAdjacentHTML("beforeend", `<a href="agreement.html" id="agLink">Agreement</a>`);
  }
  try {
    const terms = (await getDoc(doc(db, "agreements", "current"))).data();
    if (!terms) { if (onPage) $("agStatus").textContent = "No agreement has been published yet."; return; }
    const ref = doc(db, "agreement_acceptances", `${user.uid}_${terms.version}`);
    const signed = (await getDoc(ref)).data();

    if (!onPage) {
      if (!signed) document.body.insertAdjacentHTML("beforeend",
        `<a href="agreement.html" style="position:fixed;left:16px;right:16px;bottom:16px;z-index:999;max-width:520px;margin:auto;padding:14px;border-radius:999px;background:#fff;color:#000;text-align:center;font-weight:600">Please review and accept your TUSDIO agreement →</a>`);
      return;
    }

    $("agTitle").textContent = terms.title;
    $("agBody").textContent = signed ? signed.text : terms.body;
    const done = (name, date) => {
      $("agForm").hidden = true;
      $("agStatus").textContent = `Version ${terms.version}. Accepted by ${name}${date ? " on " + date.toLocaleDateString("en-GB") : ""}. Use your browser's print option to save a copy.`;
    };
    if (signed) return done(signed.typedName, signed.acceptedAt?.toDate());

    $("agStatus").textContent = `Version ${terms.version}. Please read it before accepting.`;
    $("agForm").hidden = false;
    $("agForm").onsubmit = async (e) => {
      e.preventDefault();
      const typedName = $("agName").value.trim();
      try {
        await setDoc(ref, {
          uid: user.uid, email: user.email, typedName, version: terms.version,
          title: terms.title, text: terms.body, acceptedAt: serverTimestamp()
        });
        done(typedName, new Date());
      } catch (error) {
        console.error(error);
        $("agStatus").textContent = "Could not save. Refresh the page, as the terms may have changed, and try again.";
      }
    };
  } catch (error) {
    console.error("Agreement", error);
    if (onPage) $("agStatus").textContent = "Could not load the agreement. Please try again later.";
  }
});
