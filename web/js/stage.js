// 경매 진행 화면 (design.md 17번 B), the first screen: the current auction from start to payout on one
// page, drawn so that someone who has never seen an auction contract can follow it.
//   top     the four phases as pictures, one line of what to do next, the time button, 새 경매 시작
//   middle  the auctioned NFT and who holds it now; one card per demo account, where a bid is an
//           envelope: sealed while the value is hidden, opened once it is revealed
//   below   where every deposit went (a bar), then the bids and the result as the API has them
// Each part is redrawn only when what it shows changed, so the bid inputs survive the 3 s refresh.
import { ApiError, getAuction, listAuctions } from "./api.js";
import { ROLES, bidLook, cardFor, depositFate, guide, headline, loadStage, ownerName } from "./demo.js";
import { el, replace } from "./dom.js";
import { formatEth, formatEthShort, shortAddress } from "./format.js";
import { arrowIcon, coinIcon, crownIcon, envelopeArt, eyeIcon, lockIcon, nftArt } from "./icons.js";
import { bidsTable, phaseSteps, resultBlock } from "./views.js";

/** @typedef {import("./participate.js").Participation} Participation */
/** @typedef {import("./demo.js").Stage} Stage */
/** @typedef {import("./demo.js").Person} Person */
/** @typedef {import("./views.js").AsOf} AsOf */

/**
 * What the screen needs besides the Stage: the auction's totals on chain, the API's copy, and names.
 * @typedef {{
 *   leader: string,
 *   highestBid: bigint,
 *   totalDeposits: bigint,
 *   names: Record<string, string>,
 *   api: { asOf: AsOf, auction: import("./views.js").Auction & { bids: import("./views.js").Bid[] } } | null,
 * }} View
 *   leader: lowercase address of the highest valid bid so far, "" when there is none
 */

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

/** A part of the screen that is replaced only when its key changes. */
class Part {
  /** @param {HTMLElement} box */
  constructor(box) {
    this.box = box;
    this.key = "";
  }

  /**
   * @param {string} key
   * @param {() => Array<Node | string | null>} build
   */
  show(key, build) {
    if (key === this.key) return;
    this.key = key;
    replace(this.box, .../** @type {Array<Node | string>} */ (build().filter((x) => x !== null)));
  }
}

/**
 * A button that is off for a reason (design.md 17번: an off button says why). The reason is written
 * under the button, or only in its tooltip when `quiet` (the number next to it already says why).
 * @param {string} label
 * @param {string} reason empty: the button can be pressed
 * @param {() => void} onClick
 * @param {string} [cls]
 * @param {boolean} [quiet]
 */
function actionButton(label, reason, onClick, cls = "", quiet = false) {
  const button = el("button", { type: "button", class: cls }, label);
  if (reason) {
    button.setAttribute("disabled", "");
    button.setAttribute("title", reason);
  } else button.addEventListener("click", onClick);
  return el("span", { class: "action" }, button, reason && !quiet ? el("span", { class: "why" }, reason) : null);
}

/** "5 ETH" → "5": inside the bar the unit is in the legend. */
const ethNumber = (/** @type {bigint} */ wei) => formatEth(wei.toString()).replace(" ETH", "");

/**
 * What demo.js needs from a View to decide how an envelope looks and where a deposit is.
 * @param {View} view
 * @returns {import("./demo.js").AuctionFacts}
 */
const factsOf = (view) => ({ leader: view.leader, highestBid: view.highestBid, apiBids: view.api?.auction.bids ?? null });

const FATE_LABEL = { held: "컨트랙트가 보관 중", refund: "입찰자에게 반환", price: "낙찰가 → 판매자", forfeit: "몰수 → 판매자" };

