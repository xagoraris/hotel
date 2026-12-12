// Tablet δωματίου: πληροφορίες ξενοδοχείου και αιτήματα υπηρεσιών (transfer, yachting κ.λπ.).

const MOBILE = document.body.classList.contains("mobile");  // κινητό πελάτη μέσω QR δωματίου (room.html?r=…)
const QR = MOBILE ? (new URLSearchParams(location.search).get("r") || "").trim() : "";
const TOKEN_KEY = MOBILE ? "hotel_guest_token" : "hotel_tablet_token";
const QR_KEY = "hotel_guest_qr";
const LANG_KEY = "hotel_tablet_lang";
const TV = document.body.classList.contains("tv");   // έκδοση τηλεόρασης (tv.html): τηλεχειριστήριο αντί για αφή
// Μέσα στην εφαρμογή Samsung (tizen-app): μόνο εκεί υπάρχει το κουμπί «Τηλεόραση», γιατί μόνο η εφαρμογή μπορεί να γυρίσει στα κανάλια.
const TV_HOST = TV && window.parent !== window && /[?&]host=tizen\b/.test(location.search);
let hostSynced = false;
function hostSend(cmd) { try { window.parent.postMessage({ hotel: cmd }, "*"); } catch (e) {} }
const IDLE_MS = 120000;     // επιστροφή στην αρχική μετά από 2' αδράνειας
const REFRESH_MS = 60000;   // ανανέωση δεδομένων (π.χ. νέος πελάτης μετά από check-in)

const KINDS = {
  transfer:   { icon: "🚐", el: "Transfer", en: "Transfers" },
  rental:     { icon: "🚗", el: "Ενοικίαση αυτοκινήτου & ATV", en: "Car & ATV rental" },
  yachting:   { icon: "⛵", el: "Yachting & κρουαζιέρες", en: "Yachting & cruises" },
  tour:       { icon: "🗺️", el: "Εκδρομές", en: "Tours" },
  spa:        { icon: "💆", el: "Spa & ευεξία", en: "Spa & wellness" },
  restaurant: { icon: "🍽️", el: "Εστιατόριο", en: "Restaurant" },
  other:      { icon: "✨", el: "Άλλες υπηρεσίες", en: "Other services" }
};

const TT = {
  el: {
    welcome: "Καλώς ήρθατε", welcomeName: n => `Καλώς ήρθατε, ${n}`, room: n => `Δωμάτιο ${n}`,
    wifi: "Wi‑Fi", network: "Δίκτυο", password: "Κωδικός", stay: "Η διαμονή σας", checkout: d => `Αναχώρηση: ${d}`,
    checkoutTime: t => `Check-out έως ${t}`, reception: "Ρεσεψιόν", info: "Πληροφορίες", services: "Υπηρεσίες",
    myRequests: "Τα αιτήματά μου", noRequests: "Δεν έχετε στείλει αιτήματα ακόμη.", tapToBook: "Πατήστε για κράτηση",
    onRequest: "Τιμή κατόπιν επικοινωνίας", perPerson: "/ άτομο", book: "Αίτημα κράτησης",
    date: "Ημερομηνία", time: "Ώρα", persons: "Άτομα", notes: "Σχόλια (προαιρετικό)", direction: "Διαδρομή",
    directions: { to_airport: "Προς αεροδρόμιο", from_airport: "Από αεροδρόμιο", to_port: "Προς λιμάνι", from_port: "Από λιμάνι", other: "Άλλη διαδρομή" },
    flight: "Αριθμός πτήσης / πλοίου", destination: "Προορισμός / σημείο παραλαβής", send: "Αποστολή αιτήματος", cancel: "Ακύρωση",
    sentTitle: "Το αίτημά σας στάλθηκε!", sentText: "Η ρεσεψιόν θα το επιβεβαιώσει σύντομα. Μπορείτε να δείτε την κατάσταση στα «Τα αιτήματά μου».",
    home: "Αρχική", status: { new: "Στάλθηκε", confirmed: "Επιβεβαιώθηκε", done: "Ολοκληρώθηκε", cancelled: "Ακυρώθηκε" },
    noGuest: "Οι κρατήσεις υπηρεσιών είναι διαθέσιμες μετά το check-in. Για οτιδήποτε, επικοινωνήστε με τη ρεσεψιόν.",
    confirmCancel: "Ακύρωση αυτού του αιτήματος;", estPrice: "Εκτιμώμενη τιμή",
    pairTitle: "Σύνδεση οθόνης", pairText: "Αριθμός δωματίου και PIN οθονών (από τη διαχείριση: Tablet → Συσκευές).", pair: "Σύνδεση",
    roomNo: "Αριθμός δωματίου", pin: "PIN", useCode: "Έχω κωδικό σύνδεσης", useRoom: "Με αριθμό δωματίου", codeText: "Πληκτρολογήστε τον κωδικό σύνδεσης από την εφαρμογή διαχείρισης.",
    loginText: "Για την ασφάλειά σας, επιβεβαιώστε τη διαμονή σας με το email της κράτησης (ή το επώνυμό σας).",
    surname: "Email κράτησης", enter: "Είσοδος", noQr: "Σκανάρετε το QR code που βρίσκεται στο δωμάτιό σας.",
    errors: { ERR_CODE: "Λάθος ή ληγμένος κωδικός.", ERR_PIN: "Λάθος αριθμός δωματίου ή PIN.", ERR_NO_PIN: "Δεν έχει οριστεί PIN οθονών. Ορίστε τον στη διαχείριση (Tablet → Συσκευές).", ERR_LOGIN: "Τα στοιχεία δεν ταιριάζουν με τη διαμονή σε αυτό το δωμάτιο. Δοκιμάστε όπως είναι γραμμένο στην κράτηση ή ρωτήστε τη ρεσεψιόν.",
      ERR_LOCKED: "Πολλές προσπάθειες. Δοκιμάστε ξανά σε λίγα λεπτά ή ρωτήστε τη ρεσεψιόν.", ERR_QR: "Μη έγκυρο QR code. Ρωτήστε τη ρεσεψιόν.", ERR_NO_GUEST: "Οι κρατήσεις υπηρεσιών είναι διαθέσιμες μετά το check-in.", ERR_SERVICE: "Η υπηρεσία δεν είναι διαθέσιμη.",
      ERR_PERSONS: "Μη έγκυρος αριθμός ατόμων.", ERR_DATE: "Μη έγκυρη ημερομηνία.", ERR_NOTES: "Τα σχόλια είναι πολύ μεγάλα.", ERR_DETAILS: "Μη έγκυρα στοιχεία.",
      ERR_TOO_MANY: "Έχετε ήδη πολλά αιτήματα σε αναμονή. Επικοινωνήστε με τη ρεσεψιόν.", ERR_CANNOT_CANCEL: "Το αίτημα δεν μπορεί πλέον να ακυρωθεί.",
      required: "Συμπληρώστε ημερομηνία και ώρα.", net: "Πρόβλημα σύνδεσης. Δοκιμάστε ξανά.", generic: "Κάτι πήγε στραβά. Δοκιμάστε ξανά." }
  },
  en: {
    welcome: "Welcome", welcomeName: n => `Welcome, ${n}`, room: n => `Room ${n}`,
    wifi: "Wi‑Fi", network: "Network", password: "Password", stay: "Your stay", checkout: d => `Departure: ${d}`,
    checkoutTime: t => `Check-out by ${t}`, reception: "Reception", info: "Information", services: "Services",
    myRequests: "My requests", noRequests: "You haven't sent any requests yet.", tapToBook: "Tap to book",
    onRequest: "Price on request", perPerson: "/ person", book: "Booking request",
    date: "Date", time: "Time", persons: "Guests", notes: "Comments (optional)", direction: "Route",
    directions: { to_airport: "To the airport", from_airport: "From the airport", to_port: "To the port", from_port: "From the port", other: "Other route" },
    flight: "Flight / ferry number", destination: "Destination / pick-up point", send: "Send request", cancel: "Cancel",
    sentTitle: "Your request has been sent!", sentText: "Our reception will confirm it shortly. You can check its status in “My requests”.",
    home: "Home", status: { new: "Sent", confirmed: "Confirmed", done: "Completed", cancelled: "Cancelled" },
    noGuest: "Service bookings are available after check-in. For anything you need, please contact the reception.",
    confirmCancel: "Cancel this request?", estPrice: "Estimated price",
    pairTitle: "Connect screen", pairText: "Room number and screen PIN (management app: Tablet → Devices).", pair: "Connect",
    roomNo: "Room number", pin: "PIN", useCode: "I have a pairing code", useRoom: "Use room number", codeText: "Enter the pairing code from the management app.",
    loginText: "For your security, please confirm your stay with the email address of your booking (or your surname).",
    surname: "Booking email", enter: "Continue", noQr: "Please scan the QR code in your room.",
    errors: { ERR_CODE: "Wrong or expired code.", ERR_PIN: "Wrong room number or PIN.", ERR_NO_PIN: "No screen PIN has been set. Set it in the management app (Tablet → Devices).", ERR_LOGIN: "These details don't match the current stay in this room. Try it exactly as on the booking or ask the reception.",
      ERR_LOCKED: "Too many attempts. Please try again in a few minutes or ask the reception.", ERR_QR: "Invalid QR code. Please ask the reception.", ERR_NO_GUEST: "Service bookings are available after check-in.", ERR_SERVICE: "This service is not available.",
      ERR_PERSONS: "Invalid number of guests.", ERR_DATE: "Invalid date.", ERR_NOTES: "Comments are too long.", ERR_DETAILS: "Invalid details.",
      ERR_TOO_MANY: "You already have many pending requests. Please contact the reception.", ERR_CANNOT_CANCEL: "This request can no longer be cancelled.",
      required: "Please choose a date and time.", net: "Connection problem. Please try again.", generic: "Something went wrong. Please try again." }
  }
};

