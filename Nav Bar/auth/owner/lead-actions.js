/* One-tap WhatsApp / email from a lead card, with automatic stage tracking. */
import { db } from "../firebase-config.js";
import { doc, getDoc, updateDoc } from "https://www.gstatic.com/firebasejs/12.12.0/firebase-firestore.js";

const $ = (id) => document.getElementById(id);
const drawer = $("leadEditorDrawer");
const box = $("leadQuickActions");
const whatsapp = $("leadWhatsApp");
const email = $("leadEmailSend");
let current = null;

const day = (offset) =>
  new Date(Date.now() + offset * 86400000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

// Links are filled in when the card opens, so Safari does not block them on tap.
async function fill() {
  box.hidden = true;
  current = null;
  const id = $("leadId").value;
  if (!id || !drawer.classList.contains("show")) return;
  try {
    const snap = await getDoc(doc(db, "leads", id));
    if (!snap.exists() || $("leadId").value !== id) return;
    const lead = snap.data();
    current = { id, status: lead.status || "NEW" };

    const name = lead.company || lead.name || "there";
    const text = lead.message ||
      `Hi ${name}, this is Tushar from TUSDIO. Could we talk about your branding?`;
    const phone = String(lead.phone || "").trim().replace("(0)", "");
    let digits = phone.replace(/\D/g, "").replace(/^0+/, "");
    // Only a number without a country code is taken as Indian
    if (!phone.startsWith("+") && !phone.startsWith("00") && digits.length === 10) digits = "91" + digits;

    whatsapp.hidden = digits.length < 8;
    whatsapp.href = `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
    email.hidden = !lead.email;
    email.href = `mailto:${encodeURIComponent(lead.email || "").replace("%40", "@")}` +
      `?subject=${encodeURIComponent(lead.emailSubject || "A quick idea from TUSDIO")}` +
      `&body=${encodeURIComponent(lead.emailBody || text)}`;
    box.hidden = whatsapp.hidden && email.hidden;
  } catch (error) {
    console.error("Lead actions", error);
  }
}

async function markContacted() {
  if (!current || ["WON", "LOST"].includes(current.status)) return;
  const changes = { lastContactAt: day(0), nextFollowUpAt: day(3), updatedAt: new Date().toISOString() };
  if (current.status === "NEW") changes.status = current.status = "CONTACTED";
  // Update the form too, so pressing Save afterwards keeps these values.
  if (changes.status) $("leadStatus").value = changes.status;
  $("leadLastContact").value = changes.lastContactAt;
  $("leadNextFollowUp").value = changes.nextFollowUpAt;
  try {
    await updateDoc(doc(db, "leads", current.id), changes);
    $("leadSaveMessage").textContent = "Marked as contacted. Follow-up set in 3 days.";
    window.__tusdioRefresh?.("leads");
  } catch (error) {
    console.error(error);
    $("leadSaveMessage").textContent = "Could not update the stage. Change it by hand and save.";
  }
}

whatsapp.addEventListener("click", markContacted);
email.addEventListener("click", markContacted);
new MutationObserver(fill).observe(drawer, { attributes: true, attributeFilter: ["class"] });
