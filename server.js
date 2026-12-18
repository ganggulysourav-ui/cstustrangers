// CSTU Strangers - 1-to-1 anonymous random chat
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

// ====== EI KHANE SECRET CODE POLTAO ======
const SECRET_CODE = process.env.SECRET_CODE || "CSTU2026";
const PORT = process.env.PORT || 3000;
const MAX_STRIKES = 2;            // koybar niyom bhangle ban
const BAN_MS = 10 * 60 * 1000;    // ban er somoy (10 minute)
// =========================================

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 1e4 });
app.use(express.static(__dirname + "/public"));

/* ---------------- Moderation ---------------- */
const collapse = (s) => s.replace(/(.)\1+/g, "$1");

// Shob jaygay khujbe (substring)
const STEMS = ["fuck", "fuk", "fck", "porn", "pussy", "whore", "slut", "blowjob", "bitch", "horny",
  "nude", "rape", "molest", "khanki", "khankir", "chudi", "chudbo", "chudmu", "chudte", "chudir",
  "bhosd", "bhoda", "magir", "haramjada", "haramzada", "harami", "shuorer", "kuttar",
  "চুদ", "মাগি", "মাগী", "খানকি", "খানকী", "বেশ্যা", "হারামি", "হারামজাদা", "ভোদা", "গুদ",
  "শুয়োর", "কুত্তার", "সেক্স", "পর্ন", "নগ্ন", "ধর্ষণ"].map(collapse);
// Shudhu purno shobdo hishebe khujbe
const WORDS = ["sex", "sexy", "sexting", "dick", "cock", "tits", "boobs", "boob", "cum", "anal",
  "naked", "kys", "penis", "vagina", "nunu", "randi", "rondi", "bessha", "beshya", "shuor",
  "chud", "chuda", "chod", "choda", "chodna", "chodon", "magi", "voda", "asshole", "slutty",
  "dickhead", "motherfucker", "pervert", "kill yourself"].map(collapse);
const LINK_RE = /(https?:\/\/|www\.|\bt\.me\b|\bwa\.me\b|\bbit\.ly\b|[a-z0-9-]+\s?\.\s?(com|net|org|io|me|xyz|bd|link|ly|gl|co|info|app|tk|ru|in|gg|tv|to|cc|site|online)\b|\b(dot|ডট)\s?(com|net|org|কম)\b)/i;

function normalize(text) {
  let s = text.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  s = s.replace(/0/g, "o").replace(/1/g, "i").replace(/3/g, "e").replace(/4/g, "a")
       .replace(/5/g, "s").replace(/7/g, "t").replace(/@/g, "a").replace(/\$/g, "s");
  s = s.replace(/[^a-z\u0980-\u09ff\s]/g, " ");
  s = s.replace(/\b(?:[a-z] ){2,}[a-z]\b/g, (m) => m.replace(/ /g, "")); // "f u c k"
  return collapse(s).replace(/\s+/g, " ").trim();
}
function checkMessage(text) {
  if (LINK_RE.test(text) || LINK_RE.test(text.replace(/\s/g, ""))) return "link";
  const n = normalize(text);
  for (const w of STEMS) if (n.includes(w)) return "bad";
  const padded = " " + n + " ";
  for (const w of WORDS) if (padded.includes(" " + w + " ")) return "bad";
  return null;
}

/* ---------------- State ---------------- */
const queue = [];
const strikes = new Map();  // ip -> count
const reports = new Map();  // ip -> count
const bans = new Map();     // ip -> until
// Campus WiFi te onek jon ek IP te thake, tai browser-er device id diye gunbe (na thakle IP)
const ipOf = (s) => {
  const id = String(s.handshake.auth?.deviceId || "").replace(/[^a-zA-Z0-9-]/g, "").slice(0, 64);
  if (id.length >= 8) return "d:" + id;
  return (s.handshake.headers["x-forwarded-for"] || "").split(",")[0].trim() || s.handshake.address;
};
const banned = (ip) => bans.has(ip) && bans.get(ip) > Date.now();
const ban = (ip) => { bans.set(ip, Date.now() + BAN_MS); strikes.delete(ip); reports.delete(ip); };

io.use((socket, next) => {
  const ip = ipOf(socket);
  if (banned(ip)) {
    const m = Math.ceil((bans.get(ip) - Date.now()) / 60000);
    return next(new Error(`Niyom bhangar jonno tumi ${m} minute block.`));
  }
  const code = String(socket.handshake.auth?.code || "").trim();
  if (code !== SECRET_CODE) return next(new Error("Secret code bhul!"));
  next();
});

function partnerOf(s) { return s.data.partner ? io.sockets.sockets.get(s.data.partner) : null; }
function leaveQueue(s) { const i = queue.indexOf(s); if (i >= 0) queue.splice(i, 1); }
function endChat(s) {
  leaveQueue(s);
  const p = partnerOf(s);
  s.data.partner = null;
  if (p) { p.data.partner = null; p.emit("partner-left"); }
}
function find(s) {
  if (s.data.partner) return;
  leaveQueue(s);
  while (queue.length) {
    const o = queue.shift();
    if (o.id === s.id || !o.connected || o.data.partner) continue;
    s.data.partner = o.id; o.data.partner = s.id;
    s.emit("matched"); o.emit("matched");
    return;
  }
  queue.push(s);
  s.emit("searching");
}
const broadcastOnline = () => io.emit("online", io.engine.clientsCount);

io.on("connection", (socket) => {
  socket.data.partner = null;
  socket.data.last = 0;
  socket.emit("ready");
  broadcastOnline();

  socket.on("find", () => find(socket));

  socket.on("next", () => { endChat(socket); find(socket); });

  socket.on("stop", () => { endChat(socket); socket.emit("stopped"); });

  socket.on("typing", (on) => { const p = partnerOf(socket); if (p) p.emit("typing", !!on); });

  socket.on("message", (text) => {
    const p = partnerOf(socket);
    const t = String(text || "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 500);
    const now = Date.now();
    if (!p || !t || now - socket.data.last < 400) return;
    socket.data.last = now;

    const bad = checkMessage(t);
    if (bad) {
      const ip = ipOf(socket);
      const n = (strikes.get(ip) || 0) + 1;
      strikes.set(ip, n);
      endChat(socket);
      if (n >= MAX_STRIKES) {
        ban(ip);
        socket.emit("banned", { minutes: BAN_MS / 60000 });
        socket.disconnect(true);
      } else {
        socket.emit("warning", {
          reason: bad,
          left: MAX_STRIKES - n,
        });
      }
      return;
    }
    // shudhu partner pabe, onno kew na
    p.emit("message", { text: t, time: now });
  });

  socket.on("report", () => {
    const p = partnerOf(socket);
    if (!p) return;
    const pip = ipOf(p);
    const n = (reports.get(pip) || 0) + 1;
    reports.set(pip, n);
    endChat(socket);
    socket.emit("reported");
    if (n >= 3) { ban(pip); p.emit("banned", { minutes: BAN_MS / 60000 }); p.disconnect(true); }
  });

  socket.on("disconnect", () => { endChat(socket); broadcastOnline(); });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`CSTU Strangers chalu hoyeche: http://localhost:${PORT}`);
  console.log(`Secret code: ${SECRET_CODE}`);
});
