/* =========================================================
   TUSDIO — FREEBIE PAGE
   Complete Freebie Controller
   ========================================================= */

import { auth, db } from "../auth/firebase-config.js";
import {
    onAuthStateChanged,
    signOut
} from "https://www.gstatic.com/firebasejs/12.12.0/firebase-auth.js";
import {
    collection,
    addDoc,
    getDocs,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.12.0/firebase-firestore.js";


/* =========================================================
   NAVBAR
   ========================================================= */

const menuToggle = document.querySelector(".menu-toggle");
const nav = document.querySelector("header nav");

if (menuToggle && nav) {
    menuToggle.addEventListener("click", () => {
        nav.classList.toggle("active");
        const isExpanded = nav.classList.contains("active");
        menuToggle.setAttribute("aria-expanded", String(isExpanded));
        menuToggle.setAttribute("aria-label", isExpanded ? "Close navigation menu" : "Open navigation menu");
        logEvent("freebie_mobile_menu", { action: isExpanded ? "open" : "close" });
    });

    nav.addEventListener("click", (event) => {
        if (!event.target.closest("a")) return;
        nav.classList.remove("active");
        menuToggle.setAttribute("aria-expanded", "false");
        menuToggle.setAttribute("aria-label", "Open navigation menu");
    });
}

const navUserArea = document.getElementById("navUserArea");
const OWNER_EMAIL = "bittukhantusharkhan@gmail.com";

onAuthStateChanged(auth, (user) => {
    if (!navUserArea) return;

    if (user) {
        const name = user.displayName || (user.email ? user.email.split("@")[0] : "User");
        const isOwner = (user.email || "").toLowerCase() === OWNER_EMAIL.toLowerCase();
        const dashboardLink = isOwner ? "../auth/owner/owner.html" : "../auth/users.html";

        navUserArea.innerHTML = `
      <div class="nav-user-box">
        <span class="nav-user-name">${escapeHTML(name)}</span>
        <a href="${dashboardLink}" class="nav-user-btn">Dashboard</a>
        <button id="logoutNavBtn" class="nav-user-btn" type="button">Logout</button>
      </div>
    `;

        const logoutNavBtn = document.getElementById("logoutNavBtn");
        if (logoutNavBtn) {
            logoutNavBtn.addEventListener("click", async () => {
                try {
                    await signOut(auth);
                    window.location.href = "../auth/login.html";
                } catch (error) {
                    console.error("Logout failed:", error);
                }
            });
        }
    } else {
        navUserArea.innerHTML = `<a href="../auth/login.html">Login</a>`;
    }
});


/* =========================================================
   ANALYTICS — Google Analytics only
   ---------------------------------------------------------
   Browsing events (filters, searches, likes, saves, shares,
   scroll depth, session time...) go to Google Analytics via
   gtag. They are NOT written to Firestore: your Firestore
   rules don't allow those collections, and logging every
   click would cost writes and track anonymous visitors.
   Firestore is used only for logins + downloads (below).
   ========================================================= */

function logEvent(name, extra = {}) {
    if (window.gtag) window.gtag("event", name, extra);
}

function logCategoryFilter(category) { logEvent("freebie_category_filter", { category }); }

function logSearchQuery(query, resultsCount) {
    const cleanQuery = String(query || "").trim();
    if (!cleanQuery) return;
    // Do not send the actual search text to analytics; it may contain personal information.
    logEvent("freebie_search", {
        query_length: cleanQuery.length,
        results_count: Number(resultsCount) || 0,
        category: currentFilter || "all"
    });
}

function logLoadMore(category, newVisibleCount) { logEvent("freebie_load_more", { category, newVisibleCount }); }
function logShare(freebieTitle, channel) { logEvent("freebie_share", { freebieTitle, channel }); }
function logLikeToggle(freebieTitle, liked) { logEvent("freebie_like", { freebieTitle, liked }); }
function logSaveToggle(freebieTitle, saved) { logEvent("freebie_save", { freebieTitle, saved }); }
function logOutboundClick(freebieTitle, url) { logEvent("freebie_outbound_click", { freebieTitle, url }); }
function logScrollDepth(percent) { logEvent("freebie_scroll_depth", { percent }); }
function logSessionEnd(seconds) { logEvent("freebie_session_time", { seconds }); }


/* =========================================================
   FREEBIE-PAGE LOGIN LOG (Firestore — allowed by rules)
   ========================================================= */

const FREEBIE_LOGIN_SESSION_PREFIX = "tusdioFreebieLoginLogged_";

async function logFreebieLogin(user) {
    if (!user) return;

    const flagKey = FREEBIE_LOGIN_SESSION_PREFIX + user.uid;
    if (sessionStorage.getItem(flagKey)) return;

    try {
        await addDoc(collection(db, "freebie_logins"), {
            uid: user.uid,
            name: user.displayName || (user.email ? user.email.split("@")[0] : "User"),
            email: user.email || "",
            createdAt: serverTimestamp()
        });
        sessionStorage.setItem(flagKey, "1");
    } catch (error) {
        console.error("Failed to log freebie page login:", error);
    }
}


/* =========================================================
   FREEBIE-PAGE DOWNLOAD LOG (Firestore — allowed by rules)
   ========================================================= */

async function logFreebieDownload(user, freebie) {
    if (!user || !freebie) return;

    try {
        await addDoc(collection(db, "freebie_downloads"), {
            uid: user.uid,
            name: user.displayName || (user.email ? user.email.split("@")[0] : "User"),
            email: user.email || "",
            freebieTitle: freebie.title || "",
            freebieCategory: (freebie.tags && freebie.tags[0]) || "Freebie",
            downloadLink: freebie.download || "",
            createdAt: serverTimestamp()
        });
    } catch (error) {
        console.error("Failed to log freebie download:", error);
    }
}


/* =========================================================
   FUZZY SEARCH (typo tolerance)
   ========================================================= */

function levenshtein(a, b) {
    const m = a.length, n = b.length;
    if (!m) return n;
    if (!n) return m;

    const dp = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
    for (let j = 0; j <= n; j++) dp[0][j] = j;

    for (let i = 1; i <= m; i++) {
        for (let j = 1; j <= n; j++) {
            dp[i][j] = a[i - 1] === b[j - 1]
                ? dp[i - 1][j - 1]
                : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
        }
    }
    return dp[m][n];
}

function matchesFuzzy(text, query) {
    if (!query) return true;
    if (text.includes(query)) return true;

    const words = text.split(/\s+/);
    const qWords = query.split(/\s+/);

    return qWords.every(qw => {
        if (qw.length < 3) return words.some(w => w.startsWith(qw));
        const maxDist = qw.length <= 5 ? 1 : 2;
        return words.some(w => levenshtein(w, qw) <= maxDist || w.includes(qw));
    });
}


/* =========================================================
   DOWNLOAD GATE
   ========================================================= */

let currentUser = null;

onAuthStateChanged(auth, (user) => {
    currentUser = user;
    updateDownloadGateUI();
    if (user) logFreebieLogin(user);
});

function updateDownloadGateUI() {
    const btn = getElement("downloadButton");
    const hint = getElement("downloadLoginHint");
    const label = btn ? btn.querySelector(".download-btn-label") : null;

    if (!btn) return;

    const target = btn.dataset.target || "#";

    if (currentUser) {
        btn.classList.remove("locked");
        btn.href = target;
        btn.target = "_blank";
        if (label) label.textContent = "Get this resource";
        if (hint) hint.classList.remove("visible");
    } else {
        btn.classList.add("locked");
        btn.href = "#";
        btn.removeAttribute("target");
        if (label) label.textContent = "Login to download";
        if (hint) hint.classList.add("visible");
    }
}

function getLoginRedirectUrl() {
    const redirectTarget = `${window.location.pathname}${window.location.hash}`;
    return `../auth/login.html?redirect=${encodeURIComponent(redirectTarget)}`;
}

function setupDownloadGate() {
    const btn = getElement("downloadButton");
    const loginLink = getElement("downloadLoginLink");

    if (btn) {
        btn.addEventListener("click", (event) => {
            if (currentUser) {
                if (currentIndex !== null && freebies[currentIndex]) {
                    logFreebieDownload(currentUser, freebies[currentIndex]);
                    logOutboundClick(freebies[currentIndex].title, freebies[currentIndex].download);
                }
                return;
            }

            event.preventDefault();
            showToast("Login to download this resource");
            window.location.href = getLoginRedirectUrl();
        });
    }

    if (loginLink) {
        loginLink.addEventListener("click", (event) => {
            event.preventDefault();
            window.location.href = getLoginRedirectUrl();
        });
    }
}


/* =========================================================
   FREEBIES DATABASE
   ---------------------------------------------------------
   !! ADD NEW FREEBIES AT THE VERY END OF THIS ARRAY ONLY !!
   The array position (index) is the ID used by share links,
   likes, saves and "recently viewed". Inserting or deleting
   in the middle breaks all of those for existing visitors.
   After adding, run:  node generate-share-pages.js
   ========================================================= */

const freebies = [

    /* SIGNS */
    { title: "Free Modern Concrete Building Mockup", img: "https://mrmockup.com/wp-content/uploads/2025/02/Free-Modern-Concrete-Building-Mockup-02.jpg", extraImg: "https://mrmockup.com/wp-content/uploads/2025/02/Free-Modern-Concrete-Building-Mockup-03.jpg", tags: ["Signs"], download: "https://mrmockup.com/free-modern-concrete-building-mockup/" },
    { title: "Free Concrete Wall on the Office Mockup", img: "https://mrmockup.com/wp-content/uploads/2025/02/Free-Concrete-Wall-on-the-Office-Mockup-02.jpg", extraImg: "https://mrmockup.com/wp-content/uploads/2025/02/Free-Concrete-Wall-on-the-Office-Mockup-03.jpg", tags: ["Signs"], download: "https://mrmockup.com/free-concrete-wall-on-the-office-mockup/" },
    { title: "Free Reception in the Modern Building Mockup", img: "https://mrmockup.com/wp-content/uploads/2024/11/Free-Reception-in-the-Modern-Building-Mockup-02.jpg", extraImg: "https://mrmockup.com/wp-content/uploads/2024/11/Free-Reception-in-the-Modern-Building-Mockup-03.jpg", tags: ["Signs"], download: "https://mrmockup.com/free-reception-in-the-modern-building-mockup/" },
    { title: "Free Corrugated Billboard Mockup", img: "https://unblast.com/wp-content/uploads/2023/10/Corrugated-Billboard-Mockup-1536x1152.jpg", extraImg: "https://unblast.com/wp-content/uploads/2023/10/Corrugated-Billboard-Mockup-2-1536x1382.jpg", tags: ["Signs"], download: "https://unblast.com/corrugated-billboard-mockup/" },
    { title: "Free Sign on Corporate Building Mockup", img: "https://mrmockup.com/wp-content/uploads/2023/02/Mr.Mockup-01-Sign-on-Corporate-Building-Mockup-600x400.jpg", extraImg: "", tags: ["Signs"], download: "https://mrmockup.com/sign-on-corporate-building-mockup/" },
    { title: "Free Containers Mockup", img: "https://mrmockup.com/wp-content/uploads/2022/12/Mr.Mockup-01-Containers-Mockup-600x400.jpg", extraImg: "", tags: ["Signs"], download: "https://mrmockup.com/containers-mockup/" },
    { title: "Free Front Wall Mockup", img: "https://mrmockup.com/wp-content/uploads/2022/09/Mr.Mockup-01-Front-Wall-Mockup-600x400.jpg", extraImg: "", tags: ["Signs"], download: "https://mrmockup.com/front-wall-mockup/" },
    // FIXED: download link now points to the unblast page (was a mrmockup banner-awning link). VERIFY this URL opens the right mockup.
    { title: "Free Acrylic Cube Lightbox Mockup", img: "https://unblast.com/wp-content/uploads/2021/11/Acrylic-Cube-Lightbox-Mockup-1024x768.jpg", extraImg: "https://unblast.com/wp-content/uploads/2021/11/Acrylic-Cube-Lightbox-Mockup-2-1024x768.jpg", tags: ["Signs"], download: "https://unblast.com/free-acrylic-cube-lightbox-mockup-psd/" },
    { title: "Free Realistic Window Signage Mockup", img: "https://unblast.com/wp-content/uploads/2019/06/Window-Signage-Mockup-1024x709.jpg", extraImg: "https://unblast.com/wp-content/uploads/2019/06/Window-Signage-Mockup-2-1024x709.jpg", tags: ["Signs"], download: "https://unblast.com/free-realistic-window-signage-mockup-psd/" },
    { title: "Free Storefront Board Mockup", img: "https://unblast.com/wp-content/uploads/2020/02/Storefront-Board-Mockup-1024x768.jpg", extraImg: "https://unblast.com/wp-content/uploads/2020/02/Storefront-Board-Mockup-2-1024x768.jpg", tags: ["Signs"], download: "https://unblast.com/free-storefront-board-mockup-psd/" },
    { title: "Free Building 3D Logo Signage Mockup", img: "https://unblast.com/wp-content/uploads/2023/05/Building-3D-Logo-Signage-Mockup-1024x932.jpg", extraImg: "https://unblast.com/wp-content/uploads/2023/05/Building-3D-Logo-Signage-Mockup-2-1024x768.jpg", tags: ["Signs"], download: "https://unblast.com/building-3d-logo-signage-mockup-psd/" },
    { title: "Free Light Box Sign Mockup", img: "https://mockuptree.com/wp-content/uploads/edd/2023/07/free-light-sign-psd-mockup-640x427.jpg", extraImg: "", tags: ["Signs"], download: "https://mockuptree.com/free/light-box-sign-mockup/" },

    /* POSTERS */
    { title: "Free Hanging Poster on Wall Mockup", img: "https://mrmockup.com/wp-content/uploads/2025/01/Free-Hanging-Poster-on-Wall-Mockup-02.jpg", extraImg: "https://mrmockup.com/wp-content/uploads/2025/01/Free-Hanging-Poster-on-Wall-Mockup-03.jpg", tags: ["Posters"], download: "https://mrmockup.com/free-hanging-poster-on-wall-mockup/" },
    { title: "Free Poster in Living Room on Wall Mockup", img: "https://mrmockup.com/wp-content/uploads/2024/02/Free-Poster-in-Living-Room-on-Wall-Mockup-02.jpg", extraImg: "https://mrmockup.com/wp-content/uploads/2024/02/Free-Poster-in-Living-Room-on-Wall-Mockup-03.jpg", tags: ["Posters"], download: "https://mrmockup.com/free-poster-in-living-room-on-wall-mockup/" },
    { title: "Free Poster in Livingroom Mockup", img: "https://mrmockup.com/wp-content/uploads/2023/08/Free-Poster-in-Livingroom-Mockup-02.jpg", extraImg: "https://mrmockup.com/wp-content/uploads/2023/08/Free-Poster-in-Livingroom-Mockup-03.jpg", tags: ["Posters"], download: "https://mrmockup.com/free-poster-in-livingroom-mockup/" },
    { title: "Two Posters on Wall Mockup", img: "https://mrmockup.com/wp-content/uploads/2023/03/Mr.Mockup-02-Two-Posters-on-Wall-Mockup.jpg", extraImg: "https://mrmockup.com/wp-content/uploads/2023/03/Mr.Mockup-03-Two-Posters-on-Wall-Mockup.jpg", tags: ["Posters"], download: "https://mrmockup.com/two-posters-on-wall-mockup/" },
    { title: "Free Poster on the Floor Mockup", img: "https://mrmockup.com/wp-content/uploads/2022/09/Mr.Mockup-Square-Poster-on-the-Floor-Mockup-350x350.png", extraImg: "", tags: ["Posters"], download: "https://mrmockup.com/poster-on-the-floor-mockup/" },
    { title: "Free Poster on Brick Wall Mockup", img: "https://mrmockup.com/wp-content/uploads/2022/07/Mr.Mockup-Square-Poster-on-Brick-Wall-Mockup-350x350.jpg", extraImg: "", tags: ["Posters"], download: "https://mrmockup.com/poster-on-brick-wall-mockup/" },
    { title: "Free Twin Modern Interior Posters Mockup", img: "https://unblast.com/wp-content/uploads/2020/01/Twin-Modern-Interior-Posters-Mockup-1024x768.jpg", extraImg: "https://unblast.com/wp-content/uploads/2020/01/Twin-Modern-Interior-Posters-Mockup-2-1024x682.jpg", tags: ["Posters"], download: "https://unblast.com/free-twin-modern-interior-posters-mockup-psd/" },
    { title: "Free Posters in Frames on Old Wall Mockup", img: "https://unblast.com/wp-content/uploads/2024/08/Posters-in-Frames-on-Old-Wall-Mockup-1024x768.jpg", extraImg: "https://unblast.com/wp-content/uploads/2024/08/Posters-in-Frames-on-Old-Wall-Mockup-2-1024x768.jpg", tags: ["Posters"], download: "https://unblast.com/posters-in-frames-on-old-wall-mockup/" },
    { title: "Free Sidewalk Sign Sandwich Board Mockup", img: "https://unblast.com/wp-content/uploads/2024/06/Sidewalk-Sign-Sandwich-Board-Mockup-1024x683.jpg", extraImg: "https://unblast.com/wp-content/uploads/2024/06/Sidewalk-Sign-Sandwich-Board-Mockup-PSD-1024x768.jpg", tags: ["Posters"], download: "https://unblast.com/sidewalk-sign-sandwich-board-mockup/" },
    { title: "Free Metal Three Posters Mockup", img: "https://mockuptree.com/wp-content/uploads/edd/2024/07/Three_Posters_In_Metal_Frames.jpg", extraImg: "", tags: ["Posters"], download: "https://mockuptree.com/free/metal-three-posters-mockup/" },
    { title: "Free Bedroom Poster Mockup", img: "https://mockuptree.com/wp-content/uploads/edd/2024/06/Poster_in_Elegant_Bedroom_Mockup.jpg", extraImg: "https://mockuptree.com/wp-content/uploads/edd/2024/06/Poster_in_Elegant_Bedroom_Mockups.jpg", tags: ["Posters"], download: "https://mockuptree.com/free/bedroom-poster-mockup/" },
    { title: "Free Wooden Wall Vertical Poster Mockup", img: "https://mockuptree.com/wp-content/uploads/edd/2024/01/Free-Wooden-Wall-Vertical-Poster-Mockup.jpg", extraImg: "", tags: ["Posters"], download: "https://mockuptree.com/free/wooden-wall-vertical-poster-mockup/" },
    { title: "Free Street Framed Poster Mockup", img: "https://mockuptree.com/wp-content/uploads/edd/2024/02/Poster_Frames_Mockup.jpg", extraImg: "https://mockuptree.com/wp-content/uploads/edd/2024/02/Poster_Frames_Mockup_PSD.jpg", tags: ["Posters"], download: "https://mockuptree.com/free/street-framed-poster-mockup/" },
    { title: "Free Wall Street Poster Mockup", img: "https://mockuptree.com/wp-content/uploads/edd/2022/09/free-Wall-Street-poster-Mockup.jpg", extraImg: "", tags: ["Posters"], download: "https://mockuptree.com/free/wall-street-poster-mockup/" },
    { title: "Free Window Poster Mockup", img: "https://mockuptree.com/wp-content/uploads/edd/2020/11/Free-window-Poster-MockUp.jpg", extraImg: "", tags: ["Posters"], download: "https://mockuptree.com/free/window-poster-mockup/" },
    { title: "Free Art Gallery Poster Mockup", img: "https://mockuptree.com/wp-content/uploads/edd/2020/06/free-art-gallery-poster-mockup.jpg", extraImg: "", tags: ["Posters"], download: "https://mockuptree.com/free/art-gallery-poster-mockup/" },
    { title: "Free Conference Hall Screen Display Mockup", img: "https://d2pas86kykpvmq.cloudfront.net/uploads/conference_hall_preview_4_721aee619a.avif", extraImg: "", tags: ["Posters"], download: "https://wannathis.one/mockups/conference-hall-screen-display-mockup?from=mockups-free" },
    { title: "Free Dark Conference Hall Wavy Screen Mockup", img: "https://d2pas86kykpvmq.cloudfront.net/uploads/conference_hall_preview_9_833befaa04.avif", extraImg: "", tags: ["Posters"], download: "https://wannathis.one/mockups/dark-conference-hall-wavy-screen-mockup" },
    { title: "Free Wide Conference Hall Screen Mockup", img: "https://d2pas86kykpvmq.cloudfront.net/uploads/conference_hall_preview_1_ad47b1f1ef.avif", extraImg: "", tags: ["Posters"], download: "https://wannathis.one/mockups/wide-conference-hall-screen-mockup" },
    { title: "Free Triple Conference LED Screen Mockup", img: "https://d2pas86kykpvmq.cloudfront.net/uploads/interior_studio_preview_7_a8ce32fcac.avif", extraImg: "", tags: ["Posters"], download: "https://wannathis.one/mockups/triple-conference-led-screen-mockup?from=mockups-free" },

    /* MAGAZINES */
    { title: "Free Horizontal Magazine Mockup", img: "https://mrmockup.com/wp-content/uploads/2024/02/Free-Horizontal-Magazine-Mockup-02.jpg", extraImg: "https://mrmockup.com/wp-content/uploads/2024/02/Free-Horizontal-Magazine-Mockup-03.jpg", tags: ["Magazines"], download: "https://mrmockup.com/free-horizontal-magazine-mockup/" },
    { title: "Free Magazine on Marble Table Mockup", img: "https://mrmockup.com/wp-content/uploads/2023/06/Free-Magazine-on-Marble-Table-Mockup-01-600x400.jpg", extraImg: "https://mrmockup.com/wp-content/uploads/2023/06/Free-Magazine-on-Marble-Table-Mockup-03-1367x2048.jpg", tags: ["Magazines"], download: "https://mrmockup.com/free-magazine-on-marble-table-mockup/" },
    { title: "Free Open Magazine Mockup", img: "https://mrmockup.com/wp-content/uploads/2019/10/Mr.Mockup-01_Open-Magazine-Mockup-600x400.jpg", extraImg: "", tags: ["Magazines"], download: "https://mrmockup.com/open-magazine-mockup/" },
    { title: "Free 4K Magazine Mockup", img: "https://unblast.com/wp-content/uploads/2020/10/4K-Magazine-Mockup-1024x683.jpg", extraImg: "https://unblast.com/wp-content/uploads/2020/10/4K-Magazine-Mockup-2-1-1024x683.jpg", tags: ["Magazines"], download: "https://unblast.com/free-4k-magazine-mockup-psd/" },
    { title: "Free Thick Magazine Mockup", img: "https://unblast.com/wp-content/uploads/2020/08/Thick-Magazine-Mockup-1-1024x682.jpg", extraImg: "https://unblast.com/wp-content/uploads/2020/08/Thick-Magazine-Mockup-2-1024x682.jpg", tags: ["Magazines"], download: "https://unblast.com/free-thick-magazine-mockup-psd/" },
    { title: "Free Magazine Set Mockup", img: "https://unblast.com/wp-content/uploads/2020/05/Magazine-Set-Mockup-1-1024x768.jpg", extraImg: "https://unblast.com/wp-content/uploads/2020/05/Magazine-Mockup-2-1-1024x682.jpg", tags: ["Magazines"], download: "https://unblast.com/free-magazine-set-mockup-psd/" },
    { title: "Free A5 Magazine Mockup", img: "https://unblast.com/wp-content/uploads/2018/11/A5-Magazine-Mockup-4-1024x766.jpg", extraImg: "https://unblast.com/wp-content/uploads/2018/11/A5-Magazine-Mockup-1024x768.jpg", tags: ["Magazines"], download: "https://unblast.com/free-a5-magazine-mockup-psd-2/" },
    { title: "Free Magazine on Blocks", img: "https://unblast.com/wp-content/uploads/2024/12/Magazine-on-Blocks-Mockup-1024x1024.jpg", extraImg: "", tags: ["Magazines"], download: "https://unblast.com/magazine-on-blocks-mockup/" },
    { title: "Free Softcover Mockup on Leather Chair", img: "https://d2pas86kykpvmq.cloudfront.net/uploads/softcover_books_preview_2_50e61ddf83.avif", extraImg: "", tags: ["Magazines"], download: "https://wannathis.one/mockups/softcover-mockup-on-leather-chair?from=mockups-free" },
    { title: "Free Paper and Business Card Mockup with Paper Clip", img: "https://ls-graphics-directus-direct.b-cdn.net/assets/808a078c-f471-4bad-9c1e-f510d38b2f9a?width=1700&format=webp&quality=90", extraImg: "", tags: ["Magazines"], download: "https://www.ls.graphics/assets/free-paper-and-business-card-mockup-with-paper-clip" },

    /* BILLBOARDS */
    { title: "Free Outdoor Wide Billboard Mockup", img: "https://mrmockup.com/wp-content/uploads/2024/09/Free-Outdoor-Wide-Billboard-Mockup-02.jpg", extraImg: "https://mrmockup.com/wp-content/uploads/2024/09/Free-Outdoor-Wide-Billboard-Mockup-03.jpg", tags: ["BillBoards"], download: "https://mrmockup.com/free-outdoor-wide-billboard-mockup/" },
    { title: "Free Art Museum Banner Mockups", img: "https://mrmockup.com/wp-content/uploads/2024/05/Free-Art-Museum-Banner-Mockups-02.jpg", extraImg: "https://mrmockup.com/wp-content/uploads/2024/05/Free-Art-Museum-Banner-Mockups-03.jpg", tags: ["BillBoards"], download: "https://mrmockup.com/free-art-museum-banner-mockups/" },
    { title: "Free Standard Size Billboard Mockup", img: "https://unblast.com/wp-content/uploads/2023/11/standard-size-billboard-mockup-1024x684.jpg", extraImg: "https://unblast.com/wp-content/uploads/2023/11/standard-size-billboard-mockup-psd-1024x684.jpg", tags: ["BillBoards"], download: "https://unblast.com/standard-size-billboard-mockup/" },
    { title: "Free Curved Building Billboard Mockup", img: "https://unblast.com/wp-content/uploads/2020/07/Curved-Building-Billboard-Mockup-1-1024x682.jpg", extraImg: "https://unblast.com/wp-content/uploads/2020/07/Curved-Building-Billboard-Mockup-2-1024x682.jpg", tags: ["BillBoards"], download: "https://unblast.com/free-curved-building-billboard-mockup-psd/" },
    { title: "Free Downtown Billboard Mockup", img: "https://unblast.com/wp-content/uploads/2018/05/Downtown-Billboard-Mockup-300x243.jpg", extraImg: "", tags: ["BillBoards"], download: "https://unblast.com/free-downtown-billboard-mockup/" },
    { title: "Free Sky Billboard Mockup", img: "https://unblast.com/wp-content/uploads/2019/12/Sky-Billboard-Mockup-1-1536x1024.jpg", extraImg: "https://unblast.com/wp-content/uploads/2019/12/Sky-Billboard-Mockup-2-1536x1024.jpg", tags: ["BillBoards"], download: "https://unblast.com/free-sky-billboard-mockup-psd/" },
    { title: "Large Billboard Mockup", img: "https://mockuptree.com/wp-content/uploads/edd/2024/12/Free_Billboard_Mockups.jpg", extraImg: "https://mockuptree.com/wp-content/uploads/edd/2024/12/Free_Billboard_Mockup.jpg", tags: ["BillBoards"], download: "https://mockuptree.com/free/large-billboard-mockup/" },
    { title: "Free Standard Billboard Mockup", img: "https://unblast.com/wp-content/uploads/2019/07/Standard-Billboard-Mockup-1024x682.jpg", extraImg: "https://unblast.com/wp-content/uploads/2019/07/Standard-Billboard-Mockup-2-1024x682.jpg", tags: ["BillBoards"], download: "https://unblast.com/free-standard-billboard-mockup-psd/" },
    { title: "Free Outdoor Advertising Billboard Mockup", img: "https://unblast.com/wp-content/uploads/2018/06/Outdoor-Billboard-Mockup-1024x743.jpg", extraImg: "", tags: ["BillBoards"], download: "https://unblast.com/free-outdoor-advertising-billboard-mockup-psd/" },
    { title: "Free NYC Billboard Mockup", img: "https://mockuptree.com/wp-content/uploads/edd/2024/06/nyc-billboard-mockup.jpg", extraImg: "", tags: ["BillBoards"], download: "https://mockuptree.com/free/nyc-billboard-mockup/" },
    { title: "Free Horizontal Billboard Mockup", img: "https://mockuptree.com/wp-content/uploads/edd/2020/06/Free-horizontal-billboard-mockup.jpg", extraImg: "", tags: ["BillBoards"], download: "https://mockuptree.com/free/horizontal-billboard-mockup/" },
    { title: "Free Triple Billboard Mockup", img: "https://mockuptree.com/wp-content/uploads/edd/2021/10/Free-Triple_Billboard_Mockup.jpg", extraImg: "", tags: ["BillBoards"], download: "https://mockuptree.com/free/triple-billboard-mockup-psd/" },
    { title: "Free Outdoor Billboard Mockup", img: "https://ls-graphics-directus-direct.b-cdn.net/assets/38fbf41d-c59c-4f89-bc76-fc7a6f78c652?width=1700&format=webp&quality=90", extraImg: "", tags: ["BillBoards"], download: "https://www.ls.graphics/assets/free-billboard-mockup" },
    { title: "Free Metal Billboard Mockup", img: "https://cdn.cosmos.so/8f5024ea-2a18-401d-85cf-aa13fed0fa8b?format=webp", extraImg: "", tags: ["BillBoards"], download: "https://www.mockupcloud.com/free/metal-billboard-mockup" },
    { title: "Free Digital Screen Advertising Mockup", img: "https://cdn.cosmos.so/bd6218ce-5df7-4255-9f0b-ac475acf6692?format=webp&w=2048", extraImg: "", tags: ["BillBoards"], download: "https://www.mockupcloud.com/free/digital-screen-advertising-mockup" },
    // TODO: img below is a PAGE url, not an image url -> card shows the fallback tile. Replace with a real .jpg/.webp link.
    { title: "Free Display Screen Mockup", img: "https://www.mockupcloud.com/free/display-screen-mockup-free-sample", extraImg: "", tags: ["BillBoards"], download: "https://www.mockupcloud.com/free/display-screen-mockup-free-sample" },

    /* COSMETICS */
    { title: "Free Above Each Other Cosmetic Jars Mockup", img: "https://unblast.com/wp-content/uploads/2022/10/Above-Each-Other-Cosmetic-Jars-Mockup-1024x870.jpg", extraImg: "https://unblast.com/wp-content/uploads/2022/10/Above-Each-Other-Cosmetic-Jars-Mockup-2-1024x1024.jpg", tags: ["Cosmetics"], download: "https://unblast.com/above-each-other-cosmetic-jars-mockup-psd/" },
    { title: "Free Cosmetics Tube Mockup", img: "https://unblast.com/wp-content/uploads/2022/06/Cosmetics-Tube-Mockup-1024x1024.jpg", extraImg: "https://unblast.com/wp-content/uploads/2022/06/Cosmetics-Tube-Mockup-2-1024x1024.jpg", tags: ["Cosmetics"], download: "https://unblast.com/free-cosmetics-tube-mockup-psd/" },
    { title: "Free Transparent Perfume Bottle Mockup", img: "https://mrmockup.com/wp-content/uploads/2025/02/Free-Transparent-Perfume-Bottle-Mockup-02.jpg", extraImg: "https://mrmockup.com/wp-content/uploads/2025/02/Free-Transparent-Perfume-Bottle-Mockup-03.jpg", tags: ["Cosmetics"], download: "https://mrmockup.com/free-transparent-perfume-bottle-mockup/" },
    { title: "Free Cosmetic Packaging Mockup", img: "https://mockuptree.com/wp-content/uploads/edd/2025/02/Cosmetic-Mockup-Set-1536x1064.jpg", extraImg: "https://mockuptree.com/wp-content/uploads/edd/2025/02/Cosmetic-Mockup-Sets.jpg", tags: ["Cosmetics"], download: "https://mockuptree.com/free/cosmetic-packaging-mockup-psd/" },
    { title: "Free Beauty Bottle Mockup", img: "https://unblast.com/wp-content/uploads/2021/10/Beauty-Bottle-Mockup-1024x1024.jpg", extraImg: "https://unblast.com/wp-content/uploads/2021/10/Beauty-Bottle-Mockup-2-1024x1024.jpg", tags: ["Cosmetics"], download: "https://unblast.com/free-beauty-bottle-mockup-psd/" },
    { title: "Free In Hand Product Box Mockup", img: "https://unblast.com/wp-content/uploads/2023/05/In-Hand-Product-Box-Mockup-.jpg", extraImg: "https://unblast.com/wp-content/uploads/2023/05/In-Hand-Product-Box-Mockup-2-1092x1536.jpg", tags: ["Cosmetics"], download: "https://unblast.com/in-hand-product-box-mockup-psd/" },
    { title: "Free Dispenser Bottle Mockup", img: "https://unblast.com/wp-content/uploads/2021/06/Dispenser-Bottle-Mockup-1024x768.jpg", extraImg: "https://unblast.com/wp-content/uploads/2021/06/Dispenser-Bottle-Mockup-2-1024x768.jpg", tags: ["Cosmetics"], download: "https://unblast.com/free-dispenser-bottle-mockup-psd/" },
    { title: "Free Bottle & Tube Cosmetic Mockup", img: "https://mockuptree.com/wp-content/uploads/edd/2022/05/Free_Bottle_and_Tube_Mockup.jpg", extraImg: "", tags: ["Cosmetics"], download: "https://mockuptree.com/free/bottle-tube-cosmetic-mockup/" },
    // TODO: img below is a PAGE url, not an image url -> fallback tile. Replace with a real image link.
    { title: "Free Stylish Cream Tube Mockup", img: "https://www.ls.graphics/assets/free-stylish-cream-tube-mockup", extraImg: "", tags: ["Cosmetics"], download: "https://www.ls.graphics/assets/free-stylish-cream-tube-mockup" },
    // TODO: img below is a PAGE url, not an image url -> fallback tile. Replace with a real image link.
    { title: "Free Kaolin Cosmetic Scene Mockup", img: "https://www.ls.graphics/assets/kaolin-scene-04", extraImg: "", tags: ["Cosmetics"], download: "https://www.ls.graphics/assets/kaolin-scene-04" }

    // ADD NEW FREEBIES BELOW THIS LINE (after adding a comma to the entry above)

];


/* =========================================================
   SEO: inject ItemList JSON-LD from live data
   ========================================================= */

function injectItemListSchema() {
    const itemListElement = freebies.slice(0, 40).map((item, i) => ({
        "@type": "ListItem",
        "position": i + 1,
        "name": item.title,
        "url": buildShareUrl(freebies.indexOf(item))
    }));

    const schema = {
        "@context": "https://schema.org",
        "@type": "CollectionPage",
        "name": "Free Mockups & High-Quality Design Resources",
        "description": "A curated collection of free high-quality mockups for posters, billboards, signage, magazines and cosmetics.",
        "mainEntity": {
            "@type": "ItemList",
            "itemListElement": itemListElement
        }
    };

    const script = document.createElement("script");
    script.type = "application/ld+json";
    script.textContent = JSON.stringify(schema);
    document.head.appendChild(script);
}


/* =========================================================
   DESCRIPTION SYSTEM
   ========================================================= */

function createDescription(item) {
    const category = item.tags && item.tags.length ? item.tags[0] : "design";

    return `Explore this free ${category.toLowerCase()} resource and use it to present your creative work in a more realistic and professional way.

Perfect for designers, agencies, students and creatives who want to experiment with visual concepts, presentations and client projects.

This resource is sourced from the original creator, and TUSDIO is simply guiding you to the original download page.

Want to bring your ideas to life?

Contact TUSDIO and let's make your story live.`;
}


/* =========================================================
   SHARE URL BUILDER
   ========================================================= */

const SHARE_BASE_URL = "https://tusdio.online/freebie/share";

function buildShareUrl(index) {
    if (index >= 1000) return `${window.location.origin}${window.location.pathname}#freebie-${index}`;
    return `${SHARE_BASE_URL}/${index}/`;
}


/* =========================================================
   STATE
   ========================================================= */

let currentFilter = "all";
let currentSearch = "";
let currentIndex = null;
let showSavedOnly = false;
let searchDebounce = null;
let currentSort = "default";
let currentView = "grid";

const PAGE_SIZE = 12;
let visibleCount = PAGE_SIZE;
let lastFilteredList = [];

/* New uploads ("Just added" strip + "New" tab) */
let detailPushes = 0;          // history entries pushed while viewing details
let uploadedOrder = [];        // every uploaded freebie index, newest first
let recentUploadIds = [];      // the latest uploads shown in the strip / "New" tab
const RECENT_UPLOAD_LIMIT = 12;


/* =========================================================
   STORAGE
   ========================================================= */

const STORAGE_KEYS = {
    liked: "tusdioLikedFreebies",
    saved: "tusdioSavedFreebies",
    recent: "tusdioRecentFreebies",
    sort: "tusdioSortPref",
    view: "tusdioViewPref"
};

function getStoredArray(key) {
    try {
        const value = JSON.parse(localStorage.getItem(key));
        return Array.isArray(value) ? value : [];
    } catch {
        return [];
    }
}

function setStoredArray(key, array) {
    try { localStorage.setItem(key, JSON.stringify(array)); } catch { /* storage full / blocked */ }
}

function isLiked(index) { return getStoredArray(STORAGE_KEYS.liked).includes(String(index)); }
function isSaved(index) { return getStoredArray(STORAGE_KEYS.saved).includes(String(index)); }

function isRecentUpload(index) { return recentUploadIds.includes(index); }


/* =========================================================
   SAFE HTML
   ========================================================= */

function escapeHTML(value) {
    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

// Only real web links (and data images for previews) are accepted from uploaded
// records, so a bad record can't inject a javascript: URL.
function safeHttpUrl(url, allowDataImage = false) {
    const raw = String(url || "").trim();
    if (!raw) return "";
    if (allowDataImage && /^data:image\//i.test(raw)) return raw;
    try {
        const u = new URL(raw, window.location.href);
        return (u.protocol === "http:" || u.protocol === "https:") ? u.href : "";
    } catch {
        return "";
    }
}

function toMs(value) {
    if (!value) return 0;
    if (typeof value.toMillis === "function") return value.toMillis();
    if (typeof value.seconds === "number") return value.seconds * 1000;
    const ms = typeof value === "number" ? value : Date.parse(value);
    return Number.isNaN(ms) ? 0 : ms;
}


/* =========================================================
   TOASTS
   ========================================================= */

function showToast(message) {
    const container = document.getElementById("toastContainer");
    if (!container) return;

    const toast = document.createElement("div");
    toast.className = "toast";
    toast.textContent = message;
    container.appendChild(toast);

    requestAnimationFrame(() => toast.classList.add("show"));

    setTimeout(() => {
        toast.classList.remove("show");
        setTimeout(() => toast.remove(), 300);
    }, 2200);
}


/* =========================================================
   IMAGE FALLBACK
   ========================================================= */

function imageFallback(img) {
    img.addEventListener("load", () => img.classList.add("loaded"));

    img.onerror = function () {
        this.onerror = null;
        this.src =
            "data:image/svg+xml;charset=UTF-8," +
            encodeURIComponent(`
                <svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800">
                    <rect width="1200" height="800" fill="#f0f0f0"/>
                    <text x="600" y="400" text-anchor="middle" dominant-baseline="middle"
                          fill="#999" font-size="34" font-family="Arial">TUSDIO FREEBIE</text>
                </svg>
            `);
        this.classList.add("loaded");
    };
}

function getElement(id) { return document.getElementById(id); }


/* =========================================================
   SKELETON
   ========================================================= */

function renderSkeleton(container, count = 6) {
    container.innerHTML = "";
    for (let i = 0; i < count; i++) {
        const sk = document.createElement("div");
        sk.className = "freebie-skeleton";
        sk.innerHTML = `<div class="sk-image"></div><div class="sk-line"></div>`;
        container.appendChild(sk);
    }
}


/* =========================================================
   CARD BUILDER (shared by grid + similar)
   ========================================================= */

function buildCard(item, index, extraClass = "") {
    const card = document.createElement("article");

    card.className = `freebie ${extraClass}`.trim();
    card.dataset.id = index;
    card.dataset.tags = item.tags.join(",");
    card.setAttribute("tabindex", "0");
    card.setAttribute("role", "button");
    card.setAttribute("aria-label", `View ${item.title}`);

    const liked = isLiked(index);
    const saved = isSaved(index);

    card.innerHTML = `
        <div class="freebie-image-wrap">
            <img src="${escapeHTML(item.img)}" alt="${escapeHTML(item.title)}" loading="lazy">
            <div class="freebie-card-overlay"><span class="freebie-view">View</span></div>
            ${isRecentUpload(index) ? `<span class="new-badge">New</span>` : ""}
            <div class="freebie-card-actions">
                <button type="button" class="freebie-action like-action ${liked ? "liked" : ""}"
                    data-action="like" data-id="${index}" aria-label="${liked ? "Unlike" : "Like"} ${escapeHTML(item.title)}">
                    ${liked ? "♥" : "♡"}
                </button>
                <button type="button" class="freebie-action save-action ${saved ? "saved" : ""}"
                    data-action="save" data-id="${index}" aria-label="${saved ? "Remove from saved" : "Save"} ${escapeHTML(item.title)}">
                    ${saved ? "✓" : "＋"}
                </button>
            </div>
        </div>
        <div class="freebie-content">
            <h3>${escapeHTML(item.title)}</h3>
            <div class="freebie-meta">
                <span>FREE</span>
                <span>${escapeHTML(item.tags[0] || "Freebie")}</span>
            </div>
        </div>
    `;

    const image = card.querySelector("img");
    if (image) imageFallback(image);

    card.addEventListener("click", (event) => {
        if (event.target.closest(".freebie-action")) return;
        openFreebieDetails(index);
    });

    card.addEventListener("keydown", (event) => {
        if ((event.key === "Enter" || event.key === " ") && !event.target.closest(".freebie-action")) {
            event.preventDefault();
            openFreebieDetails(index);
        }
    });

    return card;
}


/* =========================================================
   SORTING
   ========================================================= */

function sortFreebies(list) {
    const arr = [...list];

    // Uploaded freebies always float to the top, newest upload first.
    const rank = ({ index }) => {
        const r = uploadedOrder.indexOf(index);
        return r === -1 ? Infinity : r;
    };
    const uploadsFirst = (a, b) => {
        const ra = rank(a), rb = rank(b);
        return ra === rb ? 0 : ra - rb;
    };

    switch (currentSort) {
        case "az":
            return arr.sort((a, b) => a.item.title.localeCompare(b.item.title));
        case "za":
            return arr.sort((a, b) => b.item.title.localeCompare(a.item.title));
        case "category":
            return arr.sort((a, b) => (a.item.tags[0] || "").localeCompare(b.item.tags[0] || ""));
        case "newest":
            return arr.sort((a, b) => uploadsFirst(a, b) || (b.index - a.index));
        default:
            return arr.sort(uploadsFirst);
    }
}


/* =========================================================
   LOAD FREEBIES
   ========================================================= */

function loadFreebies(filterTag = currentFilter, searchTerm = currentSearch, resetPage = true) {
    const container = getElement("freebiesContainer");
    if (!container) return;

    const filterChanged = filterTag !== currentFilter || searchTerm !== currentSearch;
    currentFilter = filterTag;
    currentSearch = searchTerm;

    if (resetPage && filterChanged) visibleCount = PAGE_SIZE;

    const query = searchTerm.trim().toLowerCase();

    let filtered = freebies
        .map((item, index) => ({ item, index }))
        .filter(({ item, index }) => {
            if (showSavedOnly && !isSaved(index)) return false;

            const matchesCategory =
                showSavedOnly ||
                filterTag === "all" ||
                (filterTag === "new" ? isRecentUpload(index) : item.tags.includes(filterTag));

            const searchableText = [item.title, ...(item.tags || [])].join(" ").toLowerCase();
            const matchesSearch = !query || matchesFuzzy(searchableText, query);

            return matchesCategory && matchesSearch;
        });

    filtered = sortFreebies(filtered);
    lastFilteredList = filtered;

    container.innerHTML = "";
    updateResultsCount(filtered.length);

    if (!filtered.length) {
        container.innerHTML = `
            <div class="freebie-empty">
                <div class="freebie-empty-icon">×</div>
                <h3>${showSavedOnly ? "Nothing saved yet" : "No freebies found"}</h3>
                <p>${showSavedOnly ? "Tap the + on any card to save it for later." : "Try another search or category."}</p>
                <button type="button" id="resetFiltersBtn">${showSavedOnly ? "Browse all resources" : "Reset filters"}</button>
            </div>
        `;
        const resetBtn = getElement("resetFiltersBtn");
        if (resetBtn) resetBtn.addEventListener("click", resetFreebieFilters);
        renderLoadMore(0, 0);
        return;
    }

    const visible = filtered.slice(0, visibleCount);
    visible.forEach(({ item, index }) => {
        container.appendChild(buildCard(item, index));
    });

    renderLoadMore(visible.length, filtered.length);
}

function renderLoadMore(shownCount, totalCount) {
    const wrap = getElement("loadMoreWrap");
    const caption = getElement("loadMoreCaption");
    if (!wrap) return;

    if (shownCount >= totalCount || totalCount === 0) {
        wrap.hidden = true;
        return;
    }

    wrap.hidden = false;
    if (caption) caption.textContent = `Showing ${shownCount} of ${totalCount} mockups`;
}

function setupLoadMore() {
    const btn = getElement("loadMoreBtn");
    if (!btn) return;

    btn.addEventListener("click", () => {
        visibleCount += PAGE_SIZE;
        loadFreebies(currentFilter, currentSearch, false);
        logLoadMore(currentFilter, visibleCount);
    });
}


/* =========================================================
   RESULTS COUNT
   ========================================================= */

let lastZeroResultState = null;
function updateResultsCount(count) {
    const el = getElement("resultsCount");
    if (!el) return;

    const isEmpty = Number(count) === 0;
    if (isEmpty !== lastZeroResultState) {
        if (isEmpty) logEvent("freebie_no_results", {
            category: currentFilter || "all",
            has_search: Boolean(currentSearch)
        });
        lastZeroResultState = isEmpty;
    }

    if (showSavedOnly) {
        el.textContent = `${count} saved resource${count === 1 ? "" : "s"}`;
        return;
    }

    if (currentFilter === "all" && !currentSearch) {
        el.textContent = "All resources";
        return;
    }

    el.textContent = `${count} result${count === 1 ? "" : "s"}`;
}


/* =========================================================
   SEARCH
   ========================================================= */

function setupSearch() {
    const searchInput = getElement("freebieSearch");
    const clearBtn = getElement("clearSearch");

    if (!searchInput) return;

    searchInput.addEventListener("input", function () {
        clearTimeout(searchDebounce);
        const value = this.value;
        if (clearBtn) clearBtn.hidden = !value;
        searchDebounce = setTimeout(() => {
            visibleCount = PAGE_SIZE;
            loadFreebies(currentFilter, value, false);
            logSearchQuery(value, lastFilteredList.length);
        }, 250);
    });

    if (clearBtn) {
        clearBtn.addEventListener("click", () => {
            searchInput.value = "";
            clearBtn.hidden = true;
            searchInput.focus();
            visibleCount = PAGE_SIZE;
            loadFreebies(currentFilter, "", false);
        });
    }

    document.addEventListener("keydown", (event) => {
        if (event.key !== "/") return;
        const active = document.activeElement;
        const isTyping = active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.tagName === "SELECT" || active.isContentEditable);
        if (isTyping) return;
        event.preventDefault();
        searchInput.focus();
    });
}


/* =========================================================
   SORT & VIEW
   ========================================================= */

function setupSort() {
    const select = getElement("sortSelect");
    if (!select) return;

    const stored = localStorage.getItem(STORAGE_KEYS.sort);
    if (stored) {
        currentSort = stored;
        select.value = stored;
    }

    select.addEventListener("change", () => {
        currentSort = select.value;
        try { localStorage.setItem(STORAGE_KEYS.sort, currentSort); } catch { /* ignore */ }
        logEvent("freebie_sort", { sort_method: currentSort, category: currentFilter || "all" });
        visibleCount = PAGE_SIZE;
        loadFreebies(currentFilter, currentSearch, false);
    });
}

function setupViewToggle() {
    const gridBtn = getElement("viewGridBtn");
    const listBtn = getElement("viewListBtn");
    const container = getElement("freebiesContainer");
    if (!gridBtn || !listBtn || !container) return;

    const stored = localStorage.getItem(STORAGE_KEYS.view);
    if (stored === "list") applyView("list");

    gridBtn.addEventListener("click", () => applyView("grid"));
    listBtn.addEventListener("click", () => applyView("list"));

    function applyView(view) {
        currentView = view;
        try { localStorage.setItem(STORAGE_KEYS.view, view); } catch { /* ignore */ }
        logEvent("freebie_view_change", { view });
        container.classList.toggle("list-view", view === "list");
        gridBtn.classList.toggle("active", view === "grid");
        listBtn.classList.toggle("active", view === "list");
        gridBtn.setAttribute("aria-pressed", String(view === "grid"));
        listBtn.setAttribute("aria-pressed", String(view === "list"));
    }
}


/* =========================================================
   CATEGORY / SAVED FILTER
   ========================================================= */

function filterFreebies(tag) {
    showSavedOnly = false;
    currentFilter = tag || "all";
    visibleCount = PAGE_SIZE;
    loadFreebies(currentFilter, currentSearch, false);
    updateFilterButtons();
    logCategoryFilter(currentFilter);
}

function toggleSavedView() {
    showSavedOnly = !showSavedOnly;
    logEvent("freebie_saved_filter", { enabled: showSavedOnly });
    visibleCount = PAGE_SIZE;
    loadFreebies(currentFilter, currentSearch, false);
    updateFilterButtons();
}

function updateFilterButtons() {
    document.querySelectorAll(".filter-btn[data-filter]").forEach(button => {
        if (button.id === "savedToggle") {
            button.classList.toggle("active", showSavedOnly);
            return;
        }
        button.classList.toggle("active", !showSavedOnly && button.dataset.filter === currentFilter);
    });
}

function resetFreebieFilters() {
    currentFilter = "all";
    currentSearch = "";
    showSavedOnly = false;
    visibleCount = PAGE_SIZE;

    const input = getElement("freebieSearch");
    const clearBtn = getElement("clearSearch");
    if (input) input.value = "";
    if (clearBtn) clearBtn.hidden = true;

    loadFreebies("all", "", false);
    updateFilterButtons();
}

/* Click on a "Top categories" card or a footer category link */
function heroFilterClick(event) {
    event.preventDefault();
    // Footer / hero category links must work while a detail page is open.
    const detailsEl = getElement("freebieDetails");
    if (detailsEl && detailsEl.style.display === "block") closeDetails();
    filterFreebies(event.currentTarget.dataset.heroFilter);
    const grid = getElement("freebiesContainer");
    if (grid) grid.scrollIntoView({ behavior: "smooth", block: "start" });
}

function setupFilters() {
    document.querySelectorAll(".filter-btn[data-filter]").forEach(button => {
        if (button.id === "savedToggle") {
            button.addEventListener("click", toggleSavedView);
            return;
        }
        button.addEventListener("click", () => filterFreebies(button.dataset.filter));
    });

    document.querySelectorAll("[data-hero-filter]").forEach(link => {
        link.addEventListener("click", heroFilterClick);
    });
}


/* =========================================================
   RECENTLY VIEWED + LIKED STRIPS
   ========================================================= */

function addToRecentlyViewed(index) {
    let recent = getStoredArray(STORAGE_KEYS.recent).map(Number);
    recent = recent.filter(i => i !== index);
    recent.unshift(index);
    recent = recent.slice(0, 6);
    setStoredArray(STORAGE_KEYS.recent, recent);
    renderRecentlyViewed();
}

function buildStripCard(index, extraClass = "", badge = "") {
    const item = freebies[index];
    const card = document.createElement("article");
    card.className = `recent-card ${extraClass}`.trim();
    card.setAttribute("tabindex", "0");
    card.setAttribute("role", "button");
    card.setAttribute("aria-label", `View ${item.title}`);

    card.innerHTML = `
        <div class="recent-thumb">
            <img src="${escapeHTML(item.img)}" alt="${escapeHTML(item.title)}" loading="lazy">
            ${badge}
        </div>
        <h4>${escapeHTML(item.title)}</h4>
    `;

    const image = card.querySelector("img");
    if (image) imageFallback(image);

    card.addEventListener("click", () => openFreebieDetails(index));
    card.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openFreebieDetails(index);
        }
    });

    return card;
}

