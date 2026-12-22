// Draws the presentation figures as SVG (1600 x 900). Usage: node make.cjs <output dir>
const fs = require("fs");
const path = require("path");
const out = process.argv[2];
fs.mkdirSync(out, { recursive: true });

const C = { navy: "#14213d", gold: "#f5b301", goldSoft: "#fff4cf", blue: "#3b5bdb", blueSoft: "#e7ecff", green: "#1f8a4c", greenSoft: "#dcf5e6", red: "#c92a2a", redSoft: "#ffe3e3", kraft: "#f0cf8f", kraftDark: "#d9a94e", soft: "#f3f5fa", line: "#c9d0e0", muted: "#68738a", white: "#ffffff" };
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const t = (x, y, s, o = {}) => `<text x="${x}" y="${y}" font-size="${o.size ?? 30}" font-weight="${o.weight ?? 400}" fill="${o.fill ?? C.navy}" text-anchor="${o.anchor ?? "middle"}">${esc(s)}</text>`;
const rect = (x, y, w, h, o = {}) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${o.rx ?? 18}" fill="${o.fill ?? C.white}" stroke="${o.stroke ?? "none"}" stroke-width="${o.sw ?? 0}"${o.dash ? ` stroke-dasharray="${o.dash}"` : ""}/>`;
const pill = (cx, y, s, bg, fg, o = {}) => { const w = o.w ?? Math.max(90, s.length * (o.size ?? 26) * 0.92 + 40); const h = o.h ?? 46; return rect(cx - w / 2, y, w, h, { rx: h / 2, fill: bg }) + t(cx, y + h / 2 + (o.size ?? 26) * 0.36, s, { size: o.size ?? 26, weight: 700, fill: fg }); };
const arrow = (x1, y1, x2, y2, o = {}) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${o.color ?? C.navy}" stroke-width="${o.sw ?? 5}" stroke-linecap="round" marker-end="url(#ah-${o.m ?? "navy"})"${o.dash ? ` stroke-dasharray="${o.dash}"` : ""}/>`;
const coin = (cx, cy, r = 20) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${C.gold}"/><circle cx="${cx}" cy="${cy}" r="${r * 0.62}" fill="#ffd95a" stroke="#c48f00" stroke-width="2"/>`;
const person = (cx, cy, letter, color, name) => `<circle cx="${cx}" cy="${cy}" r="42" fill="${color}"/>` + t(cx, cy + 15, letter, { size: 42, weight: 800, fill: "#fff" }) + (name ? t(cx, cy + 82, name, { size: 28, weight: 700 }) : "");
/** An envelope, w wide. kind: sealed | open | gone. label: the value on the paper of an open one. */
function env(cx, cy, w, kind, label = "") {
  const h = w * 0.62, x = cx - w / 2, y = cy - h / 2;
  if (kind === "open") {
    return `<polygon points="${x},${y + h * 0.18} ${cx},${y - h * 0.38} ${x + w},${y + h * 0.18}" fill="#e2b96a" stroke="${C.kraftDark}" stroke-width="3" stroke-linejoin="round"/>` +
      rect(x + w * 0.14, y - h * 0.26, w * 0.72, h * 0.8, { rx: 6, fill: "#fffdf6", stroke: "#d8d2bd", sw: 2 }) + t(cx, y + h * 0.16, label, { size: w * 0.2, weight: 800 }) +
      `<path d="M${x} ${y + h * 0.18} L${cx} ${y + h * 0.62} L${x + w} ${y + h * 0.18} L${x + w} ${y + h} L${x} ${y + h} Z" fill="${C.kraft}" stroke="${C.kraftDark}" stroke-width="3" stroke-linejoin="round"/>`;
  }
  const gone = kind === "gone";
  return `<g${gone ? ' opacity="0.55"' : ""}>` + rect(x, y, w, h, { rx: 10, fill: gone ? "#d9d9d9" : C.kraft, stroke: gone ? "#a8a8a8" : C.kraftDark, sw: 3 }) +
    `<polyline points="${x},${y + 4} ${cx},${y + h * 0.56} ${x + w},${y + 4}" fill="none" stroke="${gone ? "#a8a8a8" : C.kraftDark}" stroke-width="3" stroke-linejoin="round"/>` +
    `<circle cx="${cx}" cy="${y + h * 0.56}" r="${w * 0.13}" fill="${gone ? "#8a8a8a" : C.red}"/>` + t(cx, y + h * 0.56 + w * 0.06, gone ? "×" : "?", { size: w * 0.18, weight: 800, fill: "#fff" }) + "</g>";
}
const nft = (x, y, s) => rect(x, y, s, s, { rx: s * 0.14, fill: "#f3ecc8" }) + `<circle cx="${x + s * 0.42}" cy="${y + s * 0.36}" r="${s * 0.24}" fill="#8fd86a"/><polygon points="${x + s * 0.16},${y + s * 0.9} ${x + s * 0.55},${y + s * 0.32} ${x + s * 0.9},${y + s * 0.9}" fill="#5a2fd0"/>` + t(x + s * 0.53, y + s * 0.86, "NFT", { size: s * 0.15, weight: 800, fill: "#fff" });
const cyl = (x, y, w, h, fill, stroke) => `<path d="M${x} ${y + 18} v${h - 36} a${w / 2} 18 0 0 0 ${w} 0 v${-(h - 36)}" fill="${fill}" stroke="${stroke}" stroke-width="4"/><ellipse cx="${x + w / 2}" cy="${y + 18}" rx="${w / 2}" ry="18" fill="${fill}" stroke="${stroke}" stroke-width="4"/>`;

function page(name, title, body, sub = "") {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900" font-family="'Malgun Gothic','Pretendard','Apple SD Gothic Neo',sans-serif">
<defs>${["navy", "blue", "green", "red", "muted"].map((k) => `<marker id="ah-${k}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="${C[k]}"/></marker>`).join("")}</defs>
<rect width="1600" height="900" fill="#ffffff"/>
${t(80, 96, title, { size: 46, weight: 800, anchor: "start" })}${sub ? t(80, 142, sub, { size: 26, fill: C.muted, anchor: "start" }) : ""}
${body}
</svg>`;
  fs.writeFileSync(path.join(out, name + ".svg"), svg);
}

// 1. The problem
page("01-문제", "블록체인의 기록은 누구나 볼 수 있다", [
  rect(80, 190, 690, 630, { fill: C.redSoft }), t(425, 252, "금액을 그대로 내면", { size: 36, weight: 800, fill: C.red }),
  person(250, 400, "A", C.blue, ""), rect(170, 480, 160, 90, { rx: 10, fill: "#fff", stroke: C.line, sw: 3 }), t(250, 538, "3 ETH", { size: 34, weight: 800 }),
  person(600, 400, "B", "#0c8599", ""), rect(505, 480, 190, 90, { rx: 10, fill: "#fff", stroke: C.red, sw: 4 }), t(600, 538, "3.01 ETH", { size: 34, weight: 800, fill: C.red }),
  arrow(520, 400, 345, 500, { color: C.red, m: "red", dash: "4 12" }), t(425, 388, "본다", { size: 28, weight: 700, fill: C.red }),
  t(425, 660, "남의 금액을 보고", { size: 32 }), t(425, 708, "조금만 더 써서 이긴다", { size: 32, weight: 800 }),
  rect(830, 190, 690, 630, { fill: C.greenSoft }), t(1175, 252, "봉투에 넣어 내면", { size: 36, weight: 800, fill: C.green }),
  person(1000, 400, "A", C.blue, ""), env(1000, 530, 170, "sealed"), person(1350, 400, "B", "#0c8599", ""), env(1350, 530, 170, "sealed"),
  t(1175, 660, "입찰이 끝날 때까지", { size: 32 }), t(1175, 708, "아무도 금액을 모른다", { size: 32, weight: 800 }),
].join(""));

// 2. Three steps
page("02-봉투입찰-세단계", "봉투 입찰은 세 단계다", [
  ...[0, 1, 2].map((i) => rect(80 + i * 500, 190, 440, 520, { fill: C.soft })),
  ...[0, 1, 2].map((i) => `<circle cx="${140 + i * 500}" cy="${250}" r="34" fill="${C.navy}"/>` + t(140 + i * 500, 264, String(i + 1), { size: 38, weight: 800, fill: "#fff" })),
  t(330, 264, "봉투를 낸다", { size: 38, weight: 800 }), env(250, 440, 190, "sealed"), coin(400, 420, 26), coin(400, 462, 26), t(400, 520, "보증금", { size: 24, fill: C.muted }),
  t(300, 620, "금액은 숨기고", { size: 30 }), t(300, 664, "보증금만 맡긴다", { size: 30, weight: 800 }),
  t(830, 264, "봉투를 연다", { size: 38, weight: 800 }), env(800, 460, 220, "open", "4 ETH"),
  t(800, 620, "처음 넣은 금액과", { size: 30 }), t(800, 664, "같은지 검사한다", { size: 30, weight: 800 }),
  t(1320, 264, "나눈다", { size: 38, weight: 800 }), nft(1180, 350, 120), t(1240, 510, "낙찰자에게", { size: 26, fill: C.muted }), coin(1400, 390, 28), coin(1400, 440, 28), t(1400, 510, "판매자에게", { size: 26, fill: C.muted }),
  t(1300, 620, "가장 높은 금액이", { size: 30 }), t(1300, 664, "낙찰받는다", { size: 30, weight: 800 }),
  arrow(528, 450, 572, 450), arrow(1028, 450, 1072, 450),
  rect(80, 750, 1440, 90, { fill: C.goldSoft }), t(800, 806, "봉투 = 금액 + 비밀값 + 내 주소를 섞어 만든 암호 같은 값(해시). 거꾸로 풀 수 없고, 남이 베껴도 열 수 없다.", { size: 26, weight: 700, fill: "#7a5900" }),
].join(""), "어려운 말로는 Commit-Reveal");

// 3. The example
const ex = [["A", C.blue, "5", "3", "open", "패찰", "#e9ecf2", "#47526a", "5 돌려받음", C.greenSoft, C.green], ["B", "#0c8599", "4", "4", "open", "낙찰", C.green, "#fff", "NFT 받음", C.blueSoft, C.blue], ["C", "#e8590c", "2", "3", "open", "무효", C.redSoft, C.red, "2 돌려받음", C.greenSoft, C.green], ["D", "#9c36b5", "3", "", "gone", "안 열음", C.red, "#fff", "3 소각", C.redSoft, C.red]];
page("03-예시-네사람", "예시: 네 사람이 입찰하면", [
  ...ex.map(([n, col, dep, bid, kind, res, rbg, rfg, got, gbg, gfg], i) => { const x = 80 + i * 365, cx = x + 170; return rect(x, 180, 340, 490, { fill: C.soft }) + person(cx, 250, n, col, "") + coin(cx - 84, 330, 18) + t(cx + 14, 341, `보증금 ${dep}`, { size: 30, weight: 700 }) + env(cx, 470, 170, kind, bid) + pill(cx, 545, res, rbg, rfg, { w: 170 }) + pill(cx, 603, got, gbg, gfg, { w: 240, size: 28, h: 50 }); }),
  t(80, 724, "보증금 14 ETH는 이렇게 나뉜다", { size: 30, weight: 800, anchor: "start" }),
  rect(80, 746, 514, 80, { rx: 12, fill: C.green }), t(337, 798, "A에게 반환 5", { size: 30, weight: 800, fill: "#fff" }),
  rect(600, 746, 200, 80, { rx: 12, fill: C.green }), t(700, 798, "C 2", { size: 30, weight: 800, fill: "#fff" }),
  rect(806, 746, 406, 80, { rx: 12, fill: C.blue }), t(1009, 798, "판매자에게 4 (낙찰가)", { size: 30, weight: 800, fill: "#fff" }),
  rect(1218, 746, 302, 80, { rx: 12, fill: C.red }), t(1369, 798, "소각 3", { size: 30, weight: 800, fill: "#fff" }),
  t(1520, 868, "5 + 2 + 4 + 3 = 14. 남거나 모자라는 돈이 없다.", { size: 26, fill: C.muted, anchor: "end" }),
].join(""), "C는 보증금(2)보다 큰 금액(3)을 써서 무효, D는 봉투를 열지 않아 보증금을 잃는다");

// 4. Architecture
page("04-구조", "구조: 쓰는 길과 읽는 길이 다르다", [
  rect(80, 200, 300, 560, { fill: C.soft }), person(230, 300, "나", C.navy, ""), t(230, 400, "사용자", { size: 34, weight: 800 }), t(230, 446, "웹 화면 · 스크립트", { size: 24, fill: C.muted }), t(230, 560, "비밀값은", { size: 26 }), t(230, 598, "내 컴퓨터에만", { size: 26, weight: 800 }),
  rect(620, 200, 420, 200, { fill: "#fbfcff", stroke: C.navy, sw: 5 }), t(830, 276, "경매 컨트랙트", { size: 38, weight: 800 }), t(830, 322, "블록체인 위의 프로그램", { size: 26, fill: C.muted }), pill(830, 342, "원본", C.gold, C.navy, { w: 110 }),
  arrow(385, 300, 612, 300, { color: C.blue, m: "blue", sw: 7 }), t(498, 268, "쓰기", { size: 30, weight: 800, fill: C.blue }), t(498, 346, "맡기기 · 입찰 · 공개", { size: 22, fill: C.muted }),
  rect(1180, 200, 340, 200, { fill: C.soft }), t(1350, 286, "Indexer", { size: 38, weight: 800 }), t(1350, 332, "기록을 모으는 프로그램", { size: 24, fill: C.muted }),
  arrow(1046, 300, 1172, 300, { color: C.green, m: "green", sw: 7 }), t(1110, 268, "기록", { size: 28, weight: 800, fill: C.green }),
  cyl(1210, 540, 280, 220, C.greenSoft, C.green), t(1350, 650, "DB", { size: 40, weight: 800 }), t(1350, 694, "검색용 사본", { size: 26, fill: C.muted }),
  arrow(1350, 406, 1350, 528, { color: C.green, m: "green", sw: 7 }), t(1420, 476, "저장", { size: 28, weight: 800, fill: C.green }),
  rect(620, 560, 420, 200, { fill: C.soft }), t(830, 646, "조회 API", { size: 38, weight: 800 }), t(830, 692, "읽기만 한다", { size: 26, fill: C.muted }),
  arrow(1202, 660, 1048, 660, { color: C.muted, m: "muted", sw: 7 }), arrow(612, 660, 388, 660, { color: C.muted, m: "muted", sw: 7 }), t(498, 628, "읽기", { size: 30, weight: 800, fill: C.muted }), t(498, 706, "목록 · 상태 · 결과", { size: 22, fill: C.muted }),
  t(830, 470, "서버는 돈도 비밀값도 갖지 않는다", { size: 28, weight: 800 }), t(830, 508, "둘이 다르면 블록체인이 맞다", { size: 26, fill: C.muted }),
].join(""), "돈이 오가는 일은 블록체인에 직접, 찾아보는 일은 모아 둔 사본에서");

// 5. Timeline
const tl = [["9/29", "시작", "저장소 세팅"], ["~10/7", "학습 · 설계", "규칙 확정"], ["10/8", "컨트랙트", "경매 규칙"], ["10/12", "Indexer · API", "기록 모으기"], ["10/14", "스크립트", "실행 도구"], ["10/20", "통합 테스트", "README"], ["10/23", "웹 화면", "시연용"], ["10/27", "문제 해결", "Indexer 잠금"], ["10/29", "발표", "피드백 받음"], ["11/2~3", "재설계", "비교 · 문서"], ["12/22", "피드백 반영", "규칙 · 화면"], ["12/23", "발표", ""]];
page("05-타임라인", "진행 과정", [
  `<line x1="100" y1="480" x2="1500" y2="480" stroke="${C.line}" stroke-width="8" stroke-linecap="round"/>`,
  rect(96, 180, 1034, 54, { rx: 27, fill: C.blueSoft }), t(613, 217, "10월: 구현", { size: 28, weight: 800, fill: C.blue }),
  rect(1140, 180, 124, 54, { rx: 27, fill: C.goldSoft }), t(1202, 216, "11월", { size: 26, weight: 800, fill: "#7a5900" }),
  rect(1274, 180, 230, 54, { rx: 27, fill: C.greenSoft }), t(1389, 216, "12월: 보완", { size: 26, weight: 800, fill: C.green }),
  ...tl.map(([d, a, b], i) => { const x = 120 + i * 124, up = i % 2 === 0, key = i === 8 || i === 10 || i === 11; const yy = up ? 380 : 560; return `<line x1="${x}" y1="480" x2="${x}" y2="${up ? 430 : 530}" stroke="${C.line}" stroke-width="4"/><circle cx="${x}" cy="480" r="${key ? 18 : 13}" fill="${key ? C.gold : C.navy}" stroke="#fff" stroke-width="4"/>` + t(x, yy, d, { size: 26, weight: 800, fill: key ? "#a66f00" : C.navy }) + t(x, yy + (up ? -70 : 36), a, { size: 22, weight: 700 }) + t(x, yy + (up ? -40 : 66), b, { size: 20, fill: C.muted }); }),
  t(800, 760, "9월 29일부터 10월 27일까지 커밋한 날은 9일이다. 발표 뒤 받은 의견을 설계로 다시 정리했고, 12월에 그 일부를 구현했다.", { size: 26, fill: C.muted }),
].join(""), "2026년 9월 29일 ~ 12월 23일");

// 6. Feedback fix
const side = (x, head, col, bg, to, toFill, seller, note1, note2, bad) => [
  rect(x, 190, 700, 640, { fill: bg }), t(x + 350, 250, head, { size: 36, weight: 800, fill: col }),
  person(x + 150, 450, "D", "#9c36b5", ""), env(x + 150, 570, 150, "gone"), t(x + 150, 656, "봉투를 안 열었다", { size: 24, fill: C.muted }),
  arrow(x + 215, 450, x + 430, 450, { color: col, m: bad ? "red" : "green", sw: 7 }), coin(x + 300, 450, 22), t(x + 345, 424, "3", { size: 30, weight: 800 }),
  rect(x + 445, 380, 210, 140, { rx: 16, fill: toFill }), t(x + 550, 442, to, { size: 34, weight: 800, fill: "#fff" }), t(x + 550, 486, seller, { size: 24, fill: "#fff" }),
  t(x + 350, 730, note1, { size: 28 }), t(x + 350, 776, note2, { size: 28, weight: 800, fill: col }),
].join("");
page("06-피드백반영-몰수금", "피드백을 받고 고친 규칙", [
  side(80, "전 (10월)", C.red, C.redSoft, "판매자", C.navy, "낙찰가 4 + 3 = 7", "판매자가 다른 지갑으로 입찰하고", "안 열어도 돈이 돌아온다", true),
  side(820, "후 (12월)", C.green, C.greenSoft, "소각", C.red, "아무도 못 받는다", "판매자는 낙찰가 4만 받는다.", "안 열고 빠지면 보증금을 잃는다", false),
  t(800, 868, "막지 못하는 것: 판매자가 다른 지갑으로 입찰해 스스로 낙찰받는 것 (대금이 자기에게 돌아온다)", { size: 24, fill: C.muted }),
  `<path d="M 630 372 C 630 268, 250 268, 236 398" fill="none" stroke="${C.red}" stroke-width="5" stroke-dasharray="4 12" stroke-linecap="round" marker-end="url(#ah-red)"/>`, t(432, 362, "사실은 같은 사람", { size: 24, weight: 700, fill: C.red }),
].join(""), "봉투를 열지 않은 사람의 보증금은 누구에게 가야 하나");

// 7. Indexer incident
const blocks = (y, skipFrom, skipTo) => Array.from({ length: 10 }, (_, i) => { const x = 180 + i * 128, skipped = i >= skipFrom && i <= skipTo; return rect(x, y, 104, 80, { rx: 10, fill: skipped ? C.redSoft : C.soft, stroke: skipped ? C.red : C.line, sw: 3 }) + t(x + 52, y + 50, i === 3 || i === 5 ? "입찰" : i === 7 ? "공개" : "", { size: 24, weight: 700, fill: skipped ? C.red : C.navy }); }).join("");
page("07-문제해결-기록누락", "실제로 겪은 문제: 입찰 기록이 사라졌다", [
  t(80, 220, "원인", { size: 34, weight: 800, anchor: "start", fill: C.red }), t(180, 220, "기록을 모으는 프로그램이 두 개 켜져 있었고(하나는 예전 설정), 책갈피 하나를 같이 썼다", { size: 28, anchor: "start" }),
  blocks(260, 3, 5), t(110, 312, "블록", { size: 24, fill: C.muted }),
  pill(350, 380, "첫 번째가 여기까지 읽음", C.navy, "#fff", { w: 340, size: 24 }), pill(1050, 380, "두 번째가 책갈피를 여기로 옮김", C.red, "#fff", { w: 440, size: 24 }),
  `<path d="M 520 403 C 620 462, 740 462, 826 408" fill="none" stroke="${C.red}" stroke-width="5" stroke-dasharray="4 12" stroke-linecap="round" marker-end="url(#ah-red)"/>`, t(676, 488, "첫 번째는 그 사이를 건너뛴다", { size: 26, weight: 800, fill: C.red }),
  t(800, 530, "두 번째는 예전 주소를 보고 있어서, 그 구간을 읽고도 아무것도 저장하지 않았다", { size: 24, fill: C.muted }),
  `<line x1="80" y1="560" x2="1520" y2="560" stroke="${C.line}" stroke-width="3"/>`,
  t(80, 630, "해결", { size: 34, weight: 800, anchor: "start", fill: C.green }), t(180, 630, "한 번에 하나만 쓰도록 잠금을 걸었다", { size: 28, anchor: "start" }),
  rect(180, 680, 380, 130, { fill: C.greenSoft }), t(370, 736, "첫 번째 프로그램", { size: 28, weight: 800 }), t(370, 780, "잠금을 잡고 기록한다", { size: 24, fill: C.green }),
  rect(620, 680, 380, 130, { fill: C.redSoft }), t(810, 736, "두 번째 프로그램", { size: 28, weight: 800 }), t(810, 780, "이유를 알려 주고 멈춘다", { size: 24, fill: C.red }),
  rect(1060, 680, 460, 130, { fill: C.soft }), t(1290, 736, "이미 빠진 기록은", { size: 28, weight: 800 }), t(1290, 780, "처음부터 다시 읽어 채운다", { size: 24, fill: C.muted }),
].join(""), "시연을 준비하다가 정상적으로 한 입찰과 공개 일부가 화면에 나오지 않았다");

console.log(fs.readdirSync(out).join("\n"));
