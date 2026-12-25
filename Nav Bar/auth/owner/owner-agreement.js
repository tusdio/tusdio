/* Contracts tab: publish the client agreement and see who accepted it. */
import { auth, db } from "../firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.12.0/firebase-auth.js";
import { doc, getDoc, setDoc, collection, onSnapshot } from "https://www.gstatic.com/firebasejs/12.12.0/firebase-firestore.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const STARTER = "This Client Service Agreement (\"Agreement\") is entered into between TUSDIO (\"Studio\", \"we\", \"us\") and the Client who accepts it (\"Client\", \"you\"), effective as of the date of the Client's acceptance.\n\n1. Parties & Contact Details\n\nStudio: TUSDIO, Branding & Product Design Agency, team@tusdio.online, tusdio.online\n\nClient: the name and email recorded when this Agreement is accepted, along with the business and contact details held in the Client's TUSDIO account or proposal.\n\n2. Project Scope\n\nThe Studio will provide the service(s), package and project described in the accompanying proposal, quote, or package description.\n\nAny work not described there \u2014 including additional concepts, extra revision rounds beyond what is included, rush delivery, or new deliverables requested after this Agreement is signed \u2014 is considered out of scope and will be quoted and billed separately.\n\n3. Timeline\n- Standard projects are typically delivered within 5\u201310 business days of the kickoff/discovery call.\n- Larger or multi-deliverable projects may take 2\u20134 weeks; the specific estimated timeline will be confirmed at kickoff.\n- Timelines depend on the Client providing requested materials, feedback, and approvals promptly. Delays on the Client's side may extend the delivery date accordingly.\n\nEstimated kickoff and delivery dates are those confirmed in the proposal or at kickoff.\n\n4. Fees & Payment Terms\n\nThe total project fee and its currency are stated in the proposal, quote or invoice. A deposit of 25% is due at booking (non-refundable) and the balance of 75% on the date stated there.\n- A deposit of 25% of the total project value is required before any work begins. This deposit is non-refundable under all circumstances, as it reserves the Studio's time and confirms the Client's slot on the project calendar.\n- Work will not commence until the 25% deposit has been received in full.\n- The remaining 75% balance is due upon completion, before final files are released, unless a different schedule is agreed in writing (e.g., milestone-based payments for larger projects).\n- Accepted payment methods: bank transfer / UPI / other methods as specified by the Studio.\n- Invoices unpaid more than 7 days past the due date may result in paused work until payment is received, and may accrue a late fee of 2% per month on the overdue balance.\n- All fees are exclusive of applicable taxes unless stated otherwise.\n\n5. Revisions\n\nThe agreed package includes a set number of revision rounds (as specified in the proposal/package). Additional revision rounds, or changes that go beyond the original brief, will be billed at the Studio's standard hourly or per-round rate, to be agreed with the Client before work begins.\n\n6. Rescheduling & Cancellation\n- Client-side cancellation before work begins: the 25% deposit is non-refundable (see Section 4).\n- Client-side cancellation after work has begun: the Client is responsible for payment for all work completed to date, in addition to the deposit.\n- Studio-side cancellation: if the Studio is unable to complete the project, any fees paid for undelivered work will be refunded.\n- Rescheduling requests should be made at least 3 business days in advance where possible; the Studio will accommodate new dates based on availability.\n\n7. Ownership & Usage Rights\n- All final deliverables are licensed/transferred to the Client for their intended business use only upon receipt of payment in full.\n- Until final payment is received, all concepts, drafts, and files remain the property of the Studio and may not be used, published, or reproduced by the Client.\n- The Studio retains the right to display completed work in its portfolio, website, and social media, unless the Client requests confidentiality in writing prior to project start.\n- Any third-party assets used (stock photography, fonts, plugins) remain subject to their original licenses.\n\n8. Client Responsibilities\n- Provide timely feedback, content, brand materials, and approvals needed to keep the project on schedule.\n- Designate one point of contact authorized to give feedback and approvals on the Client's behalf.\n- Respond to requests for revisions or approval within a reasonable time (recommended: 3 business days) to avoid delaying the timeline.\n\n9. Client Warranties & Indemnification\n- The Client warrants that any text, images, logos, trademarks, or other materials it supplies to the Studio for use in the project are either owned by the Client or properly licensed for this use, and do not infringe the intellectual property or other rights of any third party.\n- The Client agrees to indemnify and hold harmless the Studio, its team members, and contractors from any claims, damages, losses, or expenses (including reasonable legal fees) arising out of: (a) Client-supplied materials that infringe third-party rights; (b) the Client's use of final deliverables in a manner not authorized under this Agreement; or (c) the Client's breach of this Agreement.\n- The Studio agrees to indemnify the Client against third-party claims arising directly from the Studio's proven negligence or willful misconduct in creating original deliverables, subject to the liability cap in Section 10.\n\n10. Limitation of Liability\n\nThe Studio's total liability under this Agreement, whether in contract, tort, or otherwise, is limited to the total fees paid by the Client for the project in question. The Studio is not liable for indirect, incidental, special, or consequential damages, including loss of business, profits, revenue, or data, arising from the use of the deliverables, even if advised of the possibility of such damages.\n\n11. Confidentiality\n\nBoth parties agree to keep confidential any non-public business, financial, or strategic information shared during the course of the project, and not to disclose it to third parties without prior written consent, except as required by law. This obligation survives termination or completion of this Agreement.\n\n12. Force Majeure\n\nNeither party shall be held liable for any delay or failure to perform its obligations under this Agreement resulting from causes beyond its reasonable control, including but not limited to natural disasters, internet or power outages, illness, government action, or other events of force majeure. The affected party will notify the other as soon as reasonably possible and both parties will agree on a revised timeline in good faith.\n\n13. Independent Contractor Relationship\n\nThe Studio is an independent contractor, not an employee, partner, agent, or joint venturer of the Client. Nothing in this Agreement creates an employment, partnership, or agency relationship between the parties. The Studio retains the right to provide services to other clients, including those in similar industries, during and after the term of this Agreement, subject to Section 11 (Confidentiality).\n\n14. Dispute Resolution\n- In the event of a dispute arising out of or relating to this Agreement, the parties will first attempt to resolve the matter through good-faith negotiation between authorized representatives.\n- If the dispute is not resolved within 30 days, either party may pursue mediation, arbitration, or other resolution as mutually agreed, or as otherwise provided under the governing law referenced in Section 15.\n\n15. Governing Law\n\nThis Agreement shall be governed by and construed in accordance with the laws of India. The courts located in Chhattisgarh shall have exclusive jurisdiction over any disputes arising out of or in connection with this Agreement.\n\n16. General Provisions\n- Entire Agreement: This Agreement, together with any referenced proposal, quote, or package description, constitutes the entire understanding between the parties and supersedes all prior discussions, negotiations, and agreements, whether written or oral, relating to the project.\n- Amendment: This Agreement may only be modified or amended by a written document signed by both parties.\n- Severability: If any provision of this Agreement is found unenforceable, the remaining provisions will continue in full force and effect.\n- Assignment: Neither party may assign this Agreement without the prior written consent of the other party, except that the Studio may assign it in connection with a merger, acquisition, or sale of substantially all its assets.\n- Notices: All formal notices under this Agreement must be sent in writing to the contact details provided in Section 1, by email or courier, and are deemed received when acknowledged or, absent acknowledgment, 3 business days after sending.\n- Waiver: A failure by either party to enforce any provision of this Agreement is not a waiver of its right to do so later.\n\n17. Agreement\n\nBy accepting this Agreement online, both parties agree to the terms outlined in it.\n\nFor TUSDIO: Tushaar";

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
      <label>Your signature image (PNG, under 300 KB) <input type="file" id="agSignFile" accept="image/png,image/jpeg"></label>
      <img id="agSignPreview" alt="Saved signature" style="max-height:70px;background:#fff;justify-self:start;padding:6px" hidden>
      <button type="button" id="agPublish" class="save-btn">Publish to clients</button>
      <p id="agMessage" class="save-message"></p>
      <h3>Accepted by</h3>
      <ul id="agList"></ul>
    </div>`);

  const ref = doc(db, "agreements", "current");
  let current;
  try { current = (await getDoc(ref)).data(); }
  catch (error) { console.error(error); $("agMessage").textContent = "Could not load. Check the database rules."; return; }
  $("agTitleInput").value = current?.title || "Client Service Agreement";
  $("agText").value = current?.body || STARTER;

  let signature = current?.signature || "";
  const preview = () => { $("agSignPreview").hidden = !signature; if (signature) $("agSignPreview").src = signature; };
  preview();
  $("agSignFile").onchange = () => {
    const file = $("agSignFile").files[0];
    if (!file) return;
    if (file.size > 300000) { $("agMessage").textContent = "Choose an image under 300 KB."; return; }
    const reader = new FileReader();
    reader.onload = () => { signature = reader.result; preview(); $("agMessage").textContent = "Signature added. Publish to save it."; };
    reader.readAsDataURL(file);
  };

  $("agPublish").onclick = async () => {
    const title = $("agTitleInput").value.trim(), body = $("agText").value.trim();
    if (!title || !body || /\[[^\]]+\]/.test(body)) {
      $("agMessage").textContent = "Fill in the title and replace every [bracket] first."; return;
    }
    const version = (current?.version || 0) + 1;
    try {
      await setDoc(ref, { title, body, signature, version, updatedAt: new Date().toISOString() });
      current = { title, body, signature, version };
      $("agMessage").textContent = `Published version ${version}. Clients will be asked to accept it.`;
    } catch (error) { console.error(error); $("agMessage").textContent = "Could not publish."; }
  };

  onSnapshot(collection(db, "agreement_acceptances"), (snap) => {
    const rows = snap.docs.map((d) => ({ ...d.data(), id: d.id }))
      .sort((a, b) => (b.acceptedAt?.seconds || 0) - (a.acceptedAt?.seconds || 0));
    $("agList").innerHTML = rows.map((r) =>
      `<li>${esc(r.typedName)}, ${esc(r.details?.["Client / business"])} ${esc(r.details?.Phone)} (${esc(r.email)}), version ${esc(r.version)}, ${r.acceptedAt ? esc(r.acceptedAt.toDate().toLocaleDateString("en-GB")) : ""} · <a href="../agreement.html?id=${encodeURIComponent(r.id)}" target="_blank" style="color:#fff;text-decoration:underline">View agreement</a></li>`
    ).join("") || "<li>No one yet.</li>";
  }, (error) => console.error("Acceptances", error));
});