export class StageScreen {
  /** @param {Participation} p */
  constructor(p) {
    this.p = p;
    this.top = new Part(el("section", { class: "hero" }));
    this.item = new Part(el("section", { class: "panel item" }));
    /** One card per demo account. The parts are separate so one changing never redraws the bid form. */
    this.cards = ROLES.map((role) => {
      const wallet = new Part(el("p", { class: "wallet" }));
      const look = new Part(el("div", { class: "look" }));
      const action = new Part(el("div", { class: "card-action" }));
      const ledger = new Part(el("div", { class: "card-ledger" }));
      const box = el(
        "section",
        { class: role.seller ? "card seller" : "card" },
        el(
          "header",
          { class: "card-head" },
          el("span", { class: `avatar avatar-${role.index}` }, role.seller ? "판" : role.name),
          el("div", {}, el("h3", {}, role.seller ? "판매자" : `입찰자 ${role.name}`), wallet.box),
        ),
        role.note ? el("p", { class: "role-note" }, role.note) : null,
        look.box,
        action.box,
        ledger.box,
      );
      return { role, box, wallet, look, action, ledger };
    });
    this.money = new Part(el("section", { class: "panel money" }));
    this.record = new Part(el("div", { class: "record" }));
    this.result = new Part(el("div"));
    this.tools = new Part(el("details", { class: "tools" }));
    const [sellerCard, ...bidderCards] = this.cards;
    this.scene = el(
      "div",
      { class: "scene" },
      el("div", { class: "scene-side" }, this.item.box, sellerCard ? sellerCard.box : null),
      // The bar of deposits sits under the bidders: it is their money.
      el("div", { class: "scene-main" }, el("div", { class: "bidders" }, bidderCards.map((c) => c.box)), this.money.box),
    );
    this.recordPanel = el("section", { class: "panel" }, this.record.box, el("h2", {}, "결과"), this.result.box);
    this.root = el("div", { class: "stage" }, this.top.box, this.scene, this.recordPanel, this.tools.box);
    /** The API's copy of the current auction from the last refresh, for the cards' first draw. */
    this.api = /** @type {View["api"]} */ (null);
    this.running = false;
    this.again = false;
  }

  /**
   * Reads the chain and the API and updates what changed. Returns the API's asOf for the header.
   * Calls that arrive while one is running are folded into one more run.
   * @returns {Promise<AsOf | null>}
   */
  async refresh() {
    if (this.running) {
      this.again = true;
      return null;
    }
    this.running = true;
    try {
      let asOf;
      do {
        this.again = false;
        asOf = await this.update();
      } while (this.again);
      return asOf;
    } finally {
      this.running = false;
    }
  }

  async update() {
    const p = this.p;
    const ready = !p.connecting && p.chain !== null && p.store !== null;
    // Without a node there is nothing the cards could do.
    for (const box of [this.scene, this.recordPanel, this.tools.box]) box.hidden = !ready;
    if (p.connecting) {
      this.top.show("connecting", () => [el("h1", {}, "경매 진행"), el("p", { class: "hero-note" }, "노드에 연결하는 중…")]);
      return (await listAuctions("")).asOf;
    }
    if (!p.chain || !p.store) {
      this.top.show(`off:${p.problem}`, () => [
        el("h1", {}, "경매 진행"),
        el("p", { class: "hero-warn" }, p.problem || "브라우저 저장소를 쓸 수 없어 참여 기능을 쓸 수 없습니다 (secret을 저장할 곳이 없음)"),
        p.rpcWarning ? el("p", { class: "hero-warn" }, p.rpcWarning) : null,
        el("p", { class: "hero-note" }, "경매 조회는 위 메뉴의 경매 목록에서 할 수 있습니다."),
      ]);
      return (await listAuctions("")).asOf;
    }

    const stage = await loadStage(p.chain, p.store, p.accounts.slice(0, ROLES.length).map((a) => a.address));
    const view = await this.loadView(stage);
    // Everything read from the chain is drawn first, so the cards work even while the API is down.
    this.showTop(stage);
    this.showItem(stage);
    for (const card of this.cards) this.showCard(card, stage, view);
    this.showMoney(stage, view);
    this.showTools();
    const asOf = await this.loadApi(stage, view);
    for (const card of this.cards) this.showLook(card, stage, view);
    this.showRecord(stage, view, asOf);
    return asOf;
  }

