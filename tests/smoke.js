/* 반영 전 자동 점검 — index.html 스크립트 문법 + 관리자/일반 계정으로 모든 탭 열어 보기 + 가짜 자료로 주요 화면 내용 확인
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
    if (role === "admin") { const before = errs.length; await p.evaluate(() => { switchTab("buy"); setBuySub("tax"); const H = btaxStore(); H["kk_2611"] = { rows: [{ d: "2026-11-30", a: "x1", b: "123-45-67890", n: "테스트상사", s: 1100, g: 1000, v: 100, i: "품목", t: "T" }] }; renderBuyTax(); btaxSet("q", "1234567890"); }); await p.waitForTimeout(400);
      const t = await p.evaluate(() => (document.getElementById("tab-buytax") || {}).innerText || ""); if (!t.includes("테스트상사")) bad("[admin] 매입 › 계산서: 올린 자료 검색이 안 됨");
      if (errs.length > before) bad(`[admin] 매입 › 계산서 오류: ${errs.slice(before).join(" / ").slice(0, 300)}`);
      await p.evaluate(() => { delete btaxStore()["kk_2611"]; setBuySub("close"); }); }
    if (role === "admin") for (const biz of ["pida", "mk", "bj"]) { await p.evaluate((k) => { switchTab("pos"); posBizSet(k); }, biz); await p.waitForTimeout(800); }
  }

  /* 3) 가짜 자료를 넣고 화면 내용 확인 — 포스매출(피다·마켓·보자기) 칸들, 관리자만 보이는 것 */
  const fake = () => {
    const mk = (base) => { const days = {}, di = {}, dh = {}; for (let d = 1; d <= 30; d++) { const dd = String(d).padStart(2, "0"), tot = base + d * 1000;
        days[dd] = [10, 20, 100000, tot - 100000, 0, tot, 0]; di[dd] = [0, 3, Math.round(tot * 0.6), 1, 2, tot - Math.round(tot * 0.6)]; dh[dd] = { "12": [6, Math.round(tot * 0.6)], "18": [4, tot - Math.round(tot * 0.6)] }; }
      return { "2611": { ym: "2611", days, di, dh, hours: { "12": [180, 1], "18": [120, 1] }, items: ["비빔밥", "막걸리"] } }; };
    for (const [k, base] of [["pida", 600000], ["mk", 1500000], ["bj", 300000]]) { const P = window.__pidaS[k]; P.loaded = true; P.loading = false; P.M = mk(base); P.ui = { view: "dash", per: "", q: "", item: "" }; }
    window.__mkpos.loaded = true;
    if (window.__cfmApp && window.__cfmApp.MONTHS) window.__cfmApp.MONTHS["2611"] = Object.assign(window.__cfmApp.MONTHS["2611"] || {}, { kkotbap: { catchGye: 1234000 } });
  };
  const viewOf = async (biz, view) => { await p.evaluate(([k, v]) => { switchTab("pos"); posBizSet(k); pidaSet("view", v); }, [biz, view]); await p.waitForTimeout(500);
    return p.evaluate(() => (document.getElementById("posBody") || {}).innerText || ""); };
  const has = (role, where, txt, want) => (t) => { if (t.includes(txt) !== want) bad(`[${role}] ${where}: '${txt}' ${want ? "이 안 보임" : "이 보이면 안 됨"}`); };
  for (const role of ["admin", "user"]) {
    await p.evaluate(async (r) => { S.user = { uid: "t", username: "t", role: r }; await showApp(); }, role);
    await p.waitForTimeout(800);
    await p.evaluate(fake);
    const before = errs.length;
    const d = await viewOf("pida", "dash");
    for (const x of ["기간 매출", "포스+캐치테이블 19,", "캐치테이블", "예약금 정산", "최고 매출", "최저 매출", "11/30", "· 부가세 포함 ~11/30"]) has(role, "피다 대시보드", x, true)(d);
    for (const x of ["마지막 날 매출", "영수증별상세현황", "(인사동)"]) has(role, "피다 대시보드", x, false)(d);
    for (const biz of ["mk", "bj"]) { const t = await viewOf(biz, "dash"); has(role, biz + " 대시보드", "최고 매출", true)(t); has(role, biz + " 대시보드", "예약금 정산", false)(t); has(role, biz + " 대시보드", "영수증별상세현황", false)(t); }
    for (const biz of ["pida", "mk", "bj"]) for (const v of ["trend", "month", "item", "time", "report"]) { const t = await viewOf(biz, v); if (t.trim().length < 30) bad(`[${role}] ${biz} ${v} 화면이 비어 있음`); }
    has(role, "피다 월간 보고서", "캐치테이블 1,234,000원", true)(await viewOf("pida", "report"));
    const bar = await p.evaluate(() => (document.getElementById("posBiz") || document.body).innerText);
    has(role, "포스매출 보기 줄", "빠진 날", role === "admin")(bar);
    await p.evaluate(() => { switchTab("jagum"); }); await p.waitForTimeout(500);
    has(role, "자금일보", "입력 · 수정", role === "admin")(await p.evaluate(() => document.getElementById("tab-jagum").innerText));
    await p.evaluate(() => { switchTab("withdraw"); }); await p.waitForTimeout(500);
    if (!(await p.evaluate(() => !!document.querySelector('#tab-withdraw .card-title input[type=search]')))) bad(`[${role}] 출금기록부: 거래처 검색칸이 제목 옆에 없음`);
    if (errs.length > before) bad(`[${role}] 가짜 자료 화면 오류: ${errs.slice(before).join(" / ").slice(0, 300)}`);
    console.log(`[${role}] 가짜 자료로 포스매출·자금일보·출금기록부 내용 확인`);
  }
  if (errs.length) console.log("페이지 오류 전체:", errs.slice(0, 10));
  await b.close();
  console.log(fail ? `\n점검 실패 ${fail}건` : "\n✅ 점검 통과");
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
