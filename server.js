// CSTU Strangers - anonymous chat server
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

// ====== EI KHANE SECRET CODE POLTAO ======
const SECRET_CODE = process.env.SECRET_CODE || "CSTU2026";
const PORT = process.env.PORT || 3000;
// =========================================

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 1e4 });

app.use(express.static(__dirname + "/public"));

const history = []; // last 100 messages (in memory only)
const failed = new Map(); // ip -> {count, until}

function isBlocked(ip) {
  const f = failed.get(ip);
  return f && f.until > Date.now();
}
function recordFail(ip) {
  const f = failed.get(ip) || { count: 0, until: 0 };
  f.count++;
  if (f.count >= 5) { f.until = Date.now() + 60_000; f.count = 0; }
  failed.set(ip, f);
}

// Secret code check - code chhara kew connect korte parbe na
io.use((socket, next) => {
  const ip = socket.handshake.address;
  if (isBlocked(ip)) return next(new Error("Onek beshi bhul try. 1 minute por abar chesta koro."));
  const code = String(socket.handshake.auth?.code || "").trim();
  if (code !== SECRET_CODE) {
    recordFail(ip);
    return next(new Error("Secret code bhul!"));
  }
  next();
});

function randomAlias() {
  const adj = ["Silent", "Brave", "Happy", "Sleepy", "Cool", "Funny", "Mystic", "Swift", "Calm", "Wild"];
  const noun = ["Tiger", "Hilsa", "Owl", "Ninja", "Panda", "Falcon", "Coder", "Fox", "Wolf", "Kingfisher"];
  const n = Math.floor(Math.random() * 90 + 10);
  return `${adj[Math.floor(Math.random() * adj.length)]}${noun[Math.floor(Math.random() * noun.length)]}${n}`;
}
const clean = (s, max) => String(s || "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, max);

io.on("connection", (socket) => {
  socket.data.alias = randomAlias();
  socket.data.last = 0;
  socket.emit("welcome", { alias: socket.data.alias, history });
  io.emit("online", io.engine.clientsCount);
  socket.broadcast.emit("system", `${socket.data.alias} joined`);

  socket.on("set-alias", (name) => {
    const a = clean(name, 20);
    if (!a) return;
    const old = socket.data.alias;
    socket.data.alias = a;
    socket.emit("alias-set", a);
    io.emit("system", `${old} is now ${a}`);
  });

  socket.on("message", (text) => {
    const t = clean(text, 500);
    const now = Date.now();
    if (!t || now - socket.data.last < 500) return; // spam limit
    socket.data.last = now;
    const msg = { id: socket.id, alias: socket.data.alias, text: t, time: now };
    history.push(msg);
    if (history.length > 100) history.shift();
    io.emit("message", msg);
  });

  socket.on("disconnect", () => {
    io.emit("online", io.engine.clientsCount);
    socket.broadcast.emit("system", `${socket.data.alias} left`);
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`CSTU Strangers chalu hoyeche: http://localhost:${PORT}`);
  console.log(`Secret code: ${SECRET_CODE}`);
});