  /**
   * The auction's totals from the chain (getAuction), and the names of the demo accounts.
   * @param {Stage} s
   * @returns {Promise<View>}
   */
  async loadView(s) {
    /** @type {Record<string, string>} */
    const names = {};
    for (const person of s.people) names[person.address.toLowerCase()] = person.role.seller ? "판매자" : person.role.name;
    /** @type {View} */
    const view = { leader: "", highestBid: 0n, totalDeposits: 0n, names, api: null };
    if (s.auctionId === null || !this.p.chain) return view;
    if (this.api && this.api.auction.auctionId === s.auctionId.toString()) view.api = this.api;
    try {
      /** @type {any} */
      const a = await this.p.chain.auction.getFunction("getAuction")(s.auctionId);
      const highestBidder = String(a.highestBidder);
      view.leader = highestBidder === ZERO_ADDRESS ? "" : highestBidder.toLowerCase();
      view.highestBid = BigInt(a.highestBid);
      view.totalDeposits = BigInt(a.totalDeposits);
    } catch {
      // Extra information: without it the cards still work, only "현재 최고가" and the bar are missing.
    }
    return view;
  }

  /**
   * The current auction as the API has it (Indexer → DB, design.md 17번 A). 404: not indexed yet.
   * @param {Stage} s
   * @param {View} view
   * @returns {Promise<AsOf>}
   */
  async loadApi(s, view) {
    if (s.auctionId !== null) {
      try {
        const data = await getAuction(s.auctionId.toString());
        this.api = view.api = data;
        return data.asOf;
      } catch (err) {
        if (!(err instanceof ApiError) || err.status !== 404) throw err;
      }
    }
    this.api = view.api = null;
    return (await listAuctions("")).asOf;
  }

  /** @param {Stage} s */
  showTop(s) {
    const g = guide(s);
    const h = headline(s);
    this.top.show(JSON.stringify([s.auctionId?.toString(), s.phase, g.text, h, this.p.rpcWarning]), () => [
      el(
        "div",
        { class: "hero-head" },
        el(
          "h1",
          {},
          s.auctionId === null ? "경매 진행" : `경매 ${s.auctionId}번`,
          s.auctionId === null ? null : el("a", { href: `#/auctions/${s.auctionId}`, class: "hero-link" }, "조회 화면으로 보기"),
        ),
        actionButton("＋ 새 경매 시작", "", () => void this.p.startAuction(), "ghost"),
      ),
      phaseSteps(s.phase),
      el(
        "div",
        { class: "guide" },
        el(
          "div",
          { class: "guide-text" },
          el(
            "strong",
            {},
            h.title,
            h.total > 0
              ? el(
                  "span",
                  { class: "pips", title: `${h.done}/${h.total}` },
                  Array.from({ length: h.total }, (_, i) => el("i", { class: i < h.done ? "on" : "" })),
                  ` ${h.done}/${h.total}`,
                )
              : null,
          ),
          el("span", {}, s.phase === "none" ? '오른쪽 위의 "새 경매 시작"을 누르세요.' : g.text),
        ),
        g.move === null
          ? null
          : el(
              "div",
              { class: "guide-move" },
              actionButton(
                `${g.moveLabel} ▶`,
                "",
                () => void this.p.moveTime(/** @type {bigint} */ (s.auctionId), /** @type {"reveal" | "end"} */ (g.move)),
                "gold",
              ),
              el("small", { title: "노드의 블록 시간을 이 경매의 마감 시각으로 옮깁니다. 되돌릴 수 없습니다." }, "시간 건너뛰기 · 테스트 노드 전용"),
            ),
      ),
      this.p.rpcWarning ? el("p", { class: "hero-warn" }, this.p.rpcWarning) : null,
    ]);
  }