function renderRecentlyViewed() {
    const section = getElement("recentlyViewedSection");
    const strip = getElement("recentlyViewedGrid");
    if (!section || !strip) return;

    const recent = getStoredArray(STORAGE_KEYS.recent).map(Number).filter(i => freebies[i]);

    if (!recent.length) {
        section.hidden = true;
        return;
    }

    section.hidden = false;
    strip.innerHTML = "";
    recent.forEach(index => strip.appendChild(buildStripCard(index)));
}

function renderLikedFreebies() {
    const section = getElement("likedFreebiesSection");
    const strip = getElement("likedFreebiesGrid");
    if (!section || !strip) return;

    const liked = getStoredArray(STORAGE_KEYS.liked).map(Number).filter(i => freebies[i]);

    if (!liked.length) {
        section.hidden = true;
        return;
    }

    section.hidden = false;
    strip.innerHTML = "";
    liked.forEach(index => strip.appendChild(buildStripCard(index, "liked-card", `<span class="liked-badge">♥</span>`)));
}

function updateLikedCount() {
    document.querySelectorAll("[data-liked-count]").forEach(element => {
        element.textContent = getStoredArray(STORAGE_KEYS.liked).length;
    });
}


/* =========================================================
   NEW UPLOADS ("Just added" strip + "New" tab)
   ========================================================= */