let token = null;
try {
  token = localStorage.getItem(TOKEN_KEY);
  // Κινητό: άλλο QR (άλλο δωμάτιο/ξενοδοχείο) σημαίνει νέα επιβεβαίωση.
  if (MOBILE && QR && localStorage.getItem(QR_KEY) !== QR) { token = null; localStorage.removeItem(TOKEN_KEY); }
} catch (e) {}
// Εφαρμογή Samsung: το token το φυλάει η ίδια η εφαρμογή (μόνιμα) και μας το δίνει στο #t=…,
// γιατί η αποθήκευση μέσα στο πλαίσιο δεν κρατιέται όταν κλείνει η τηλεόραση.
if (TV_HOST) {
  const mt = /[#&]t=([^&]+)/.exec(location.hash);
  if (mt) token = decodeURIComponent(mt[1]);
}
// Μοναδικός κωδικός της τηλεόρασης (από την εφαρμογή Samsung): με αυτόν η TV ξαναβρίσκει μόνη της το δωμάτιό της.
function hashParam(k) { const m = new RegExp("[#&]" + k + "=([^&]*)").exec(location.hash); return m ? decodeURIComponent(m[1]) : ""; }
const DEVICE = TV_HOST ? hashParam("d") : "";
const DEV_INFO = { mac: TV_HOST ? hashParam("m") : "", ip: TV_HOST ? hashParam("i") : "", model: TV_HOST ? hashParam("mo") : "" };
if (DEVICE) token = null;   // η τηλεόραση παίρνει πάντα φρέσκο token από το μητρώο (αντιστοίχιση από τη διαχείριση)
let resumeTried = false, helloTimer = null, reHello = false;
// Ρωτάμε το μητρώο: σε ποιο δωμάτιο ανήκει αυτή η τηλεόραση;
async function screenHello() {
  try {
    const r = must(await sb.rpc("screen_hello", { p_device: DEVICE, p_mac: DEV_INFO.mac || null, p_ip: DEV_INFO.ip || null, p_model: DEV_INFO.model || null }));
    if (r && r.assigned && r.token) return r.token;
    if (r && r.mac && !DEV_INFO.mac) DEV_INFO.mac = r.mac;
  } catch (e) {
    // παλιά βάση χωρίς μητρώο
    try { return must(await sb.rpc("screen_resume", { p_device: DEVICE })) || null; } catch (e2) {}
  }
  return null;
}
if (TV_HOST && location.hash) { try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {} }
let lang = (() => {
  try { const v = localStorage.getItem(LANG_KEY); if (v) return v; } catch (e) {}
  return MOBILE && /^el\b/i.test(navigator.language || "") ? "el" : "en";
})();
let data = null;
let view = { name: "home" };
const t = () => TT[lang];
// Σειρά κατηγοριών όπως στη βάση (admin_stats): το «category» καταγράφεται με τον αύξοντα αριθμό.
const KIND_ORDER = ["transfer", "rental", "yachting", "tour", "spa", "restaurant", "other"];
// Στατιστικά χρήσης: μόνο συγκεντρωτικοί μετρητές, χωρίς στοιχεία πελάτη. Σφάλματα αγνοούνται.
function track(event, ref) {
  if (!token) return;
  try { sb.rpc("track_event", { p_token: token, p_event: event, p_ref: ref || 0, p_device: TV ? "tv" : MOBILE ? "qr" : "tablet" }).then(() => {}, () => {}); } catch (e) {}
}
let openDay = null;
// Χρώματα / λογότυπο του ξενοδοχείου.
function applyBrand(h) {
  if (!h) return;
  const root = document.body.style;   // το --tb-ink ορίζεται στο body.tablet, οπότε εκεί το αλλάζουμε
  if (h.brand_color) { root.setProperty("--tb-ink", h.brand_color); root.setProperty("--primary", h.brand_color); root.setProperty("--primary-ink", "#fff"); }
  if (h.accent_color) root.setProperty("--accent", h.accent_color);
  // Φωτογραφία του ξενοδοχείου σε όλο το φόντο.
  const cover = safeUrl(h.cover_image_url);
  let bgEl = $("#tbBg");
  if (cover) {
    if (!bgEl) { bgEl = document.createElement("div"); bgEl.id = "tbBg"; document.body.insertBefore(bgEl, document.body.firstChild); }
    const css = `url("${cover.replace(/"/g, "%22")}")`;
    if (bgEl.style.backgroundImage !== css) bgEl.style.backgroundImage = css;
    document.body.classList.add("photo");
  } else { if (bgEl) bgEl.remove(); document.body.classList.remove("photo"); }
  const title = $(".tb-title");
  let img = $("#tbLogo");
  const url = safeUrl(h.logo_url);
  if (url && title) {
    if (!img) { img = document.createElement("img"); img.id = "tbLogo"; img.className = "tb-logo"; img.alt = ""; title.parentNode.insertBefore(img, title); }
    if (img.getAttribute("src") !== url) img.src = url;
  } else if (img) img.remove();
}
const L = (o, base) => (lang === "en" && o[base + "_en"]) || o[base + "_el"] || "";
const must = ({ data, error }) => { if (error) throw error; return data; };

function errText(e) {
  const m = (e && e.message) || String(e || "");
  if (t().errors[m]) return t().errors[m];
  if (TD[lang].errors[m]) return TD[lang].errors[m];
  if (m.includes("Failed to fetch")) return t().errors.net;
  console.error(e);
  return t().errors.generic;
}
const safeUrl = u => (typeof u === "string" && /^https:\/\//i.test(u.trim())) ? u.trim() : null;
const bg = (el, url) => { const u = safeUrl(url); if (el && u) el.style.backgroundImage = `url(${JSON.stringify(u)})`; };
const fmtDate = s => D.fmt(s, lang, { weekday: "long", day: "numeric", month: "long" });
const eur = n => new Intl.NumberFormat(lang === "el" ? "el-GR" : "en-GB", { style: "currency", currency: "EUR", maximumFractionDigits: 2 }).format(Number(n || 0));
function priceLabel(s) {
  if (s.price_unit === "on_request" || s.price == null) return t().onRequest;
  return eur(s.price) + (s.price_unit === "per_person" ? " " + t().perPerson : "");
}

// ---------------- Φόρτωση & πλοήγηση ----------------
async function load() {
  if (!token && DEVICE && !resumeTried) {
    resumeTried = true;
    token = await screenHello();
    if (token) { try { localStorage.setItem(TOKEN_KEY, token); } catch (e) {} hostSend("token:" + token); }
  }
  if (!token) return renderPair();
  try {
    data = must(await sb.rpc("tablet_home", { p_token: token }));
    applyBrand(data.hotel);
    if (TV_HOST && !hostSynced) { hostSynced = true; hostSend("token:" + token); }
    if (openDay !== D.today()) { openDay = D.today(); track("open"); }
  } catch (e) {
    if ((e.message || "") === "ERR_TABLET") {
      try { localStorage.removeItem(TOKEN_KEY); } catch (e) {}
      if (TV_HOST) hostSend("token:");
      token = null;
      if (DEVICE && !reHello) { reHello = true; resumeTried = false; return load(); }
      return renderPair();
    }
    if (!data) { $("#view").innerHTML = `<div class="tb-big"><div class="ic">📶</div><p>${esc(errText(e))}</p></div>`; return; }
  }
  render();
}

function go(v, back) {
  view = v; render(); scrollTo(0, 0);
  if (back) return;   // επιστροφή με «πίσω»: δεν μετράει ως νέα προβολή
  if (v.name === "section") track("section", v.id);
  else if (v.name === "category") track("category", KIND_ORDER.indexOf(v.kind) + 1);
  else if (v.name === "service") track("service", v.id);
  else if (v.name === "outlet") track("outlet", v.id);
}

function render() {
  document.documentElement.lang = lang;
  $$(".tb-lang button").forEach(b => b.classList.toggle("on", b.dataset.lang === lang));
  if (!token || !data) return;
  $("#hotel").textContent = data.hotel.name || "";
  $("#room").textContent = t().room(data.room);
  document.title = data.hotel.name || "Welcome";
  $("#back").classList.toggle("hidden", view.name === "home");
  const views = { home: renderHome, billing: renderBilling, info: renderInfo, group: renderGroup, section: renderSection, category: renderCategory, service: renderService, sent: renderSent, requests: renderRequests,
    outlet: renderOutlet, cart: renderCart, ordered: renderOrdered, apps: renderApps };
  (views[view.name] || renderHome)();
}

// Πίσω: κουμπί στην μπάρα, ή Return/Back του τηλεχειριστηρίου (tv.js). Επιστρέφει false αν είμαστε ήδη στην αρχική.
function goBack() {
  if (!token || !data || view.name === "home") return false;
  if (view.name === "service" || view.name === "outlet") go(view.from || { name: "home" }, true);
  else if (view.name === "group" && view.g === "menus") go({ name: "group", g: "dining" }, true);
  else if (view.name === "cart") go({ name: "outlet", id: view.outlet, from: (data.dining || []).length > 1 ? { name: "group", g: "menus" } : { name: "group", g: "dining" } }, true);
  else go({ name: "home" }, true);
  return true;
}
window.tvBack = goBack;
$("#back").onclick = goBack;
$$(".tb-lang button").forEach(b => b.onclick = () => {
  lang = b.dataset.lang;
  try { localStorage.setItem(LANG_KEY, lang); } catch (e) {}
  if (!token) renderPair(); else render();
});

// ---------------- Κινητό: επιβεβαίωση διαμονής ----------------
let roomInfo = null;
async function renderLogin() {
  $("#back").classList.add("hidden");
  if (!QR) { $("#view").innerHTML = `<div class="tb-card tb-big"><div class="ic">📷</div><p>${esc(t().noQr)}</p></div>`; return; }
  if (!roomInfo) {
    try { roomInfo = must(await sb.rpc("guest_room_info", { p_qr: QR })); }
    catch (e) { $("#view").innerHTML = `<div class="tb-card tb-big"><div class="ic">⚠️</div><p>${esc(errText(e))}</p></div>`; return; }
  }
  applyBrand(roomInfo);
  $("#hotel").textContent = roomInfo.hotel || "";
  $("#room").textContent = t().room(roomInfo.room);
  document.title = roomInfo.hotel || "Welcome";
  $("#view").innerHTML = `
  <section class="tb-hero" id="hero"><div class="in"><h1>${esc(t().welcome)}</h1><p>${esc(t().room(roomInfo.room))}</p></div></section>
  <form class="tb-card tb-login" id="lf">
    <p class="muted">${esc(t().loginText)}</p>
    <div class="field"><label>${esc(t().surname)}</label><input name="secret" inputmode="email" autocomplete="email" autocapitalize="none" spellcheck="false" required></div>
    <button class="btn primary" style="width:100%">${esc(t().enter)}</button>
  </form>`;
  bg($("#hero"), roomInfo.cover_image_url);
  $("#lf").onsubmit = async ev => {
    ev.preventDefault();
    await busy($("button", ev.target), async () => {
      const showErr = msg => { const o = $(".alert", ev.target); if (o) o.remove(); $("button", ev.target).insertAdjacentHTML("beforebegin", `<div class="alert err">${esc(msg)}</div>`); };
      try {
        const tk = must(await sb.rpc("guest_login", { p_qr: QR, p_secret: formData(ev.target).secret }));
        if (!tk) return showErr(t().errors.ERR_LOGIN);
        token = tk;
        try { localStorage.setItem(TOKEN_KEY, token); localStorage.setItem(QR_KEY, QR); } catch (e) {}
        view = { name: "home" };
        await load();
      } catch (e) { showErr(errText(e)); }
    });
  };
}

// ---------------- Σύνδεση συσκευής ----------------
// Τηλεόραση: αριθμητικό πληκτρολόγιο πάνω στην οθόνη (το πληκτρολόγιο της Samsung «κλέβει» τα βελάκια και κλείνει).
let tvPairKeys = null;
function renderTvPair() {
  $("#hotel").textContent = "";
  $("#room").textContent = "";
  $("#back").classList.add("hidden");
  const st = { room: "", pin: "", field: "room" };
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "del", "0", "ok"];
  $("#view").innerHTML = `
  <div class="tb-card tb-pair tv-pad">
    <h2>📺 ${t().pairTitle}</h2>
    <p class="muted">${esc(t().pairText)}</p>
    <div class="tv-pad-fields">
      <button type="button" class="tv-pad-f" data-f="room"><small>${t().roomNo}</small><b id="pfRoom">&nbsp;</b></button>
      <button type="button" class="tv-pad-f" data-f="pin"><small>${t().pin}</small><b id="pfPin">&nbsp;</b></button>
    </div>
    <div id="pfMsg"></div>
    ${DEVICE ? `<p class="small muted" id="pfDev">${esc(el_("Ή αντιστοιχίστε την από τη διαχείριση (Tablet → Τηλεοράσεις)", "Or assign it from the management app (Tablet → TVs)"))}<br>MAC <b>${esc(fmtMac(DEV_INFO.mac) || "—")}</b> · IP <b>${esc(DEV_INFO.ip || "—")}</b></p>` : ""}
    <div class="tv-pad-keys">${keys.map(k => `<button type="button" class="btn${k === "ok" ? " primary" : ""}" data-k="${k}">${k === "del" ? "⌫" : k === "ok" ? "OK" : k}</button>`).join("")}</div>
  </div>`;
  const show = () => {
    $("#pfRoom").textContent = st.room || "\u00a0";
    $("#pfPin").textContent = st.pin ? st.pin.replace(/./g, "•") : "\u00a0";
    $$(".tv-pad-f").forEach(b => b.classList.toggle("on", b.dataset.f === st.field));
  };
  const msg = text => { $("#pfMsg").innerHTML = text ? `<div class="alert err">${esc(text)}</div>` : ""; };
  let sending = false;
  const press = async k => {
    if (sending) return;
    msg("");
    if (/^[0-9]$/.test(k)) { if (st[st.field].length < (st.field === "pin" ? 8 : 6)) st[st.field] += k; }
    else if (k === "del") st[st.field] = st[st.field].slice(0, -1);
    else if (k === "ok") {
      if (st.field === "room") { if (st.room) st.field = "pin"; }
      else if (!st.room) st.field = "room";
      else if (st.pin) {
        sending = true; $("#pfMsg").innerHTML = `<p class="muted">…</p>`;
        try {
          token = must(await (DEVICE ? sb.rpc("screen_pair_dev", { p_room: st.room, p_pin: st.pin, p_device: DEVICE }) : sb.rpc("screen_pair", { p_room: st.room, p_pin: st.pin })));
          if (!token) throw new Error("ERR_PIN");
          try { localStorage.setItem(TOKEN_KEY, token); } catch (e) {}
          if (TV_HOST) hostSend("token:" + token);
          tvPairKeys = null; view = { name: "home" }; sending = false;
          await load(); return;
        } catch (e) { token = null; st.pin = ""; msg(errText(e)); }
        sending = false;
      }
    }
    show();
  };
  $$(".tv-pad-f").forEach(b => b.onclick = () => { st.field = b.dataset.f; show(); });
  $$("[data-k]").forEach(b => b.onclick = () => press(b.dataset.k));
  // Αριθμοί από το τηλεχειριστήριο / πληκτρολόγιο.
  tvPairKeys = ev => {
    const c = ev.keyCode;
    if (c >= 48 && c <= 57) press(String(c - 48));
    else if (c >= 96 && c <= 105) press(String(c - 96));
  };
  show();
  setTimeout(() => { const b = $('[data-k="1"]'); if (b) b.focus(); }, 80);
  // Μόλις η ρεσεψιόν την αντιστοιχίσει σε δωμάτιο, η τηλεόραση μπαίνει μόνη της.
  clearInterval(helloTimer);
  if (DEVICE) helloTimer = setInterval(async () => {
    if (token || sending) return clearInterval(helloTimer);
    const tk = await screenHello();
    if (tk && !token) { clearInterval(helloTimer); token = tk; try { localStorage.setItem(TOKEN_KEY, token); } catch (e) {} hostSend("token:" + token); tvPairKeys = null; view = { name: "home" }; await load(); }
  }, 15000);
}
function fmtMac(m) { m = String(m || "").replace(/[^0-9a-f]/gi, "").toUpperCase(); return m.length === 12 ? m.match(/../g).join(":") : m; }
document.addEventListener("keydown", ev => { if (tvPairKeys && !token) tvPairKeys(ev); });

function renderPair(byCode) {
  if (MOBILE) return renderLogin();
  if (TV && !byCode) return renderTvPair();
  $("#hotel").textContent = "";
  $("#room").textContent = "";
  $("#back").classList.add("hidden");
  $("#view").innerHTML = `
  <form class="tb-card tb-pair" id="pf">
    <div style="font-size:3rem">📺</div>
    <h2>${t().pairTitle}</h2>
    <p class="muted">${esc(byCode ? t().codeText : t().pairText)}</p>
    ${byCode
      ? `<div class="field"><input name="code" maxlength="12" autocomplete="off" autocapitalize="characters" required></div>`
      : `<div class="field"><label>${t().roomNo}</label><input name="room" maxlength="10" autocomplete="off" inputmode="numeric" required></div>
         <div class="field"><label>${t().pin}</label><input name="pin" type="password" maxlength="8" autocomplete="off" inputmode="numeric" required></div>`}
    <button class="btn primary" style="width:100%">${t().pair}</button>
    <button type="button" class="btn" id="pswitch" style="width:100%;margin-top:.6rem">${byCode ? t().useRoom : t().useCode}</button>
  </form>`;
  $("#pswitch").onclick = () => { renderPair(!byCode); if (window.tvFocusFirst) window.tvFocusFirst(); };
  $("#pf").onsubmit = async ev => {
    ev.preventDefault();
    await busy($("button", ev.target), async () => {
      try {
        const f = formData(ev.target);
        token = byCode
          ? must(await sb.rpc("tablet_pair", { p_code: f.code }))
          : must(await sb.rpc("screen_pair", { p_room: f.room, p_pin: f.pin }));
        if (!token) throw new Error(byCode ? "ERR_CODE" : "ERR_PIN");
        try { localStorage.setItem(TOKEN_KEY, token); } catch (e) {}
        view = { name: "home" };
        await load();
      } catch (e) {
        const old = $(".alert", ev.target); if (old) old.remove();
        $("button", ev.target).insertAdjacentHTML("beforebegin", `<div class="alert err">${esc(errText(e))}</div>`);
      }
    });
  };
}

// ---------------- Αρχική ----------------
// Όνομα για την υποδοχή. Από το Hotelizer έρχεται ολόκληρο με κεφαλαία («LIN WEN HSUAN»): το δείχνουμε ολόκληρο, με κανονικά γράμματα.
function guestName(g) {
  const caps = s => s && s === s.toUpperCase() && /[A-ZΑ-Ω]/.test(s);
  if (caps(g.first_name) || caps(g.last_name) || / /.test(g.first_name || "")) {
    const full = [g.last_name, g.first_name].filter(x => x && x !== "—").join(" ");
    return full.toLowerCase().replace(/(^|[\s\-'])(\S)/g, (m, a, b) => a + b.toUpperCase());
  }
  return g.first_name;
}
// Ομάδες της αρχικής: ποιες υπηρεσίες μπαίνουν σε κάθε μία.
const GROUPS = {
  book:    { icon: "🚐", kinds: ["transfer", "rental", "yachting", "tour"], _el: "Transfer & κρατήσεις", _en: "Transfer & bookings",
             subEl: "Transfer, αυτοκίνητο, ATV, μηχανάκι, καταμαράν", subEn: "Transfer, car, ATV, scooter, catamaran" },
  service: { icon: "🛎️", kinds: ["other", "spa"], _el: "Υπηρεσίες", _en: "Services",
             subEl: "Room service, wake-up call, check-out", subEn: "Room service, wake-up call, check-out" }
};
const groupServices = g => (data.services || []).filter(s => GROUPS[g].kinds.indexOf(s.kind) >= 0)
  .sort((a, b) => GROUPS[g].kinds.indexOf(a.kind) - GROUPS[g].kinds.indexOf(b.kind) || a.sort - b.sort || a.id - b.id);
const tile = (attrs, icon, title, sub, cls) =>
  `<button class="tb-tile feature ${cls || ""}" ${attrs}><span class="ic">${icon}</span><span><b>${esc(title)}</b>${sub ? `<br><small>${esc(sub)}</small>` : ""}</span></button>`;
const el_ = (el, en) => (lang === "el" ? el : en);

// Εικόνες κατηγοριών (δεξιά στη λίστα), από το site του ξενοδοχείου.
const IMG = n => "img/brand/" + n + ".jpg";
const CAT_IMG = { tv: IMG("cat-tv"), dining: IMG("restaurant"), roomservice: IMG("cat-requests"), table: IMG("restaurant"),
  book: IMG("yacht"), service: IMG("cat-service"), requests: IMG("pool-bar"), billing: IMG("cat-billing"), roots: IMG("cat-santorini"), info: IMG("cat-info") };

// Λίστα αριστερά, μεγάλη εικόνα δεξιά που αλλάζει με την επιλογή (βελάκια, ποντίκι ή αφή).
function splitView(title, intro, items) {
  $("#view").innerHTML = `<div class="tb-split">
    <div class="tb-list">
      ${title ? `<h1 class="tb-split-h">${title}</h1>` : ""}
      ${intro ? `<p class="tb-split-p">${esc(intro)}</p>` : ""}
      ${items.map((it, i) => `<button class="tb-li" data-li="${i}"><span class="ic">${it.icon}</span><span class="tx"><b>${esc(it.title)}</b>${it.sub ? `<small>${esc(it.sub)}</small>` : ""}</span><span class="ar">›</span></button>`).join("")}
      ${items.length ? "" : `<div class="tb-note">${esc(t().noGuest)}</div>`}
    </div>
    <div class="tb-pic"><div class="ph" id="pic"></div><div class="cap"><b id="picT"></b><span id="picS"></span></div></div>
  </div>`;
  const show = i => {
    const it = items[i]; if (!it) return;
    const u = safeUrl(it.img) || it.img;
    $("#pic").style.backgroundImage = u ? `url("${String(u).replace(/"/g, "%22")}")` : "";
    $("#picT").textContent = it.title; $("#picS").textContent = it.desc || it.sub || "";
    $$(".tb-li").forEach(b => b.classList.toggle("on", Number(b.dataset.li) === i));
  };
  $$(".tb-li").forEach(b => {
    const i = Number(b.dataset.li);
    b.onfocus = () => show(i); b.onmouseenter = () => show(i);
    b.onclick = () => items[i].go();
  });
  show(0);
}

// Εφαρμογές της τηλεόρασης: τις ανοίγει η εφαρμογή Samsung (tizen-app) με βάση το όνομα.
const STREAM_APPS = [
  { k: "youtube", n: "YouTube", icon: "▶️" },
  { k: "netflix", n: "Netflix", icon: "🎬" },
  { k: "prime", n: "Prime Video", icon: "📦" },
  { k: "disney", n: "Disney+", icon: "✨" },
  { k: "spotify", n: "Spotify", icon: "🎵" }
];
let tvApps = null;   // οι εφαρμογές που βρήκε η τηλεόραση, με τα δικά της εικονίδια
function renderApps() {
  const list = tvApps || STREAM_APPS.map(a => ({ k: a.k, name: a.n, icon: "" }));
  const okIcon = u => typeof u === "string" && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(u);
  splitView(el_("Εφαρμογές", "Apps"),
    el_("Συνδεθείτε με τον δικό σας λογαριασμό και μην ξεχάσετε να αποσυνδεθείτε πριν την αναχώρηση.", "Sign in with your own account and please remember to sign out before you leave."),
    list.map(a => {
      const def = STREAM_APPS.find(x => x.k === a.k) || {};
      return { icon: okIcon(a.icon) ? `<img class="tb-appic" src="${a.icon}" alt="">` : `<span class="tb-apptile"><span>${esc(def.n || a.name)}</span></span>`, title: def.n || a.name, sub: el_("Άνοιγμα", "Open"),
        img: CAT_IMG.tv, go: () => hostSend("app:" + a.k) };
    }));
  if (tvApps && !tvApps.length) $(".tb-list").insertAdjacentHTML("beforeend", `<div class="tb-note">${esc(el_("Δεν υπάρχουν εφαρμογές σε αυτή την τηλεόραση.", "No apps on this TV."))}</div>`);
}
window.addEventListener("message", ev => {
  if (!TV_HOST || ev.source !== window.parent || !ev.data || typeof ev.data.hotelHost !== "string") return;
  if (ev.data.hotelHost === "appMissing") toast(el_("Η εφαρμογή δεν είναι εγκατεστημένη σε αυτή την τηλεόραση.", "This app is not installed on this TV."), "err");
  if (ev.data.hotelHost === "apps" && Array.isArray(ev.data.list)) {
    tvApps = ev.data.list.filter(a => a && STREAM_APPS.some(x => x.k === a.k)).slice(0, 8);
    if (view && view.name === "apps") renderApps();
  }
});
if (TV_HOST) setTimeout(() => hostSend("apps:list"), 1500);

function renderHome() {
  const h = data.hotel, g = data.guest;
  const welcome = lang === "en" ? (h.welcome_en || h.welcome_el) : (h.welcome_el || h.welcome_en);
  const dining = (data.dining || []).length || tableSvc();
  const nReq = g ? data.requests.filter(r => r.status !== "cancelled").length + (data.orders || []).filter(o => o.status !== "cancelled").length : 0;
  const items = [];
  if (TV_HOST) items.push({ icon: "📺", title: el_("Δορυφορική τηλεόραση", "Satellite TV"), sub: el_("Κανάλια", "Channels"), img: CAT_IMG.tv, go: () => hostSend("watchTv") });
  if (TV_HOST) items.push({ icon: "▶️", title: el_("Εφαρμογές", "Apps"), sub: "YouTube, Netflix, Prime Video, Disney+", img: CAT_IMG.tv, go: () => go({ name: "apps" }) });
  if (dining) items.push({ icon: "🍽️", title: el_("Εστιατόριο", "Restaurant"), sub: el_("Room service ή κράτηση για φαγητό", "Room service or book for dinner"), img: CAT_IMG.dining, go: () => go({ name: "group", g: "dining" }) });
  if (groupServices("book").length) items.push({ icon: GROUPS.book.icon, title: L(GROUPS.book, ""), sub: el_(GROUPS.book.subEl, GROUPS.book.subEn), img: CAT_IMG.book, go: () => go({ name: "group", g: "book" }) });
  if (groupServices("service").length) items.push({ icon: GROUPS.service.icon, title: L(GROUPS.service, ""), sub: el_(GROUPS.service.subEl, GROUPS.service.subEn), img: CAT_IMG.service, go: () => go({ name: "group", g: "service" }) });
  if (g) items.push({ icon: "📋", title: t().myRequests, sub: nReq ? el_(`${nReq} ενεργά`, `${nReq} active`) : el_("Τα αιτήματα και οι παραγγελίες σας", "Your requests and orders"), img: CAT_IMG.requests, go: () => go({ name: "requests" }) });
  if (g && data.billing) items.push({ icon: "💳", title: el_("Λογαριασμός", "Billing"), sub: el_("Υπόλοιπο και χρεώσεις δωματίου", "Balance and room charges"), img: CAT_IMG.billing, go: () => go({ name: "billing" }) });
  items.push({ icon: "🧭", title: el_("Γνωρίστε τη Σαντορίνη", "Meet Santorini"), sub: el_("Διαδρομές, χάρτης, ιστορίες", "Routes, map, stories"), img: CAT_IMG.roots,
    go: () => { location.href = "roots.html?from=" + (TV ? "tv" + (TV_HOST ? "&host=tizen" : "") : "room"); } });
  items.push({ icon: "ℹ️", title: el_("Πληροφορίες", "Information"), sub: el_("Διαμονή, αναχώρηση, Wi‑Fi, ωράρια", "Your stay, check-out, Wi‑Fi, hours"), img: CAT_IMG.info, go: () => go({ name: "info" }) });
  splitView(esc(g ? t().welcomeName(guestName(g)) : t().welcome), welcome, items);
  $(".tb-split").classList.add("home");
}

// Λογαριασμός: υπόλοιπο διαμονής (από το Hotelizer) και χρεώσεις δωματίου της εφαρμογής.
function renderBilling() {
  const b = data.billing; if (!b) return go({ name: "home" });
  const extras = Number(b.extras || 0), bal = Number(b.balance || 0);
  $("#view").innerHTML = `<div class="tb-page"><h1>💳 ${el_("Λογαριασμός", "Billing")}</h1>
    <div class="tb-row">
      <div class="tb-card"><h2>🏨 ${el_("Διαμονή", "Your stay")}</h2>
        <dl class="tb-bill"><dt>${el_("Κόστος διαμονής", "Accommodation")}</dt><dd>${eur(b.stay)}</dd>
        <dt>${el_("Πληρωμένα", "Paid")}</dt><dd>${eur(b.paid)}</dd>
        <dt><b>${el_("Υπόλοιπο", "Balance")}</b></dt><dd><b>${eur(bal)}</b></dd></dl>
      </div>
      <div class="tb-card"><h2>🧾 ${el_("Χρεώσεις δωματίου", "Room charges")}</h2>
        ${(b.charges || []).length ? `<dl class="tb-bill">${b.charges.map(c => `<dt>${esc(c.description)} <small class="muted">${esc(fmtDate(String(c.at).slice(0, 10)))}</small></dt><dd>${eur(c.amount)}</dd>`).join("")}
          <dt><b>${el_("Σύνολο", "Total")}</b></dt><dd><b>${eur(extras)}</b></dd></dl>` : `<p class="muted">${el_("Δεν υπάρχουν χρεώσεις.", "No charges yet.")}</p>`}
      </div>
    </div>
    <div class="tb-card tb-due"><span>${el_("Σύνολο προς εξόφληση", "Total due")}</span><b>${eur(bal + extras)}</b></div>
    <p class="muted small" style="margin-top:.8rem">${el_("Για εξόφληση ή απορίες, απευθυνθείτε στη ρεσεψιόν. Τα ποσά ενημερώνονται από το σύστημα του ξενοδοχείου.", "To settle your bill or for any questions, please contact the reception. Amounts are updated from the hotel system.")}</p>
  </div>`;
}

// Όλες οι πληροφορίες μαζί: διαμονή/αναχώρηση, Wi-Fi και οι ενότητες του ξενοδοχείου.
function renderInfo() {
  const h = data.hotel, g = data.guest;
  $("#view").innerHTML = `<div class="tb-page"><h1>ℹ️ ${el_("Πληροφορίες", "Information")}</h1>
    <div class="tb-row">
      <div class="tb-card"><h2>🧳 ${t().stay}</h2>
        ${g ? `<p style="margin:.2rem 0">${esc(t().checkout(fmtDate(g.check_out)))}</p>` : ""}
        <p style="margin:.2rem 0">${esc(t().checkoutTime(h.check_out_time || "11:00"))}</p>
        ${h.phone ? `<p style="margin:.2rem 0">${t().reception}: <b>${esc(h.phone)}</b></p>` : ""}
      </div>
      ${h.wifi_name ? `<div class="tb-card"><h2>📶 ${t().wifi}</h2><dl class="tb-wifi"><dt>${t().network}</dt><dd>${esc(h.wifi_name)}</dd>${h.wifi_password ? `<dt>${t().password}</dt><dd>${esc(h.wifi_password)}</dd>` : ""}</dl></div>` : ""}
    </div>
    ${data.sections.map(s => `<div class="tb-card tb-info" tabindex="0"><h2>${esc(s.icon || "ℹ️")} ${esc(L(s, "title"))}</h2><div class="tb-body">${esc(L(s, "body"))}</div></div>`).join("")}
  </div>`;
}

// Υπο-μενού: Εστιατόριο (room service / τραπέζι), Room service (κατάλογοι), Transfer & κρατήσεις, Υπηρεσίες.
function svcCards(list) {
  return `<div class="tb-svc">${list.map(s => { const k = KINDS[s.kind] || KINDS.other; return `
      <div class="tb-card" data-svc="${s.id}" tabindex="0" role="button">
        <div class="img" data-img="${s.id}">${safeUrl(s.image_url) ? "" : k.icon}</div>
        <div class="info"><h2 style="margin:0">${esc(L(s, "name"))}</h2><p>${esc(L(s, "description"))}</p>${L(s, "duration") ? `<p class="small">🕒 ${esc(L(s, "duration"))}</p>` : ""}</div>
        <div class="tb-price">${esc(priceLabel(s))}</div>
      </div>`; }).join("")}</div>`;
}
function bindSvcCards(list, from) {
  list.forEach(s => bg($(`[data-img="${s.id}"]`), s.image_url));
  $$("[data-svc]").forEach(c => {
    c.onclick = () => go({ name: "service", id: Number(c.dataset.svc), from: from });
    c.onkeydown = ev => { if (ev.key === "Enter") { ev.preventDefault(); c.click(); } };
  });
}
function renderGroup() {
  const g = view.g;
  if (g === "dining") {
    const outlets = data.dining || [];
    const items = [];
    if (outlets.length) items.push({ icon: "🛎️", title: "Room service", sub: el_("Διαλέξτε από τον κατάλογο και παραγγείλτε στο δωμάτιο", "Choose from the menu and order to your room"), img: CAT_IMG.roomservice,
      go: () => outlets.length === 1 ? go({ name: "outlet", id: outlets[0].id, from: { name: "group", g: "dining" } }) : go({ name: "group", g: "menus" }) });
    if (tableSvc()) items.push({ icon: "🍽️", title: el_("Κράτηση για φαγητό", "Book for dinner"), sub: el_("Τραπέζι στο εστιατόριο", "A table at the restaurant"), img: tableSvc().image_url || CAT_IMG.table,
      go: () => go({ name: "service", id: tableSvc().id, from: { name: "group", g: "dining" } }) });
    return splitView(`🍽️ ${el_("Εστιατόριο", "Restaurant")}`, "", items);
  }
  if (g === "menus") {
    const outlets = (data.dining || []).slice().sort((a, b) => (b.accepts_orders ? 1 : 0) - (a.accepts_orders ? 1 : 0));
    return splitView("🛎️ Room service", el_("Διαλέξτε κατάλογο", "Choose a menu"), outlets.map(o => ({
      icon: esc(o.icon || "🍽️"), title: L(o, "name"), sub: L(o, "hours") || (o.accepts_orders ? td().orderNow : td().menu), desc: L(o, "description"),
      img: CAT_IMG.roomservice, go: () => go({ name: "outlet", id: o.id, from: { name: "group", g: "menus" } }) })));
  }
  const G = GROUPS[g]; if (!G) return go({ name: "home" });
  const list = groupServices(g).filter(s => s.slug !== "table");
  splitView(`${G.icon} ${esc(L(G, ""))}`, data.guest ? "" : t().noGuest, list.map(s => ({
    icon: (KINDS[s.kind] || KINDS.other).icon, title: L(s, "name"), sub: priceLabel(s), desc: L(s, "description"),
    img: s.image_url || CAT_IMG[g], go: () => go({ name: "service", id: s.id, from: { name: "group", g: g } }) })));
}

function renderSection() {
  const s = data.sections.find(x => x.id === view.id);
  if (!s) return go({ name: "home" });
  $("#view").innerHTML = `<div class="tb-page"><h1>${esc(s.icon || "")} ${esc(L(s, "title"))}</h1>
    <div class="tb-card tb-body">${esc(L(s, "body"))}</div></div>`;
}

function renderCategory() {
  const list = data.services.filter(s => s.kind === view.kind);
  const k = KINDS[view.kind];
  $("#view").innerHTML = `<div class="tb-page"><h1>${k.icon} ${esc(k[lang])}</h1>
    ${data.guest ? "" : `<div class="tb-note">${esc(t().noGuest)}</div>`}
    <div class="tb-svc">${list.map(s => `
      <div class="tb-card" data-svc="${s.id}" tabindex="0" role="button">
        <div class="img" data-img="${s.id}">${safeUrl(s.image_url) ? "" : k.icon}</div>
        <div class="info"><h2 style="margin:0">${esc(L(s, "name"))}</h2><p>${esc(L(s, "description"))}</p>${L(s, "duration") ? `<p class="small">🕒 ${esc(L(s, "duration"))}</p>` : ""}</div>
        <div class="tb-price">${esc(priceLabel(s))}</div>
      </div>`).join("")}</div></div>`;
  list.forEach(s => bg($(`[data-img="${s.id}"]`), s.image_url));
  $$("[data-svc]").forEach(c => {
    c.onclick = () => go({ name: "service", id: Number(c.dataset.svc), from: { name: "category", kind: view.kind } });
    c.onkeydown = ev => { if (ev.key === "Enter") { ev.preventDefault(); c.click(); } };
  });
}

// ---------------- Φόρμα αιτήματος ----------------
function renderService() {
  const s = data.services.find(x => x.id === view.id);
  if (!s) return go({ name: "home" });
  const isTransfer = s.kind === "transfer";
  const slug = s.slug || "";
  const noPersons = slug === "wakeup" || slug === "cleaning";
  const timeRequired = s.kind !== "yachting" && slug !== "checkout" && slug !== "cleaning";
  const g0 = data.guest;
  const tomorrow = slug === "cleaning" ? D.today() : slug === "checkout" && g0 ? g0.check_out : D.add(D.today(), 1);
  const CO_OPTS = lang === "el"
    ? { early: "Πρόωρη αναχώρηση", late: "Late check-out (αργότερη αναχώρηση)", box: "Box breakfast (πρωινό σε πακέτο)" }
    : { early: "Early departure", late: "Late check-out", box: "Box breakfast (packed breakfast)" };
  const maxP = s.max_persons || 20;
  $("#view").innerHTML = `<div class="tb-page">
    <div class="tb-card" style="margin-bottom:1rem;display:flex;gap:1.2rem;align-items:center">
      <div class="tb-svc" style="flex:none"><div class="img" id="simg">${safeUrl(s.image_url) ? "" : KINDS[s.kind].icon}</div></div>
      <div style="flex:1"><h1 style="margin:0">${esc(L(s, "name"))}</h1><p class="muted" style="margin:.3rem 0 0">${esc(L(s, "description"))}</p>
        ${L(s, "duration") ? `<p style="margin:.3rem 0 0">🕒 ${esc(L(s, "duration"))}</p>` : ""}</div>
      <div class="tb-price">${esc(priceLabel(s))}</div>
    </div>
    ${(s.gallery || []).filter(safeUrl).length ? `<div class="tb-gallery">${s.gallery.filter(safeUrl).map((u, n) => `<div class="g" data-g="${n}"></div>`).join("")}</div>` : ""}
    ${data.guest ? `
    <form class="tb-card tb-form" id="rf" novalidate>
      <h2>${t().book}</h2>
      <div class="grid">
        ${slug === "checkout" ? `<div class="field"><label>${lang === "el" ? "Τι χρειάζεστε" : "What do you need"}</label><select name="co_option">${Object.entries(CO_OPTS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("")}</select></div>` : ""}
        ${isTransfer ? `<div class="field"><label>${t().direction}</label><select name="direction">${Object.entries(t().directions).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("")}</select></div>` : ""}
        <div class="field"><label>${t().date}</label>${TV
          ? `<select name="date">${Array.from({ length: 30 }, (_, i) => D.add(D.today(), i)).map(d => `<option value="${d}"${d === tomorrow ? " selected" : ""}>${esc(fmtDate(d))}</option>`).join("")}</select>`
          : `<input type="date" name="date" min="${D.today()}" value="${tomorrow}" required>`}</div>
        <div class="field"><label>${t().time}${timeRequired ? "" : lang === "el" ? " (προαιρετικό)" : " (optional)"}</label>${TV
          ? `<select name="time"><option value="">—</option>${Array.from({ length: 72 }, (_, i) => { const m = 360 + i * 15; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; }).map(x => `<option>${x}</option>`).join("")}</select>`
          : `<input type="time" name="time" ${timeRequired ? "required" : ""}>`}</div>
        ${noPersons ? "" : `<div class="field"><label>${t().persons}</label><select name="persons">${Array.from({ length: maxP }, (_, i) => `<option${i === Math.min(1, maxP - 1) ? " selected" : ""}>${i + 1}</option>`).join("")}</select></div>`}
        ${isTransfer ? `<div class="field"><label>${t().flight}</label><input name="flight" maxlength="40"></div>
          <div class="field"><label>${t().destination}</label><input name="destination" maxlength="120"></div>` : ""}
      </div>
      <div class="field"><label>${t().notes}</label><textarea name="notes" maxlength="1000"></textarea></div>
      ${s.price_unit !== "on_request" && s.price != null ? `<p>${t().estPrice}: <b id="est"></b></p>` : ""}
      <button class="btn primary" style="width:100%">${t().send}</button>
    </form>` : `<div class="tb-note">${esc(t().noGuest)}</div>`}
  </div>`;
  bg($("#simg"), s.image_url);
  (s.gallery || []).filter(safeUrl).forEach((u, n) => bg($(`[data-g="${n}"]`), u));
  const form = $("#rf");
  if (!form) return;
  const est = () => { const e = $("#est"); if (e) e.textContent = eur(s.price_unit === "per_person" && form.elements.persons ? s.price * Number(form.elements.persons.value) : s.price); };
  est();
  if (form.elements.persons) form.elements.persons.onchange = est;
  form.onsubmit = async ev => {
    ev.preventDefault();
    const f = formData(form);
    const showErr = msg => { const o = $(".alert", form); if (o) o.remove(); form.insertAdjacentHTML("afterbegin", `<div class="alert err">${esc(msg)}</div>`); };
    if (!f.date || (timeRequired && !f.time)) return showErr(t().errors.required);
    const details = {};
    if (isTransfer) { details.direction = f.direction; if (f.flight) details.flight = f.flight; if (f.destination) details.destination = f.destination; }
    if (slug === "checkout") { details.option = f.co_option; details.option_label = CO_OPTS[f.co_option]; }
    await busy($("button.primary", form), async () => {
      try {
        must(await sb.rpc("tablet_request", {
          p_token: token, p_service: s.id, p_date: f.date, p_time: f.time || null,
          p_persons: Number(f.persons || 1), p_details: details, p_notes: f.notes || null
        }));
        view = { name: "sent" };
        await load();
      } catch (e) { showErr(errText(e)); }
    });
  };
}

function renderSent() {
  $("#view").innerHTML = `<div class="tb-card tb-big"><div class="ic">✅</div><h1>${t().sentTitle}</h1><p class="muted">${esc(t().sentText)}</p>
    <div class="row" style="justify-content:center;margin-top:1.4rem"><button class="btn" id="toReq">${t().myRequests}</button><button class="btn primary" id="toHome">${t().home}</button></div></div>`;
  $("#toReq").onclick = () => go({ name: "requests" });
  $("#toHome").onclick = () => go({ name: "home" });
}

function renderRequests() {
  const cls = { new: "pending", confirmed: "confirmed", done: "checked_in", cancelled: "cancelled" };
  const orders = data.orders || [];
  $("#view").innerHTML = `<div class="tb-page"><h1>📋 ${t().myRequests}</h1>
    ${orders.length ? `<h2 class="tb-h" style="margin-top:0">${td().orders}</h2><div class="tb-card" style="margin-bottom:1rem">${orders.map(o => `
      <div class="tb-req">
        <div class="info"><b>${esc(L(o, "outlet"))}</b> <span class="muted small">#${o.id} · ${new Date(o.created_at).toLocaleTimeString(lang === "el" ? "el-GR" : "en-GB", { hour: "2-digit", minute: "2-digit" })}</span>
          <div class="muted small">${esc((o.items || []).map(i => `${i.qty}× ${L(i, "name")}`).join(", "))}</div>
          <div class="muted small">${esc(o.deliver_to === "pool" ? td().toPool + (o.location ? ` ${o.location}` : "") : td().toRoom)} · ${eur(o.total)} · ${esc(o.charge_to_room ? td().chargeRoom : td().payDelivery)}</div></div>
        <span class="badge b-${ORDER_CLS[o.status]}">${esc(td().ostatus[o.status])}</span>
        ${o.status === "new" ? `<button class="btn sm danger" data-ocancel="${o.id}">${t().cancel}</button>` : ""}
      </div>`).join("")}</div>${data.requests.length ? `<h2 class="tb-h">${t().services}</h2>` : ""}` : ""}
    <div class="tb-card">${!data.requests.length ? `<p class="muted">${orders.length ? "—" : t().noRequests}</p>` : data.requests.map(r => `
      <div class="tb-req">
        <div class="info"><b>${esc(lang === "en" ? (r.name_en || r.name_el) : r.name_el)}</b>
          <div class="muted small">${r.request_date ? esc(fmtDate(r.request_date)) : ""}${r.request_time ? ` · ${esc(r.request_time.slice(0, 5))}` : ""} · ${r.persons} ${esc(t().persons.toLowerCase())}${r.price != null ? ` · ${eur(r.price)}` : ""}</div></div>
        <span class="badge b-${cls[r.status]}">${esc(t().status[r.status])}</span>
        ${r.status === "new" ? `<button class="btn sm danger" data-cancel="${r.id}">${t().cancel}</button>` : ""}
      </div>`).join("")}</div></div>`;
  $$("[data-ocancel]").forEach(b => b.onclick = () => {
    if (!confirm(td().confirmCancel)) return;
    busy(b, async () => {
      try { must(await sb.rpc("tablet_order_cancel", { p_token: token, p_order: Number(b.dataset.ocancel) })); await load(); }
      catch (e) { toast(errText(e), "err"); }
    });
  });
  $$("[data-cancel]").forEach(b => b.onclick = () => {
    if (!confirm(t().confirmCancel)) return;
    busy(b, async () => {
      try { must(await sb.rpc("tablet_cancel", { p_token: token, p_request: Number(b.dataset.cancel) })); await load(); }
      catch (e) { toast(errText(e), "err"); }
    });
  });
}


// ---------------- Εστίαση: κατάλογοι, καλάθι, παραγγελία ----------------
const ALLERGENS = {
  gluten: ["🌾", "Γλουτένη", "Gluten"], crustaceans: ["🦐", "Καρκινοειδή", "Crustaceans"], eggs: ["🥚", "Αυγά", "Eggs"],
  fish: ["🐟", "Ψάρι", "Fish"], peanuts: ["🥜", "Αράπικο φιστίκι", "Peanuts"], soy: ["🫘", "Σόγια", "Soy"],
  milk: ["🥛", "Γάλα", "Milk"], nuts: ["🌰", "Ξηροί καρποί", "Tree nuts"], celery: ["🥬", "Σέλινο", "Celery"],
  mustard: ["🟡", "Μουστάρδα", "Mustard"], sesame: ["⚪", "Σουσάμι", "Sesame"], sulphites: ["🍷", "Θειώδη", "Sulphites"],
  lupin: ["🌼", "Λούπινο", "Lupin"], molluscs: ["🦪", "Μαλάκια", "Molluscs"]
};
const TAGS = {
  vegetarian: ["🥗", "Χορτοφαγικό", "Vegetarian"], vegan: ["🌱", "Vegan", "Vegan"], gluten_free: ["✔︎", "Χωρίς γλουτένη", "Gluten-free"],
  spicy: ["🌶️", "Πικάντικο", "Spicy"], local: ["📍", "Τοπικό", "Local"], signature: ["⭐", "Πρόταση σεφ", "Chef's choice"]
};
const ORDER_CLS = { new: "pending", preparing: "confirmed", delivered: "checked_in", cancelled: "cancelled" };
const TD = {
  el: {
    dining: "Εστίαση", menu: "Κατάλογος", orderNow: "Παραγγείλτε", orders: "Παραγγελίες", add: "Προσθήκη", soldOut: "Εξαντλήθηκε",
    allergens: "Αλλεργιογόνα", avoid: "Αποφυγή αλλεργιογόνων", avoidHint: "Τα πιάτα που περιέχουν όσα επιλέξετε κρύβονται.",
    allergenNote: "Για αλλεργίες ή διατροφικές ανάγκες ενημερώστε το προσωπικό πριν την παραγγελία.",
    cart: "Το καλάθι σας", viewCart: "Καλάθι", checkout: "Ολοκλήρωση", total: "Σύνολο", emptyCart: "Το καλάθι είναι άδειο.",
    deliverTo: "Παράδοση", toRoom: "Στο δωμάτιο", toPool: "Στην πισίνα, ξαπλώστρα", sunbed: "Αριθμός ξαπλώστρας",
    payment: "Πληρωμή", chargeRoom: "Χρέωση στο δωμάτιο", payDelivery: "Πληρωμή κατά την παράδοση",
    itemNote: "Σημείωση για το πιάτο", notes: "Σχόλια για την παραγγελία (προαιρετικό)", send: "Αποστολή παραγγελίας",
    sentTitle: "Η παραγγελία στάλθηκε!", sentText: "Θα σας ενημερώσουμε για την πορεία της στα «Τα αιτήματά μου».",
    closed: "Οι παραγγελίες είναι προσωρινά κλειστές. Μπορείτε να δείτε τον κατάλογο.", noGuest: "Οι παραγγελίες είναι διαθέσιμες μετά το check-in.",
    otherOutlet: "Το καλάθι έχει προϊόντα από άλλο σημείο. Να αδειάσει;", confirmCancel: "Ακύρωση αυτής της παραγγελίας;",
    ostatus: { new: "Στάλθηκε", preparing: "Ετοιμάζεται", delivered: "Παραδόθηκε", cancelled: "Ακυρώθηκε" },
    errors: { ERR_CLOSED: "Οι παραγγελίες είναι προσωρινά κλειστές.", ERR_DELIVERY: "Αυτός ο τρόπος παράδοσης δεν είναι διαθέσιμος.",
      ERR_ITEMS: "Κάποιο προϊόν δεν είναι πλέον διαθέσιμο. Ελέγξτε το καλάθι.", ERR_UNAVAILABLE: "Κάποιο προϊόν εξαντλήθηκε. Ελέγξτε το καλάθι.",
      ERR_OUTLET: "Το σημείο δεν δέχεται παραγγελίες.", sunbed: "Συμπληρώστε τον αριθμό της ξαπλώστρας." }
  },
  en: {
    dining: "Dining", menu: "Menu", orderNow: "Order now", orders: "Orders", add: "Add", soldOut: "Sold out",
    allergens: "Allergens", avoid: "Avoid allergens", avoidHint: "Dishes containing what you select are hidden.",
    allergenNote: "For allergies or dietary needs, please inform our staff before ordering.",
    cart: "Your order", viewCart: "Order", checkout: "Checkout", total: "Total", emptyCart: "Your order is empty.",
    deliverTo: "Delivery", toRoom: "To my room", toPool: "At the pool, sunbed", sunbed: "Sunbed number",
    payment: "Payment", chargeRoom: "Charge to my room", payDelivery: "Pay on delivery",
    itemNote: "Note for this dish", notes: "Order comments (optional)", send: "Place order",
    sentTitle: "Your order has been sent!", sentText: "You can follow its progress in “My requests”.",
    closed: "Ordering is temporarily closed. You can still browse the menu.", noGuest: "Ordering is available after check-in.",
    otherOutlet: "Your order has items from another outlet. Clear it?", confirmCancel: "Cancel this order?",
    ostatus: { new: "Sent", preparing: "Being prepared", delivered: "Delivered", cancelled: "Cancelled" },
    errors: { ERR_CLOSED: "Ordering is temporarily closed.", ERR_DELIVERY: "This delivery option is not available.",
      ERR_ITEMS: "An item is no longer available. Please check your order.", ERR_UNAVAILABLE: "An item has sold out. Please check your order.",
      ERR_OUTLET: "This outlet does not accept orders.", sunbed: "Please enter your sunbed number." }
  }
};
const td = () => TD[lang];
const AL = (k, set) => `${set[k][0]} ${set[k][lang === "en" ? 2 : 1]}`;

let cart = { outlet: null, items: {} };           // items: { [itemId]: qty }
let avoid = new Set();                            // αλλεργιογόνα προς αποφυγή (μόνο σε αυτή τη συσκευή/συνεδρία)
const outletById = id => (data.dining || []).find(o => o.id === id);
const itemById = (o, id) => { for (const c of o.categories) { const i = c.items.find(x => x.id === id); if (i) return i; } return null; };
const cartCount = () => Object.values(cart.items).reduce((a, b) => a + b, 0);
const cartTotal = o => Object.entries(cart.items).reduce((s, [id, q]) => { const i = itemById(o, Number(id)); return s + (i ? i.price * q : 0); }, 0);

function setQty(o, id, q) {
  if (cart.outlet !== o.id && cartCount()) {
    if (!confirm(td().otherOutlet)) return false;
    cart = { outlet: null, items: {} };
  }
  cart.outlet = o.id;
  if (q <= 0) delete cart.items[id]; else cart.items[id] = Math.min(20, q);
  if (!cartCount()) cart.outlet = null;
  return true;
}

function renderOutlet() {
  const o = outletById(view.id);
  if (!o) return go({ name: "home" });
  const canOrder = !!data.guest && o.accepts_orders;
  const visible = i => !i.allergens.some(a => avoid.has(a));
  const qtyOf = id => (cart.outlet === o.id ? cart.items[id] || 0 : 0);
  $("#view").innerHTML = `<div class="tb-page tb-menu">
    <h1>${esc(o.icon || "🍽️")} ${esc(L(o, "name"))}</h1>
    ${L(o, "description") || L(o, "hours") ? `<p class="muted" style="margin-top:-.5rem">${esc([L(o, "description"), L(o, "hours") ? "🕒 " + L(o, "hours") : ""].filter(Boolean).join(" · "))}</p>` : ""}
    ${!data.guest ? `<div class="tb-note">${esc(td().noGuest)}</div>` : !o.accepts_orders ? `<div class="tb-note">${esc(td().closed)}</div>` : ""}
    <details class="tb-card tb-avoid"${avoid.size ? " open" : ""}><summary><b>${esc(td().avoid)}</b>${avoid.size ? ` (${avoid.size})` : ""}</summary>
      <p class="muted small">${esc(td().avoidHint)}</p>
      <div class="tb-chips">${Object.keys(ALLERGENS).map(k => `<button type="button" class="tb-chip${avoid.has(k) ? " on" : ""}" data-avoid="${k}">${esc(AL(k, ALLERGENS))}</button>`).join("")}</div>
    </details>
    ${o.categories.map(c => { const items = c.items.filter(visible); return items.length ? `
      <h2 class="tb-h">${esc(L(c, "name"))}</h2>
      <div class="tb-card tb-items">${items.map(i => `
        <div class="tb-item${i.available ? "" : " off"}">
          ${safeUrl(i.image_url) ? `<div class="img" data-mimg="${i.id}"></div>` : ""}
          <div class="info">
            <div class="nm"><b>${esc(L(i, "name"))}</b>${i.tags.map(tg => ` <span class="tb-tag" title="${esc(TAGS[tg][lang === "en" ? 2 : 1])}">${TAGS[tg][0]}</span>`).join("")}</div>
            ${L(i, "description") ? `<div class="muted small">${esc(L(i, "description"))}</div>` : ""}
            ${i.tags.length ? `<div class="small tb-tagline">${i.tags.map(tg => esc(TAGS[tg][lang === "en" ? 2 : 1])).join(" · ")}</div>` : ""}
            ${i.allergens.length ? `<div class="small tb-allergens">${esc(td().allergens)}: ${i.allergens.map(a => esc(AL(a, ALLERGENS))).join(", ")}</div>` : ""}
          </div>
          <div class="act">
            <div class="tb-price">${eur(i.price)}</div>
            ${!i.available ? `<span class="badge b-cancelled">${esc(td().soldOut)}</span>`
              : canOrder ? (qtyOf(i.id)
                ? `<div class="tb-qty"><button type="button" class="btn sm" data-dec="${i.id}" aria-label="−">−</button><b>${qtyOf(i.id)}</b><button type="button" class="btn sm" data-inc="${i.id}" aria-label="+">+</button></div>`
                : `<button type="button" class="btn sm primary" data-inc="${i.id}">${esc(td().add)}</button>`) : ""}
          </div>
        </div>`).join("")}</div>` : ""; }).join("")}
    <p class="muted small" style="margin-top:1rem">ℹ️ ${esc(td().allergenNote)}</p>
    ${canOrder && cart.outlet === o.id && cartCount() ? `<div class="tb-cartbar"><span><b>${cartCount()}</b> · ${eur(cartTotal(o))}</span><button type="button" class="btn primary" id="toCart">${esc(td().checkout)} →</button></div>` : ""}
  </div>`;
  o.categories.forEach(c => c.items.forEach(i => bg($(`[data-mimg="${i.id}"]`), i.image_url)));
  const keepFocus = sel => { const el = $(sel); if (el) { el.focus(); return true; } return false; };
  $$("[data-avoid]").forEach(b => b.onclick = () => {
    const k = b.dataset.avoid; avoid.has(k) ? avoid.delete(k) : avoid.add(k);
    renderOutlet(); keepFocus(`[data-avoid="${k}"]`);
  });
  $$("[data-inc]").forEach(b => b.onclick = () => { const id = Number(b.dataset.inc); if (setQty(o, id, qtyOf(id) + 1)) { renderOutlet(); keepFocus(`[data-inc="${id}"]`); } });
  $$("[data-dec]").forEach(b => b.onclick = () => { const id = Number(b.dataset.dec); if (setQty(o, id, qtyOf(id) - 1)) { renderOutlet(); keepFocus(`[data-dec="${id}"]`) || keepFocus(`[data-inc="${id}"]`); } });
  const tc = $("#toCart"); if (tc) tc.onclick = () => go({ name: "cart", outlet: o.id });
}
// Υπηρεσία «κράτηση τραπεζιού» (είδος restaurant), αν υπάρχει.
function tableSvc() { return (data.services || []).find(s => s.slug === "table") || (data.services || []).find(s => s.kind === "restaurant") || null; }

function renderCart() {
  const o = outletById(view.outlet);
  if (!o || !data.guest) return go({ name: "home" });
  const lines = Object.entries(cart.items).map(([id, q]) => ({ i: itemById(o, Number(id)), q })).filter(x => x.i);
  if (!lines.length) return go({ name: "outlet", id: o.id });
  const pool = o.deliver_pool, room = o.deliver_room;
  $("#view").innerHTML = `<div class="tb-page">
    <h1>🧾 ${esc(td().cart)}</h1>
    <form class="tb-card tb-form" id="of" novalidate>
      <div class="tb-items">${lines.map(({ i, q }) => `
        <div class="tb-item"><div class="info"><b>${q}× ${esc(L(i, "name"))}</b>
          <input name="n_${i.id}" maxlength="200" placeholder="${esc(td().itemNote)}" class="tb-inote"></div>
          <div class="act"><div class="tb-price">${eur(i.price * q)}</div>
            <div class="tb-qty"><button type="button" class="btn sm" data-dec="${i.id}">−</button><b>${q}</b><button type="button" class="btn sm" data-inc="${i.id}">+</button></div></div>
        </div>`).join("")}</div>
      <p style="font-size:1.2rem;text-align:right;margin:.8rem 0">${esc(td().total)}: <b>${eur(cartTotal(o))}</b></p>
      <div class="grid">
        <div class="field"><label>${esc(td().deliverTo)}</label><select name="deliver_to">
          ${room ? `<option value="room">${esc(td().toRoom)} ${esc(data.room)}</option>` : ""}${pool ? `<option value="pool">${esc(td().toPool)}</option>` : ""}</select></div>
        <div class="field" id="sunbedF"><label>${esc(td().sunbed)}</label><input name="location" maxlength="40" inputmode="numeric"></div>
        <div class="field"><label>${esc(td().payment)}</label><select name="pay">
          <option value="room">${esc(td().chargeRoom)}</option><option value="delivery">${esc(td().payDelivery)}</option></select></div>
      </div>
      <div class="field"><label>${esc(td().notes)}</label><textarea name="notes" maxlength="500"></textarea></div>
      <button class="btn primary" style="width:100%">${esc(td().send)} · ${eur(cartTotal(o))}</button>
    </form></div>`;
  const form = $("#of");
  const sunbed = () => { $("#sunbedF").style.display = form.elements.deliver_to.value === "pool" ? "" : "none"; };
  form.elements.deliver_to.onchange = sunbed; sunbed();
  // Αλλαγή ποσότητας χωρίς να χαθούν οι σημειώσεις που γράφτηκαν.
  const rerender = id => {
    const keep = {}; $$(".tb-inote", form).forEach(x => keep[x.name] = x.value);
    const f = formData(form);
    renderCart();
    const nf = $("#of"); if (!nf) return;
    Object.entries(keep).forEach(([k, v]) => { if (nf.elements[k]) nf.elements[k].value = v; });
    ["deliver_to", "location", "pay", "notes"].forEach(k => { if (f[k] !== undefined && nf.elements[k]) nf.elements[k].value = f[k]; });
    nf.elements.deliver_to.onchange();
    const b = $(`[data-inc="${id}"]`, nf); if (b) b.focus();
  };
  $$("[data-inc]", form).forEach(b => b.onclick = () => { const id = Number(b.dataset.inc); setQty(o, id, (cart.items[id] || 0) + 1); rerender(id); });
  $$("[data-dec]", form).forEach(b => b.onclick = () => { const id = Number(b.dataset.dec); setQty(o, id, (cart.items[id] || 0) - 1); if (!cartCount()) return go({ name: "outlet", id: o.id }); rerender(id); });
  form.onsubmit = async ev => {
    ev.preventDefault();
    const f = formData(form);
    const showErr = msg => { const x = $(".alert", form); if (x) x.remove(); form.insertAdjacentHTML("afterbegin", `<div class="alert err">${esc(msg)}</div>`); };
    if (f.deliver_to === "pool" && !f.location) return showErr(td().errors.sunbed);
    const items = Object.entries(cart.items).map(([id, qty]) => ({ id: Number(id), qty, notes: f["n_" + id] || undefined }));
    await busy($("button.primary", form), async () => {
      try {
        must(await sb.rpc("tablet_order", {
          p_token: token, p_outlet: o.id, p_items: items, p_deliver_to: f.deliver_to,
          p_location: f.deliver_to === "pool" ? f.location : null, p_notes: f.notes || null, p_charge_room: f.pay !== "delivery"
        }));
        cart = { outlet: null, items: {} };
        view = { name: "ordered" };
        await load();
      } catch (e) { showErr(errText(e)); if (["ERR_ITEMS", "ERR_UNAVAILABLE"].includes(e.message)) load(); }
    });
  };
}

function renderOrdered() {
  $("#view").innerHTML = `<div class="tb-card tb-big"><div class="ic">✅</div><h1>${esc(td().sentTitle)}</h1><p class="muted">${esc(td().sentText)}</p>
    <div class="row" style="justify-content:center;margin-top:1.4rem"><button class="btn" id="toReq">${t().myRequests}</button><button class="btn primary" id="toHome">${t().home}</button></div></div>`;
  $("#toReq").onclick = () => go({ name: "requests" });
  $("#toHome").onclick = () => go({ name: "home" });
}

// ---------------- Ρολόι, αδράνεια, ανανέωση ----------------
function tick() {
  $("#clock").textContent = new Date().toLocaleTimeString(lang === "el" ? "el-GR" : "en-GB", { hour: "2-digit", minute: "2-digit" });
}
tick();
setInterval(tick, 10000);

let idleTimer;
function resetIdle() {
  if (MOBILE) return;   // στο κινητό του πελάτη δεν γυρνάμε αυτόματα στην αρχική
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    const d = $("dialog"); if (d) d.close();
    if (token && view.name !== "home") { cart = { outlet: null, items: {} }; go({ name: "home" }); }
  }, IDLE_MS);
}
["pointerdown", "keydown"].forEach(ev => document.addEventListener(ev, resetIdle, { passive: true }));
resetIdle();

setInterval(() => { if (token && ["home", "requests", "sent", "ordered"].includes(view.name)) load(); }, REFRESH_MS);
document.addEventListener("visibilitychange", () => { if (!document.hidden && token) load(); });

load();
