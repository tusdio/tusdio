/* Contracts tab: publish the client agreement and see who accepted it. */
import { auth, db } from "../firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.12.0/firebase-auth.js";
import { doc, getDoc, setDoc, collection, onSnapshot } from "https://www.gstatic.com/firebasejs/12.12.0/firebase-firestore.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const STARTER = `This agreement is between TUSDIO and the client.

1. Scope. TUSDIO delivers the work described in the approved proposal. Extra work is quoted separately.
2. Payment. [ADVANCE %] is paid before work starts and the rest before final files are handed over. Invoices are due within [DAYS] days.
3. Revisions. [NUMBER] rounds of revisions are included.
4. Timeline. Dates depend on the client sending content and feedback on time.
5. Ownership. Final deliverables belong to the client once paid in full. Drafts and unused concepts remain with TUSDIO.
6. Portfolio. TUSDIO may show the finished work in its portfolio unless the client asks in writing for it to stay private.
7. Confidentiality. Both sides keep private information private.
8. Cancellation. Either side may cancel in writing. Work done until then is payable.
9. Third parties. Fonts, stock images, printing and hosting follow their own licences and charges.
10. Governing law. Indian law applies, with courts in [CITY].`;

let started = false;
onAuthStateChanged(auth, async (user) => {
  const panel = document.querySelector('[data-tab-panel="contracts"]');
  if (!user || !panel || started) return;
  started = true;
  panel.insertAdjacentHTML("beforeend", `
    <div style="margin-top:32px;display:grid;gap:12px">
      <h3>Client agreement</h3>
      <input id="agTitleInput" maxlength="150" style="padding:12px;border-radius:12px;border:1px solid #333;background:#111;color:#fff">
      <textarea id="agText" rows="16" style="padding:14px;border-radius:12px;border:1px solid #333;background:#111;color:#fff;font:inherit"></textarea>
      <button type="button" id="agPublish" class="save-btn">Publish to clients</button>
      <p id="agMessage" class="save-message"></p>
      <h3>Accepted by</h3>
      <ul id="agList"></ul>
    </div>`);

  const ref = doc(db, "agreements", "current");
  let current;
  try { current = (await getDoc(ref)).data(); }
  catch (error) { console.error(error); $("agMessage").textContent = "Could not load. Check the database rules."; return; }
  $("agTitleInput").value = current?.title || "Client Agreement";
  $("agText").value = current?.body || STARTER;

  $("agPublish").onclick = async () => {
    const title = $("agTitleInput").value.trim(), body = $("agText").value.trim();
    if (!title || !body || /\[[^\]]+\]/.test(body)) {
      $("agMessage").textContent = "Fill in the title and replace every [bracket] first."; return;
    }
    const version = (current?.version || 0) + 1;
    try {
      await setDoc(ref, { title, body, version, updatedAt: new Date().toISOString() });
      current = { title, body, version };
      $("agMessage").textContent = `Published version ${version}. Clients will be asked to accept it.`;
    } catch (error) { console.error(error); $("agMessage").textContent = "Could not publish."; }
  };

  onSnapshot(collection(db, "agreement_acceptances"), (snap) => {
    const rows = snap.docs.map((d) => d.data())
      .sort((a, b) => (b.acceptedAt?.seconds || 0) - (a.acceptedAt?.seconds || 0));
    $("agList").innerHTML = rows.map((r) =>
      `<li>${esc(r.typedName)} (${esc(r.email)}), version ${esc(r.version)}, ${r.acceptedAt ? esc(r.acceptedAt.toDate().toLocaleDateString("en-GB")) : ""}</li>`
    ).join("") || "<li>No one yet.</li>";
  }, (error) => console.error("Acceptances", error));
});