function renderNewUploads() {
    const section = getElement("newUploadsSection");
    const strip = getElement("newUploadsGrid");
    if (!section || !strip) return;

    const ids = recentUploadIds.filter(i => freebies[i]);
    if (!ids.length) {
        section.hidden = true;
        return;
    }

    section.hidden = false;
    strip.innerHTML = "";
    ids.forEach(i => strip.appendChild(buildStripCard(i, "new-card", `<span class="new-badge">New</span>`)));

    const count = getElement("newUploadsCount");
    if (count) count.textContent = `(${ids.length})`;

    const viewAll = getElement("newUploadsViewAll");
    if (viewAll) {
        viewAll.onclick = () => {
            filterFreebies("new");
            const grid = getElement("freebiesContainer");
            if (grid) grid.scrollIntoView({ behavior: "smooth", block: "start" });
        };
    }
}


/* =========================================================
   CATEGORIES (filter buttons, "Top categories" cards, footer)
   ---------------------------------------------------------
   Everything here follows the freebies that actually exist,
   so a category you add, rename or empty in the Freebie
   Manager is reflected on this page automatically.
   ========================================================= */

let categoryImages = {};   // lowercase category name -> picture saved in the Freebie Manager

const CATEGORY_DEFAULT_IMAGES = {
    posters: "https://mrmockup.com/wp-content/uploads/2025/01/Free-Hanging-Poster-on-Wall-Mockup-02.jpg",
    billboards: "https://mrmockup.com/wp-content/uploads/2024/09/Free-Outdoor-Wide-Billboard-Mockup-02.jpg",
    signs: "https://mrmockup.com/wp-content/uploads/2025/02/Free-Modern-Concrete-Building-Mockup-02.jpg",
    magazines: "https://mrmockup.com/wp-content/uploads/2024/02/Free-Horizontal-Magazine-Mockup-02.jpg",
    cosmetics: "https://unblast.com/wp-content/uploads/2022/10/Above-Each-Other-Cosmetic-Jars-Mockup-1024x870.jpg"
};
const CATEGORY_LABELS = { BillBoards: "Billboards" };
const CATEGORY_ORDER = ["Posters", "BillBoards", "Signs", "Magazines", "Cosmetics"];
const catLabel = (name) => CATEGORY_LABELS[name] || name;