  /**
   * The auctioned NFT and who holds it now: 판매자 → 경매 컨트랙트 (보관) → 낙찰자. Read from the chain
   * (ownerOf), so it moves with the phase (design.md 17번).
   * @param {Stage} s
   */
  showItem(s) {
    const nft = s.nft;
    if (!nft || !this.p.chain) {
      this.item.show(`none:${s.phase}`, () => [
        el("h2", {}, "경매 물건"),
        el("p", { class: "muted" }, s.auctionId === null ? "경매를 시작하면 NFT 한 개가 올라옵니다." : "NFT 소유자를 읽지 못했습니다."),
      ]);
      return;
    }
    const auctionContract = this.p.chain.deployment.blindAuction;
    const name = ownerName(nft.owner, auctionContract, s.people);
    const owner = nft.owner.toLowerCase();
    const seller = s.people.find((p) => p.role.seller);
    const at = owner === auctionContract.toLowerCase() ? 1 : seller && owner === seller.address.toLowerCase() ? 0 : 2;
    const stops = ["판매자", "경매 컨트랙트", at === 2 ? `낙찰자 ${name}` : "낙찰자"];
    this.item.show(JSON.stringify([nft.contract, nft.tokenId.toString(), nft.owner]), () => [
      el("h2", {}, "경매 물건"),
      el("div", { class: "item-art" }, nftArt(nft.tokenId)),
      el("p", { class: "item-name" }, `NFT 토큰 ${nft.tokenId}번`),
      el(
        "ol",
        { class: "holder" },
        stops.map((label, i) => el("li", { class: i === at ? "here" : "" }, i === 1 ? lockIcon() : null, label)),
      ),
      el("p", { class: "holder-now", title: nft.owner }, "지금 가진 곳: ", el("strong", {}, name)),
    ]);
  }

  /**
   * @param {{ role: import("./demo.js").Role, wallet: Part, look: Part, action: Part, ledger: Part }} card
   * @param {Stage} s
   * @param {View} view
   */
  showCard(card, s, view) {
    const person = /** @type {Person} */ (s.people[card.role.index]);
    card.wallet.show(JSON.stringify([person.address, person.balance.toString()]), () => [
      el("span", { title: person.address }, `지갑 ${formatEthShort(person.balance, 2)}`),
      el("span", { class: "mono" }, shortAddress(person.address)),
    ]);
    this.showLook(card, s, view);

    const { status, action, withdraw } = cardFor(person, s);
    const auctionId = /** @type {bigint} */ (s.auctionId);
    const index = card.role.index;
    card.action.show(JSON.stringify([s.auctionId?.toString(), s.phase, action, card.role.seller ? status : ""]), () => {
      /** @type {Array<Node | string | null>} */
      const nodes = card.role.seller && status ? [el("p", { class: "status" }, status)] : [];
      if (!action || action.kind === "withdraw") return nodes; // 출금 is drawn with the ledger below
      // Already done: the envelope above shows it (sealed, or opened), so a greyed-out button would
      // only add noise. A button that is off for any other reason still says why (design.md 17번).
      if (action.kind === "bid" && person.bid) return nodes;
      if (action.kind === "reveal" && person.bid?.revealed) return nodes;
      if (action.kind === "bid" && !action.reason) {
        nodes.push(this.bidForm(index, auctionId, card.role.value, card.role.deposit));
        return nodes;
      }
      const run = action.kind === "reveal" ? () => void this.p.reveal(auctionId, index) : () => void this.p.finalize(auctionId, index);
      nodes.push(actionButton(action.label, action.reason, run, "wide"));
      return nodes;
    });

    // 받을 돈 (the ledger) with 출금 next to it whenever there is money: the contract pays out at any
    // time (design.md 6번). A part of its own, so it changing never redraws the bid form being typed in.
    const pay = action?.kind === "withdraw" ? action : withdraw;
    card.ledger.show(JSON.stringify([person.pending.toString(), pay]), () => [
      el(
        "div",
        { class: person.pending > 0n ? "ledger has" : "ledger" },
        el("span", {}, "받을 돈 (장부)"),
        el("strong", {}, coinIcon(), formatEth(person.pending.toString())),
      ),
      pay ? actionButton(pay.label, pay.reason, () => void this.p.withdraw(index), "wide pay", true) : null,
    ]);
  }

