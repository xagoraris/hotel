// Ανάγνωση της αναφοράς «Accommodations: Active» του Hotelizer (Excel → γραμμές για την εισαγωγή).
// Δέχεται τον πίνακα γραμμών του φύλλου (array of arrays) όπως τον δίνει το SheetJS με cellDates.
(function (root) {
  function norm(s) { return String(s == null ? "" : s).trim().toLowerCase().replace(/\s+/g, " "); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function isoDate(v) {
    if (v == null || v === "") return null;
    if (v instanceof Date && !isNaN(v)) {
      // Το SheetJS δίνει τοπική ώρα· στρογγυλεύουμε στην πλησιέστερη μέρα.
      var d = new Date(v.getTime() + 12 * 3600 * 1000);
      return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
    }
    var s = String(v).trim(), m;
    if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return m[1] + "-" + m[2] + "-" + m[3];
    if ((m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/))) {
      var y = m[3].length === 2 ? "20" + m[3] : m[3];
      return y + "-" + pad(+m[2]) + "-" + pad(+m[1]);
    }
    return null;
  }
  function num(v) {
    if (typeof v === "number") return v;
    var s = String(v == null ? "" : v).replace(/[€\s]/g, "");
    if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
    else s = s.replace(/,/g, "");
    var n = parseFloat(s);
    return isNaN(n) ? null : n;
  }

  function parseHotelizer(aoa) {
    var h = -1;
    for (var i = 0; i < Math.min(aoa.length, 30); i++) {
      var r = (aoa[i] || []).map(norm);
      if (r.indexOf("arrival") >= 0 && r.indexOf("departure") >= 0) { h = i; break; }
    }
    if (h < 0) throw new Error("Δεν βρέθηκε η γραμμή επικεφαλίδων (Arrival / Departure). Είναι η αναφορά «Accommodations: Active»;");
    var head = aoa[h].map(norm);
    function col() { for (var k = 0; k < arguments.length; k++) { var j = head.indexOf(arguments[k]); if (j >= 0) return j; } return -1; }
    var C = {
      title: col("reservation", "reservation name"), book: col("book date", "booked"), status: col("status"),
      source: col("source", "channel"), guest: col("guest", "guest name"), type: col("room type code", "room type"),
      room: col("room", "room number"), arrival: col("arrival", "check in"), departure: col("departure", "check out"),
      adults: col("adults"), children: col("children"), total: col("total", "grand total"),
      code: col("reservation code", "res id", "reservation id", "code", "res. code"),
      email: col("email", "e-mail", "guest email", "booker email", "contact email"),
      paid: col("paid", "paid total", "payments", "πληρωμένο"),
      balance: col("balance", "υπόλοιπο", "due", "balance due")
    };
    if (C.arrival < 0 || C.departure < 0 || C.guest < 0) throw new Error("Λείπουν στήλες (Guest, Arrival, Departure).");
    function get(r, k) { return C[k] >= 0 ? r[C[k]] : null; }

    var out = [];
    for (var i2 = h + 1; i2 < aoa.length; i2++) {
      var r2 = aoa[i2] || [];
      var a = isoDate(get(r2, "arrival")), d = isoDate(get(r2, "departure"));
      if (!a || !d) continue;
      var room = get(r2, "room");
      out.push({
        title: String(get(r2, "title") || "").replace(/\s+/g, " ").trim(),
        book: String(get(r2, "book") || "").trim(),
        code: String(get(r2, "code") || "").trim(),
        status: String(get(r2, "status") || "").trim(),
        source: String(get(r2, "source") || "").trim(),
        guest: String(get(r2, "guest") || "").replace(/\s+/g, " ").trim(),
        type: String(get(r2, "type") || "").trim().toUpperCase(),
        email: (String(get(r2, "email") || "").trim().toLowerCase().match(/[^\s,;]+@[^\s,;]+\.[^\s,;]+/) || [null])[0],
        room: room == null || room === "" ? null : String(room).trim(),
        arrival: a, departure: d,
        adults: num(get(r2, "adults")), children: num(get(r2, "children")), total: num(get(r2, "total"))
      });
      var last = out[out.length - 1];
      if (C.paid >= 0 && num(get(r2, "paid")) != null) last.paid = num(get(r2, "paid"));
      if (C.balance >= 0 && num(get(r2, "balance")) != null) last.balance = num(get(r2, "balance"));
    }
    // Σταθερό κλειδί για να ξαναβρίσκουμε την ίδια διαμονή σε επόμενες εισαγωγές.
    var groups = {};
    out.forEach(function (x) {
      var g = x.code ? "c:" + x.code : "h:" + [x.title, x.book, x.arrival, x.departure].join("|");
      (groups[g] = groups[g] || []).push(x);
    });
    Object.keys(groups).forEach(function (g) {
      groups[g].sort(function (p, q) { return (p.type + "|" + p.guest).localeCompare(q.type + "|" + q.guest); });
      groups[g].forEach(function (x, n) { x.key = g + "#" + n; });
    });
    return out;
  }

  root.parseHotelizer = parseHotelizer;
  if (typeof module !== "undefined") module.exports = parseHotelizer;
})(typeof window !== "undefined" ? window : this);