// Every category that currently has at least one freebie (starter ones first)
function liveCategories() {
    const seen = new Map();
    freebies.forEach((item) => {
        const tag = item && item.tags && item.tags[0];
        if (tag && !seen.has(String(tag).toLowerCase())) seen.set(String(tag).toLowerCase(), tag);
    });
    const rank = (n) => {
        const i = CATEGORY_ORDER.findIndex((c) => c.toLowerCase() === n.toLowerCase());
        return i === -1 ? 999 : i;
    };
    return [...seen.values()].sort((a, b) => rank(a) - rank(b));
}

function firstImageOf(cat) {
    const item = freebies.find((f) => f && f.img && f.tags && String(f.tags[0]).toLowerCase() === cat.toLowerCase());
    return item ? item.img : "";
}

// "Top categories" cards: picture saved in manager -> starter picture -> first freebie of that category
function renderTopCategories() {
    const grid = document.querySelector(".category-grid");
    const cats = liveCategories();
    if (!grid || !cats.length) return;

    grid.innerHTML = "";
    cats.forEach((cat) => {
        const key = cat.toLowerCase();
        const fallback = firstImageOf(cat);
        const src = categoryImages[key] || CATEGORY_DEFAULT_IMAGES[key] || fallback;

        const a = document.createElement("a");
        a.className = "category-card";
        a.href = `#${encodeURIComponent(cat)}`;
        a.dataset.heroFilter = cat;

        const img = document.createElement("img");
        img.alt = `${catLabel(cat)} mockups`;
        img.loading = "lazy";
        img.onerror = () => { img.onerror = null; if (fallback) img.src = fallback; };
        if (src) img.src = src;

        const label = document.createElement("span");
        label.textContent = catLabel(cat);

        a.append(img, label);
        a.addEventListener("click", heroFilterClick);
        grid.appendChild(a);
    });
}