  /**
   * The envelope of a bidder card. Drawn again after the API answered, which knows the outcome.
   * @param {{ role: import("./demo.js").Role, look: Part }} card
   * @param {Stage} s
   * @param {View} view
   */
  showLook(card, s, view) {
    if (card.role.seller) return;
    const person = /** @type {Person} */ (s.people[card.role.index]);
    const look = bidLook(person, s, factsOf(view));
    const deposit = person.bid ? formatEth(person.bid.deposit.toString()) : "";
    const secret = look.art === "sealed" && person.saved ? formatEth(person.saved.value) : "";
    card.look.show(JSON.stringify([s.auctionId?.toString(), look, deposit, secret]), () => [
      el("div", { class: look.leader ? "env-wrap leader" : "env-wrap" }, look.leader ? crownIcon() : null, envelopeArt(look.art, look.value)),
      look.badge ? el("span", { class: `badge look-${look.badge[0]}` }, look.badge[1]) : el("span", { class: "badge look-none" }, "아직 입찰 전"),
      deposit ? el("p", { class: "deposit" }, eyeIcon(), `보증금 ${deposit}`) : null,
      secret ? el("p", { class: "secret-note", title: "입찰가와 secret은 이 브라우저에만 저장됩니다" }, lockIcon(), `나만 아는 입찰가 ${secret}`) : null,
    ]);
  }

