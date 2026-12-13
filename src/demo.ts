import { createServer } from "node:http";
import { once } from "node:events";

// A working shop and a faulty change with identical first paint. No network or external assets.
export function storeHTML(broken: boolean): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Soft Orbit — Side B Records</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#212122;background:#f8f6ee;font:18px/1.35 Arial,sans-serif}
button{color:inherit;cursor:pointer;font:inherit;border:0;background:none;padding:0}
button:focus-visible{outline:3px solid #3068fa;outline-offset:3px}button:hover{opacity:.83}
header,footer,.title,.line,.row,.pill,.brand,.format{display:flex;align-items:center;justify-content:space-between}
header{height:94px;padding:0 6%;border-bottom:1.5px solid}
.brand{font-weight:900;font-size:30px;letter-spacing:-1.6px;gap:12px}
.brand b{width:37px;height:37px;border:6px solid;border-radius:50%;box-shadow:inset 0 0 0 4px #f8f6ee,inset 0 0 0 10px}
.brand span{font-size:.65em;font-weight:600;letter-spacing:-.7px}
.pill{gap:12px;padding:9px 18px;font-size:18px;font-weight:600;border:1.5px solid;border-radius:40px}
.pill svg{width:20px;height:20px}
main{width:88%;max-width:1260px;margin:6.5vh auto;display:grid;grid-template-columns:52% 1fr;align-items:center;gap:6%}
.art{position:relative;display:grid;place-items:center;overflow:hidden;background:#e8e4d7;aspect-ratio:1 / 1.02}
.disc{position:absolute;width:74%;aspect-ratio:1;border-radius:50%;right:2%;top:13%;background:
radial-gradient(circle,#262427 0 3%,#eac28c 3% 30%,transparent 30%),
repeating-radial-gradient(circle,transparent 0 1px,#09090a66 1.4px 2px),
conic-gradient(#101011,#504e4a 14%,#101011 31%,#262524 50%,#68635a 62%,#151514 78%,#101011);
box-shadow:2px 6px 12px #24211655}
.cover{position:absolute;width:74%;left:6.7%;top:13%;box-shadow:4px 10px 24px #29140142}
.eyebrow,footer,.badge{font:bold 14px/1.4 'Liberation Mono',monospace;text-transform:uppercase;letter-spacing:1.6px}
.eyebrow{display:flex;align-items:center;gap:10px}
.eyebrow:before{content:"";width:10px;height:10px;border-radius:50%;background:#ff552e}
h1,h2,p{margin:0}h1{font-size:clamp(54px,6.65vw,105px);line-height:1;letter-spacing:-.076em;margin:19px 0 8px}
.artist{font-size:25px;letter-spacing:-.8px;color:#57564f}#tools{margin:36px 0 24px}
.line{font-size:23px;margin-bottom:16px;gap:6px;letter-spacing:-.5px}
.cta{width:100%;background:#202020;color:#fff;display:flex;align-items:center;justify-content:space-between;
font-size:24px;padding:20px 24px;min-height:74px;border-radius:8px;font-weight:600;letter-spacing:-.45px}
.cta span{font-size:31px;line-height:1}.row{display:flex;justify-content:space-between;border-top:1px solid #aba99f;
width:100%;font-size:21px;padding:17px 0;letter-spacing:-.35px}.row:after{content:"+";font-size:23px}
.row[aria-expanded=true]:after{content:"−"}.note{font-size:20px;margin:0 0 20px;line-height:1.5}
#bag{position:absolute;right:6%;top:84px;z-index:3;background:white;border:1px solid;border-radius:8px;padding:20px 30px}
#added{border:1.5px solid #152f23;background:#d9ebb7;border-radius:12px;padding:24px}
#added h2{font-size:clamp(26px,3.3vw,48px);letter-spacing:-1.8px;line-height:1.25}
#added p{font-size:21px;margin:6px 0 20px}.again{text-decoration:underline;font-size:18px}
footer{width:88%;margin:auto;border-top:1.5px solid;padding:21px 0;color:#444339;font-size:13px}
[hidden]{display:none!important}
@media(max-width:750px){
 header{height:72px}.brand{font-size:24px}.brand b{width:28px;height:28px}.brand span{display:none}
 .pill{font-size:16px;padding:5px 10px}main{display:block;margin:20px auto}.art{aspect-ratio:1.15;margin-bottom:24px}
 .disc,.cover{width:65%}.cover{left:10%}.disc{right:7%}h1{font-size:50px;margin-top:8px}
 .artist{font-size:19px}#tools{margin:22px 0}.line{font-size:18px}.cta{font-size:20px;min-height:58px;padding:14px 18px}
 footer{font-size:10px}#bag{top:64px}
}
</style></head>
<body>
<header>
  <div class="brand"><b></b>Side B<span>Independent records</span></div>
  <button class="pill" aria-expanded="false" id="basket" aria-label="View bag">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 8h16l1 13H3zM8 10V6a4 4 0 0 1 8 0v4"/></svg>
    <span id="count">Bag (0)</span>
  </button>
</header>
<div id="bag" hidden>Your bag is empty.</div>
<main>
  <div class="art">
    <div class="disc"></div>
    <svg viewBox="0 0 400 400" class="cover" role="img" aria-label="Orange and cobalt Soft Orbit record sleeve">
      <defs>
        <linearGradient id="warm" x1="0" x2="0.5" y2="1"><stop stop-color="#ffac46"/><stop offset="1" stop-color="#ff5027"/></linearGradient>
        <radialGradient id="planet" cx=".23" cy=".2" r=".8"><stop stop-color="#387aed"/><stop offset=".52" stop-color="#203abe"/><stop offset="1" stop-color="#11165e"/></radialGradient>
        <pattern id="grid" width="3" height="3" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".6" fill="#14142a" opacity=".22"/></pattern>
      </defs>
      <rect width="400" height="400" fill="url(#warm)"/>
      <g fill="#191814" font-family="Arial,sans-serif">
        <text x="20" y="46" font-weight="bold" font-size="35" letter-spacing="-2">Soft Orbit</text>
        <text x="382" y="42" font-size="16" font-weight="bold" text-anchor="end">Miro Vale</text>
      </g>
      <circle cx="200" cy="218" r="127" fill="url(#planet)"/>
      <g transform="rotate(-27 200 218)" stroke="#ffedb9" stroke-width="2.1" fill="none">
        ${Array.from(
          { length: 10 },
          (_, n) =>
            `<path d="M${44 - 6 * n},218a${156 + 6 * n},${13 + 6 * n} 0 0 0 ${312 + 12 * n},0Q${356 + 6 * n},${208 - 4 * n} 323,${211 - 4 * n}M${44 - 6 * n},218Q${44 - 6 * n},${208 - 4 * n} 77,${211 - 4 * n}"/>`
        ).join("")}
      </g>
      <circle cx="311" cy="102" r="22" fill="#ffeeba"/><rect width="400" height="400" fill="url(#grid)"/>
      <text x="22" y="379" font-family="monospace" font-size="12" font-weight="bold">SB—042  /  33⅓ RPM</text>
    </svg>
  </div>
  <section>
    <div class="eyebrow">New release &nbsp; / &nbsp; SB–042</div>
    <h1>Soft Orbit</h1>
    <p class="artist">Miro Vale</p>
    <div id="tools">
      <div id="initial">
        <div class="line"><span>12″ vinyl · First pressing</span><strong>$28</strong></div>
        <button id="choose" class="cta" aria-label="Choose edition">Choose edition <span aria-hidden="true">→</span></button>
      </div>
      <div id="choice" hidden>
        <div class="line"><span>● &nbsp;Standard black</span><strong>$28</strong></div>
        <button id="add" class="cta" aria-label="Add to bag">Add to bag <span aria-hidden="true">+</span></button>
      </div>
      <div id="added" hidden>
        <h2>✓ &nbsp;In your bag</h2><p>Soft Orbit · 1 record · $28</p>
        <button class="again" id="again">Continue browsing</button>
      </div>
    </div>
    <button class="row" aria-expanded="false" id="delivery">Delivery details</button>
    <p class="note" id="shipping" hidden>${broken ? "Delivery costs $9.00" : "Free delivery"} · 2–4 business days</p>
    <button class="row" aria-expanded="false" id="tracks">Track list</button>
    <p class="note" id="list" hidden>A1. Daylight &nbsp; / &nbsp; B1. Gravity</p>
  </section>
</main>
<footer><span>Independent since 1997</span><span>Berlin &nbsp; / &nbsp; 52°31′ N</span></footer>
<script>
  const byId = id => document.getElementById(id);
  for (const [toggle, panel] of [["basket","bag"],["delivery","shipping"],["tracks","list"]]) {
    byId(toggle).onclick = () => {
      byId(panel).hidden = !byId(panel).hidden;
      byId(toggle).setAttribute("aria-expanded", String(!byId(panel).hidden));
    };
  }
  byId("choose").onclick = () => { byId("initial").hidden = true; byId("choice").hidden = false; };
  function addRecord(){
    byId("choice").hidden = true; byId("added").hidden = false;
    byId("count").textContent = "Bag (1)"; byId("bag").textContent = "Soft Orbit · $28";
  }
  ${broken ? "// A refactor lost the event handler." : 'byId("add").onclick = addRecord;'}
  byId("again").onclick = () => { byId("added").hidden = true; byId("initial").hidden = false; };
</script></body></html>`;
}

export async function startDemo(port = 0) {
  const app = createServer((request, response) => {
    const path = request.url?.split("?")[0];
    if (path === "/before/" || path === "/after/") {
      response.writeHead(200, { "content-type": "text/html;charset=utf-8", "cache-control": "no-store" });
      response.end(storeHTML(path === "/after/"));
    } else {
      response.writeHead(404).end();
    }
  });
  app.listen(port, "127.0.0.1");
  await once(app, "listening");
  const address = app.address();
  if (!address || typeof address === "string") throw new Error("Missing local server address.");
  const root = `http://127.0.0.1:${address.port}`;
  return {
    before: root + "/before/",
    after: root + "/after/",
    close() {
      app.closeAllConnections();
      app.close();
    },
  };
}