// Footer "Browse categories" list follows the same categories
function syncFooterCategories() {
    const first = document.querySelector(".footer-col a[data-hero-filter]");
    const ul = first && first.closest("ul");
    if (!ul) return;

    ul.innerHTML = "";
    liveCategories().forEach((cat) => {
        const li = document.createElement("li");
        const a = document.createElement("a");
        a.href = `#${encodeURIComponent(cat)}`;
        a.dataset.heroFilter = cat;
        a.textContent = catLabel(cat);
        a.addEventListener("click", heroFilterClick);
        li.appendChild(a);
        ul.appendChild(li);
    });
}

// Filter buttons: add one for each category in use, remove ones that no longer exist,
// and show the "New" tab only when there is something new.
function syncCategoryButtons() {
    const wrap = getElement("filterWrapper");
    const savedBtn = getElement("savedToggle");
    if (!wrap || !savedBtn) return;

    const cats = liveCategories();
    const wanted = new Set(cats);

    wrap.querySelectorAll(".filter-btn[data-filter]").forEach((b) => {
        const f = b.dataset.filter;
        if (f === "all" || f === "new" || f === "saved") return;
        if (!wanted.has(f)) {
            if (currentFilter === f) currentFilter = "all";
            b.remove();
        }
    });

    const known = new Set([...wrap.querySelectorAll(".filter-btn[data-filter]")].map((b) => b.dataset.filter));
    cats.forEach((tag) => {
        if (known.has(tag)) return;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "filter-btn";
        btn.dataset.filter = tag;
        btn.innerHTML = `${escapeHTML(catLabel(tag))} <span class="count" data-category-count="${escapeHTML(tag)}"></span>`;
        btn.addEventListener("click", () => filterFreebies(tag));
        wrap.insertBefore(btn, savedBtn);
    });

    const newBtn = wrap.querySelector('.filter-btn[data-filter="new"]');
    if (newBtn) newBtn.hidden = !recentUploadIds.length;
}


