"use strict";
const ts = () => new Date().toISOString().replace("T", " ").slice(0, 19);
const recent = [];
function push(level, msg, extra) {
  const line = `${ts()} ${level} ${msg}${extra ? " " + JSON.stringify(extra) : ""}`;
  recent.push(line); if (recent.length > 200) recent.shift();
  (level === "ERR" ? console.error : console.log)(line);
}
module.exports = {
  info: (m, x) => push("INF", m, x),
  warn: (m, x) => push("WRN", m, x),
  error: (m, x) => push("ERR", m, x),
  recent: () => recent.slice()
};
