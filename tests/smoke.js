/* 반영 전 자동 점검 — index.html 스크립트 문법 + 관리자/일반 계정으로 모든 탭 열어 보기
   실행: NODE_PATH=$(npm root -g) node tests/smoke.js
   (Playwright + Chromium 필요. 클라우드/네트워크는 막고 가짜 Firebase로 돌려요 — 실제 자료는 건드리지 않아요) */
const fs = require("fs"), path = require("path"), vm = require("vm");
const { chromium } = require("playwright");
const FILE = path.join(__dirname, "..", "index.html");
const html = fs.readFileSync(FILE, "utf8");
let fail = 0;
const bad = (m) => { fail++; console.log("❌ " + m); };

/* 1) 스크립트 문법 */
const re = /<script(\s[^>]*)?>([\s\S]*?)<\/script>/g;
let m, n = 0;
while ((m = re.exec(html))) {
  const attr = m[1] || "", code = m[2];
  if (/src=/.test(attr) || /type="(?!text\/javascript|module)/.test(attr) || code.trim().length < 5) continue;
  n++;
  try { new vm.Script(code, { filename: "script#" + n }); } catch (e) { bad(`스크립트 #${n} 문법 오류: ${e.message}`); }
}
console.log(`스크립트 ${n}개 문법 점검 끝`);

/* 2) 탭 열어 보기 */
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
  const errs = [];
  p.on("pageerror", (e) => errs.push(e.message));
  p.on("dialog", (d) => d.accept());
  await p.addInitScript(() => {
    const q = { get: async () => ({ exists: false, data: () => null, forEach() {}, docs: [] }), set: async () => {}, doc() { return q; }, collection() { return q; }, where() { return q; }, orderBy() { return q; }, limit() { return q; }, onSnapshot() { return () => {}; }, delete: async () => {} };
    const fsx = () => q; fsx.FieldValue = { delete: () => null, serverTimestamp: () => null }; fsx.FieldPath = { documentId: () => "__id__" };
    const auth = () => ({ onAuthStateChanged(cb) { setTimeout(() => cb(null), 0); return () => {}; }, signOut: async () => {}, currentUser: null, setPersistence: async () => {} });
    auth.Auth = { Persistence: { LOCAL: 1 } };
    window.firebase = { apps: [], initializeApp: () => ({ auth, firestore: fsx, name: "x" }), app: () => ({ auth, firestore: fsx }), auth, firestore: fsx };
  });
  await p.route(/^https?:/, (r) => r.abort());
  await p.goto("file://" + FILE);
  await p.waitForTimeout(1500);
  for (const role of ["admin", "user"]) {
    await p.evaluate(async (r) => { S.user = { uid: "t", username: "t", role: r }; window.loadAllData = async () => {}; await showApp(); }, role);
    await p.waitForTimeout(1200);
    const tabs = await p.evaluate(() => [...document.querySelectorAll("#tabbar .tab")].filter((t) => t.offsetParent && getComputedStyle(t).display !== "none").map((t) => t.dataset.tab));
    for (const t of tabs) {
      const before = errs.length;
      await p.evaluate((t) => switchTab(t), t);
      await p.waitForTimeout(t === "confirmapp" ? 2500 : 900);
      const st = await p.evaluate((t) => { const el = document.getElementById("tab-" + t); return { ok: !!el && !el.classList.contains("hidden"), len: el ? el.innerText.trim().length : 0, docW: document.documentElement.scrollWidth, w: innerWidth }; }, t);
      if (!st.ok) bad(`[${role}] ${t} 탭이 안 열림`);
      else if (st.len < 10) bad(`[${role}] ${t} 탭이 비어 있음`);
      if (st.docW > st.w + 1) bad(`[${role}] ${t} 탭에서 가로 스크롤 생김 (${st.docW} > ${st.w})`);
      if (errs.length > before) bad(`[${role}] ${t} 탭 오류: ${errs.slice(before).join(" / ").slice(0, 300)}`);
    }
    console.log(`[${role}] 탭 ${tabs.length}개 열어 봄: ${tabs.join(", ")}`);
    if (role === "admin") for (const biz of ["pida", "mk", "bj"]) { await p.evaluate((k) => { switchTab("pos"); posBizSet(k); }, biz); await p.waitForTimeout(800); }
  }
  if (errs.length) console.log("페이지 오류 전체:", errs.slice(0, 10));
  await b.close();
  console.log(fail ? `\n점검 실패 ${fail}건` : "\n✅ 점검 통과");
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