/* =========================================================
   OPEN DETAILS
   ========================================================= */

function openFreebieDetails(index) {
    const freebie = freebies[index];
    if (!freebie) return;

    const wasOpen = !!getElement("freebieDetails") && getElement("freebieDetails").style.display === "block";

    currentIndex = index;
    logEvent("freebie_resource_view", {
        resource_title: freebie.title || "Untitled",
        resource_category: (freebie.tags && freebie.tags[0]) || "Uncategorized",
        resource_id: index
    });

    const browse = getElement("freebieBrowse");
    const details = getElement("freebieDetails");
    if (!details) return;

    const title = getElement("detailTitle");
    const image = getElement("detailImage");
    const description = getElement("detailDescription");
    const download = getElement("downloadButton");
    const extraContainer = getElement("extraImageContainer");
    const extraImage = getElement("detailExtraImage");

    if (title) title.textContent = freebie.title;

    if (image) {
        image.src = freebie.img;
        image.alt = freebie.title;
        imageFallback(image);
    }

    if (description) description.textContent = freebie.desc || createDescription(freebie);

    if (download) {
        download.dataset.target = freebie.download;
        download.rel = "noopener noreferrer";
        updateDownloadGateUI();
    }

    if (extraContainer && extraImage) {
        if (freebie.extraImg) {
            extraContainer.style.display = "block";
            extraImage.src = freebie.extraImg;
            extraImage.alt = `${freebie.title} preview`;
            imageFallback(extraImage);
        } else {
            extraContainer.style.display = "none";
        }
    }

    updateDetailTags(freebie);
    updateDetailActions(index);
    loadSimilarFreebies(freebie.tags, index);
    addToRecentlyViewed(index);

    if (browse) browse.style.display = "none";
    details.style.display = "block";
    details.setAttribute("aria-hidden", "false");

    document.title = `${freebie.title} — Free Mockup | TUSDIO`;

    // don't stack duplicate history entries if the hash is already this item
    if (window.location.hash !== `#freebie-${index}`) {
        if (wasOpen && detailPushes === 0) {
            history.replaceState({ freebie: index, depth: 0 }, "", `#freebie-${index}`);
        } else {
            detailPushes += 1;
            history.pushState({ freebie: index, depth: detailPushes }, "", `#freebie-${index}`);
        }
    }

    window.scrollTo({ top: 0, behavior: "smooth" });

    const backBtn = details.querySelector(".back-btn");
    if (backBtn) backBtn.focus({ preventScroll: true });
}


