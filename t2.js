const { io } = require("socket.io-client");
const sleep = ms => new Promise(r=>setTimeout(r,ms));
const mk=(n,d)=>{const s=io("http://localhost:3000",{auth:{code:"CSTU2026",deviceId:d},reconnection:false,forceNew:true});s.onAny((ev,a)=>{if(ev!=="online")console.log(n,ev,a?JSON.stringify(a):"")});return s;};
(async()=>{
 const A=mk("A","aaaaaaaa-1"),B=mk("B","bbbbbbbb-2"); await sleep(300);
 A.emit("find");B.emit("find");await sleep(300);
 A.emit("message","www.x.com");await sleep(500);
 console.log("B (different device) still ok?"); B.emit("find"); await sleep(300);
 A.close();B.close();process.exit(0);
})();