  /**
   * Bid form prefilled with the design.md 7번 example; the values can be changed.
   * @param {number} index
   * @param {bigint} auctionId
   * @param {string} value
   * @param {string} deposit
   */
  bidForm(index, auctionId, value, deposit) {
    const valueInput = /** @type {HTMLInputElement} */ (el("input", { name: "value", type: "text", inputmode: "decimal", value, required: "" }));
    const depositInput = /** @type {HTMLInputElement} */ (el("input", { name: "deposit", type: "text", inputmode: "decimal", value: deposit, required: "" }));
    const form = /** @type {HTMLFormElement} */ (
      el(
        "form",
        { class: "bid-form", autocomplete: "off" },
        el("label", { class: "secret", title: "해시로 숨겨서 보냅니다. 공개 단계까지 아무도 볼 수 없습니다." }, el("span", {}, lockIcon(), "입찰가 · 비밀"), valueInput),
        el("label", { title: "입찰과 함께 맡기는 돈입니다. 누구나 볼 수 있습니다." }, el("span", {}, eyeIcon(), "보증금 · 공개"), depositInput),
        el("button", { type: "submit", class: "wide" }, "입찰"),
      )
    );
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void this.p.bid(auctionId, valueInput.value, depositInput.value, index);
    });
    return form;
  }

  /**
   * One bar for all deposits of this auction: where each piece is now (design.md 7번). At the end the
   * pieces add up to the total, which is the point of the example: nothing is left over or missing.
   * @param {Stage} s
   * @param {View} view
   */
  showMoney(s, view) {
    const pieces = s.people.flatMap((person) =>
      person.role.seller ? [] : depositFate(person, s, factsOf(view)).map((f) => ({ ...f, name: person.role.name })),
    );
    const shown = pieces.filter((x) => x.amount > 0n);
    const known = shown.reduce((sum, x) => sum + x.amount, 0n);
    // Bids from accounts that are not on this screen (sent by script) are one grey piece.
    if (view.totalDeposits > known) shown.push({ kind: "held", amount: view.totalDeposits - known, name: "그 외" });
    const total = shown.reduce((sum, x) => sum + x.amount, 0n);
    this.money.box.hidden = total === 0n;
    const toSeller = shown.filter((x) => x.kind === "price" || x.kind === "forfeit").reduce((sum, x) => sum + x.amount, 0n);
    const refunded = shown.filter((x) => x.kind === "refund").reduce((sum, x) => sum + x.amount, 0n);
    const kinds = /** @type {Array<keyof typeof FATE_LABEL>} */ (["held", "refund", "price", "forfeit"]).filter((k) => shown.some((x) => x.kind === k));
    this.money.show(JSON.stringify([s.phase, shown.map((x) => [x.name, x.kind, x.amount.toString()])]), () => [
      el("h2", {}, "보증금은 어디로 가나 ", el("span", { class: "muted" }, `합계 ${formatEth(total.toString())}`)),
      el(
        "div",
        { class: "bar" },
        shown.map((x) =>
          el(
            "span",
            { class: `seg seg-${x.kind}`, style: `flex-grow:${Number(x.amount / 10n ** 14n)}`, title: `${x.name}: ${FATE_LABEL[x.kind]} ${formatEth(x.amount.toString())}` },
            el("b", {}, x.name),
            ` ${ethNumber(x.amount)}`,
          ),
        ),
      ),
      el(
        "p",
        { class: "legend" },
        kinds.map((k) => el("span", {}, el("i", { class: `seg-${k}` }), FATE_LABEL[k])),
        s.phase === "finalized"
          ? el("strong", {}, `판매자 ${formatEth(toSeller.toString())} + 반환 ${formatEth(refunded.toString())} = ${formatEth(total.toString())}`)
          : null,
      ),
    ]);
  }

  /** Saved bids of this browser: export and import (design.md 17번), folded away until needed. */
  showTools() {
    const count = this.p.store?.list().length ?? 0;
    this.tools.show(String(count), () => {
      const input = /** @type {HTMLInputElement} */ (el("input", { type: "file", accept: ".json,application/json", multiple: "", hidden: "" }));
      input.addEventListener("change", () => void this.p.importFiles(input));
      return [
        el("summary", {}, `입찰 비밀값 백업 · 이 브라우저에 ${count}건`),
        el(
          "p",
          {},
          actionButton("내보내기 (JSON)", count === 0 ? "저장된 입찰이 없습니다" : "", () => this.p.exportBids(), "small"),
          " ",
          actionButton("가져오기", "", () => input.click(), "small"),
          input,
        ),
        el("p", { class: "muted small" }, "입찰가와 secret은 이 브라우저에만 있습니다. 지우면 공개할 수 없어 보증금이 몰수됩니다. 카드 5장은 로컬 테스트 노드의 계정 0~4번입니다."),
      ];
    });
  }

  /**
   * The path a record takes to this table, then the bids and the result as the API has them.
   * @param {Stage} s
   * @param {View} view
   * @param {AsOf} asOf
   */
  showRecord(s, view, asOf) {
    this.recordPanel.hidden = s.auctionId === null;
    if (s.auctionId === null) return;
    const path = ["컨트랙트 (원본)", "Indexer", "DB (사본)", "API", "이 표"];
    const pipe = () =>
      el(
        "ol",
        { class: "pipe", title: "아래 표는 블록체인을 직접 읽지 않고, Indexer가 DB에 모은 기록을 API로 받아 옵니다" },
        path.flatMap((label, i) => [i > 0 ? el("li", { class: "pipe-arrow" }, arrowIcon()) : null, el("li", {}, label)]),
        el("li", { class: "pipe-block" }, `블록 #${asOf.blockNumber}까지 반영`),
      );
    const api = view.api;
    if (!api) {
      this.record.show(`missing:${s.auctionId}:${asOf.blockNumber}`, () => [
        el("h2", {}, "모인 기록"),
        pipe(),
        el("p", { class: "muted" }, "Indexer가 아직 이 경매를 읽지 않았습니다. 몇 초 뒤에 나옵니다."),
      ]);
      this.result.show(`missing:${s.auctionId}`, () => []);
      return;
    }
    // The API lists bids by address; here the demo accounts come first, in the order of the cards.
    const order = (/** @type {string} */ bidder) => {
      const i = s.people.findIndex((person) => person.address.toLowerCase() === bidder);
      return i < 0 ? s.people.length : i;
    };
    const a = { ...api.auction, bids: [...api.auction.bids].sort((x, y) => order(x.bidder) - order(y.bidder)) };
    const key = JSON.stringify([a.auctionId, api.asOf.blockNumber]);
    this.record.show(key, () => [el("h2", {}, `모인 기록 `, el("span", { class: "muted" }, `입찰 ${a.bids.length}건`)), pipe(), bidsTable(a, view.names)]);
    this.result.show(key, () => [resultBlock(a, view.names)]);
  }
}