/* =========================================================
   DETAIL TAGS
   ========================================================= */

function updateDetailTags(item) {
    const container = getElement("detailTags");
    if (!container) return;
    container.innerHTML = "";
    (item.tags || []).forEach(tag => {
        const span = document.createElement("span");
        span.textContent = tag;
        container.appendChild(span);
    });
}


/* =========================================================
   DETAIL ACTIONS (like / save / share)
   ========================================================= */

function updateDetailActions(index) {
    const likeBtn = getElement("detailLikeBtn");
    const saveBtn = getElement("detailSaveBtn");

    if (likeBtn) {
        likeBtn.classList.toggle("liked", isLiked(index));
        likeBtn.setAttribute("aria-pressed", String(isLiked(index)));
        likeBtn.onclick = () => {
            toggleLike(index);
            likeBtn.classList.toggle("liked", isLiked(index));
        };
    }

    if (saveBtn) {
        saveBtn.classList.toggle("saved", isSaved(index));
        saveBtn.setAttribute("aria-pressed", String(isSaved(index)));
        saveBtn.onclick = () => {
            toggleSave(index);
            saveBtn.classList.toggle("saved", isSaved(index));
        };
    }

    closeSharePopover();
}


/* =========================================================
   SHARE POPOVER
   ========================================================= */

function updateShareLinks(index) {
    const freebie = freebies[index];
    if (!freebie) return;

    const url = buildShareUrl(index);
    const title = freebie.title;

    const linkInput = getElement("shareLinkInput");
    if (linkInput) linkInput.value = url;

    const wa = getElement("shareWhatsapp");
    if (wa) {
        wa.href = `https://wa.me/?text=${encodeURIComponent(title + " — " + url)}`;
        wa.onclick = () => logShare(title, "whatsapp");
    }

    const tw = getElement("shareTwitter");
    if (tw) {
        tw.href = `https://twitter.com/intent/tweet?url=${encodeURIComponent(url)}&text=${encodeURIComponent(title)}`;
        tw.onclick = () => logShare(title, "twitter");
    }

    const em = getElement("shareEmail");
    if (em) {
        em.href = `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(title + "\n" + url)}`;
        em.onclick = () => logShare(title, "email");
    }

    const moreBtn = getElement("shareMore");
    if (moreBtn) {
        moreBtn.hidden = !navigator.share;
        moreBtn.onclick = async () => {
            try {
                await navigator.share({ title, url });
                logShare(title, "native");
                closeSharePopover();
            } catch { /* cancelled */ }
        };
    }
}

function openSharePopover() {
    const popover = getElement("sharePopover");
    const btn = getElement("detailShareBtn");
    if (!popover || !btn || currentIndex === null) return;

    updateShareLinks(currentIndex);
    popover.hidden = false;
    requestAnimationFrame(() => popover.classList.add("open"));
    btn.classList.add("open");
    btn.setAttribute("aria-expanded", "true");
}

function closeSharePopover() {
    const popover = getElement("sharePopover");
    const btn = getElement("detailShareBtn");
    if (!popover || popover.hidden) return;

    popover.classList.remove("open");
    if (btn) {
        btn.classList.remove("open");
        btn.setAttribute("aria-expanded", "false");
    }

    setTimeout(() => {
        if (!popover.classList.contains("open")) popover.hidden = true;
    }, 220);
}

function setupSharePopover() {
    const btn = getElement("detailShareBtn");
    const popover = getElement("sharePopover");
    const closeBtn = getElement("shareCloseBtn");
    const copyBtn = getElement("shareCopyBtn");
    const linkInput = getElement("shareLinkInput");

    if (btn) {
        btn.addEventListener("click", (event) => {
            event.stopPropagation();
            if (popover && popover.classList.contains("open")) {
                closeSharePopover();
            } else {
                openSharePopover();
            }
        });
    }

    if (closeBtn) closeBtn.addEventListener("click", closeSharePopover);

    if (copyBtn && linkInput) {
        copyBtn.addEventListener("click", async () => {
            if (currentIndex !== null && freebies[currentIndex]) {
                logShare(freebies[currentIndex].title, "copy_link");
            }
            try {
                await navigator.clipboard.writeText(linkInput.value);
            } catch {
                linkInput.select();
                try { document.execCommand("copy"); } catch { /* ignore */ }
            }

            const label = copyBtn.querySelector(".share-copy-label");
            copyBtn.classList.add("copied");
            if (label) label.textContent = "Copied";
            showToast("Link copied");

            setTimeout(() => {
                copyBtn.classList.remove("copied");
                if (label) label.textContent = "Copy";
            }, 1600);
        });
    }

    document.addEventListener("click", (event) => {
        if (!popover || popover.hidden) return;
        if (popover.contains(event.target) || (btn && btn.contains(event.target))) return;
        closeSharePopover();
    });

    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && popover && !popover.hidden) closeSharePopover();
    });
}


/* =========================================================
   LIKE / SAVE
   ========================================================= */

function toggleLike(index) {
    const liked = getStoredArray(STORAGE_KEYS.liked);
    const id = String(index);
    const nowLiked = !liked.includes(id);

    setStoredArray(STORAGE_KEYS.liked, nowLiked ? [...liked, id] : liked.filter(item => item !== id));
    showToast(nowLiked ? "Added to likes" : "Removed from likes");
    loadFreebies(currentFilter, currentSearch, false);
    renderRecentlyViewed();
    renderLikedFreebies();
    updateLikedCount();
    logLikeToggle(freebies[index] ? freebies[index].title : "", nowLiked);
}

function toggleSave(index) {
    const saved = getStoredArray(STORAGE_KEYS.saved);
    const id = String(index);
    const nowSaved = !saved.includes(id);

    setStoredArray(STORAGE_KEYS.saved, nowSaved ? [...saved, id] : saved.filter(item => item !== id));
    showToast(nowSaved ? "Saved for later" : "Removed from saved");
    updateSavedCount();
    loadFreebies(currentFilter, currentSearch, false);
    renderRecentlyViewed();
    logSaveToggle(freebies[index] ? freebies[index].title : "", nowSaved);
}

function updateSavedCount() {
    const el = getElement("savedCount");
    if (el) el.textContent = getStoredArray(STORAGE_KEYS.saved).length;
}


/* =========================================================
   CARD ACTION EVENTS (event delegation)
   ========================================================= */

document.addEventListener("click", event => {
    const button = event.target.closest(".freebie-action");
    if (!button) return;

    const index = Number(button.dataset.id);
    if (button.dataset.action === "like") toggleLike(index);
    if (button.dataset.action === "save") toggleSave(index);
});


/* =========================================================
   SIMILAR FREEBIES
   ========================================================= */

function loadSimilarFreebies(tags, currentItemIndex) {
    const container = getElement("similarFreebies");
    if (!container) return;

    container.innerHTML = "";

    const similar = freebies
        .map((item, index) => ({ item, index }))
        .filter(({ item, index }) => index !== currentItemIndex && item.tags.some(tag => tags.includes(tag)))
        .slice(0, 6);

    if (!similar.length) {
        container.innerHTML = `<p class="no-similar">No similar freebies yet.</p>`;
        return;
    }

    similar.forEach(({ item, index }) => {
        container.appendChild(buildCard(item, index, "similar-freebie"));
    });
}


/* =========================================================
   CLOSE DETAILS
   ========================================================= */

function closeDetails(updateHistory = true) {
    const browse = getElement("freebieBrowse");
    const details = getElement("freebieDetails");
    if (!details) return;

    closeSharePopover();

    details.style.display = "none";
    details.setAttribute("aria-hidden", "true");

    if (browse) browse.style.display = "";

    currentIndex = null;
    document.title = "Free Mockups & High-Quality Design Resources — TUSDIO Freebies";

    // Walk history back past every detail page we pushed, instead of pushing a
    // new entry (which made the Back button re-open the detail you just closed).
    const steps = detailPushes;
    detailPushes = 0;

    if (updateHistory && window.location.hash) {
        if (steps > 0) history.go(-steps);
        else history.replaceState({}, "", window.location.pathname + window.location.search);
    }
}

window.closeDetails = closeDetails;


/* =========================================================
   BROWSER BACK BUTTON
   ========================================================= */

window.addEventListener("popstate", (event) => {
    const hash = window.location.hash;

    if (hash.startsWith("#freebie-")) {
        const index = Number(hash.replace("#freebie-", ""));
        if (Number.isInteger(index) && freebies[index]) {
            detailPushes = (event.state && event.state.depth) || 0;
            openFreebieDetails(index);
        }
    } else {
        detailPushes = 0;
        closeDetails(false);
    }
});


/* =========================================================
   ESCAPE KEY
   ========================================================= */

document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
        const details = getElement("freebieDetails");
        if (details && details.style.display !== "none" && details.style.display !== "") {
            closeDetails();
        }
    }
});


/* =========================================================
   FREEBIE / CATEGORY COUNTS
   ========================================================= */

function updateFreebieCount() {
    document.querySelectorAll("[data-freebie-count]").forEach(element => {
        element.textContent = freebies.filter(Boolean).length;
    });
}

function updateCategoryCounts() {
    const live = freebies.filter(Boolean);
    document.querySelectorAll("[data-category-count]").forEach(element => {
        const category = element.dataset.categoryCount;
        if (category === "all") element.textContent = live.length;
        else if (category === "new") element.textContent = recentUploadIds.length;
        else element.textContent = live.filter(item => item.tags.includes(category)).length;
    });
}


/* =========================================================
   BACK TO TOP
   ========================================================= */

function setupBackToTop() {
    const btn = getElement("backToTop");
    if (!btn) return;

    window.addEventListener("scroll", () => {
        const visible = window.scrollY > 700;
        btn.hidden = false;
        btn.classList.toggle("visible", visible);
    }, { passive: true });

    btn.addEventListener("click", () => {
        window.scrollTo({ top: 0, behavior: "smooth" });
    });
}


/* =========================================================
   SCROLL DEPTH + SESSION TIME (Google Analytics only)
   ========================================================= */

function setupScrollDepthTracking() {
    const milestones = [25, 50, 75, 100];
    const logged = new Set();

    window.addEventListener("scroll", () => {
        const scrollTop = window.scrollY;
        const docHeight = document.documentElement.scrollHeight - window.innerHeight;
        if (docHeight <= 0) return;

        const percent = Math.round((scrollTop / docHeight) * 100);

        milestones.forEach(m => {
            if (percent >= m && !logged.has(m)) {
                logged.add(m);
                logScrollDepth(m);
            }
        });
    }, { passive: true });
}

function setupSessionTracking() {
    let activeSince = document.visibilityState === "visible" ? Date.now() : null;
    let activeMilliseconds = 0;
    let sent = false;

    function pauseSession() {
        if (activeSince !== null) {
            activeMilliseconds += Date.now() - activeSince;
            activeSince = null;
        }
    }

    function resumeSession() {
        if (!sent && activeSince === null && document.visibilityState === "visible") {
            activeSince = Date.now();
        }
    }

    function sendSession() {
        if (sent) return;
        pauseSession();
        sent = true;
        logSessionEnd(Math.round(activeMilliseconds / 1000));
    }

    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") pauseSession();
        else resumeSession();
    });
    window.addEventListener("pagehide", sendSession);
}


/* =========================================================
   URL HASH ON LOAD
   ========================================================= */

function openHashFreebie() {
    const hash = window.location.hash;
    if (!hash.startsWith("#freebie-")) return;

    const index = Number(hash.replace("#freebie-", ""));
    if (Number.isInteger(index) && freebies[index]) {
        setTimeout(() => openFreebieDetails(index), 100);
    }
}


/* =========================================================
   UPLOADED FREEBIES (from the freebie manager / Firestore)
   ========================================================= */

async function loadUploadedFreebies() {
    try {
        const snap = await getDocs(collection(db, "freebies"));
        const uploaded = [];

        snap.forEach((d) => {
            const f = d.data();

            // Picture for a "Top categories" card (saved from the Freebie Manager)
            if (f.categoryImage && f.category) {
                const catImg = safeHttpUrl(f.img, true);
                if (catImg) categoryImages[String(f.category).toLowerCase()] = catImg;
                return;
            }

            // Edits / hides of the built-in freebies (the array above) made in the Freebie Manager.
            // The array positions never change, so share links, likes and saves keep working.
            if (Number.isInteger(f.builtinIndex)) {
                const i = f.builtinIndex;
                if (!freebies[i] || i >= 1000) return;

                if (f.hidden || f.deleted) {
                    delete freebies[i];            // leaves a hole; every list on this page skips holes
                    return;
                }

                const item = freebies[i];
                if (f.title) item.title = String(f.title);
                if (f.category) item.tags = [String(f.category)];
                const dl = safeHttpUrl(f.download);
                if (dl) item.download = dl;
                const img = safeHttpUrl(f.img, true);
                if (img) item.img = img;
                if (f.extraImg !== undefined) item.extraImg = safeHttpUrl(f.extraImg, true);
                if (f.desc !== undefined) item.desc = String(f.desc || "");
                return;
            }

            if (f.hidden || f.deleted || !Number.isInteger(f.num) || f.num < 1000) return;

            // Only accept real web links so a bad record can't inject a javascript: URL.
            const img = safeHttpUrl(f.img, true);
            const download = safeHttpUrl(f.download);
            if (!f.title || !img || !download) return;

            freebies[f.num] = {
                title: f.title,
                img,
                extraImg: safeHttpUrl(f.extraImg, true),
                desc: f.desc || "",
                tags: [f.category || "Freebie"],
                download,
                uploaded: true,
                uploadedAt: toMs(f.createdAt || f.uploadedAt)
            };
            uploaded.push(f.num);
        });

        // Newest upload first. Falls back to the upload number when no date was saved.
        uploaded.sort((a, b) => (freebies[b].uploadedAt - freebies[a].uploadedAt) || (b - a));
        uploadedOrder = uploaded;
        recentUploadIds = uploaded.slice(0, RECENT_UPLOAD_LIMIT);
    } catch (error) {
        console.error("Failed to load uploaded freebies:", error);
        return;
    }

    syncCategoryButtons();
    renderTopCategories();
    syncFooterCategories();
    console.log("Category images from manager:", categoryImages);

    updateFreebieCount();
    updateCategoryCounts();
    updateFilterButtons();
    loadFreebies(currentFilter, currentSearch, false);
    renderNewUploads();
    renderRecentlyViewed();
    renderLikedFreebies();
    if (Number(window.location.hash.replace("#freebie-", "")) >= 1000) openHashFreebie();
}

/* =========================================================
   INITIALIZE
   ========================================================= */

document.addEventListener("DOMContentLoaded", () => {
    const container = getElement("freebiesContainer");
    if (container) renderSkeleton(container);

    setupSearch();
    setupFilters();
    setupSort();
    setupViewToggle();
    setupBackToTop();
    setupSharePopover();
    setupDownloadGate();
    setupLoadMore();

    updateFreebieCount();
    updateCategoryCounts();
    updateSavedCount();
    renderRecentlyViewed();
    renderLikedFreebies();
    updateLikedCount();
    injectItemListSchema();
    setupScrollDepthTracking();
    setupSessionTracking();

    loadFreebies(currentFilter, currentSearch, false);
    updateFilterButtons();

    openHashFreebie();
    loadUploadedFreebies();
});
