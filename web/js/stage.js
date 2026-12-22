// 경매 진행 화면 (design.md 17번 B), the first screen: one auction told as four scenes, one at a time.
//   맡기기 → 봉투 내기 → 봉투 열기 → 결과
// The screen has one rule a first-time viewer can read without words: what is inside the 경매함 (the
// box in the middle) is held by the contract; what is next to a person is theirs. The NFT, the
// envelopes and the money move between the box and the people as the auction goes on.
// Addresses, balances, hashes and blocks are not here: they are on the 경매 목록 / 상세 screens.
// Each part is redrawn only when what it shows changed, so the bid inputs survive the 3 s refresh.
import { ApiError, getAuction, listAuctions } from "./api.js";
import { ROLES, SCENES, bidLook, cardFor, guide, headline, loadStage, sceneOf, settlement } from "./demo.js";
import { el, replace } from "./dom.js";
import { formatEth, formatEthShort } from "./format.js";
import { coinIcon, crownIcon, envelopeArt, eyeIcon, lockIcon, nftArt } from "./icons.js";

/** @typedef {import("./participate.js").Participation} Participation */
/** @typedef {import("./demo.js").Stage} Stage */
/** @typedef {import("./demo.js").Person} Person */
/** @typedef {import("./demo.js").Role} Role */
/** @typedef {import("./demo.js").AuctionFacts} AuctionFacts */
/** @typedef {import("./views.js").AsOf} AsOf */

/**
 * Everything one refresh read, for all parts of the screen.
 * @typedef {{
 *   s: Stage,
 *   scene: 1 | 2 | 3 | 4,
 *   facts: AuctionFacts,
 *   totalDeposits: bigint,
 *   money: ReturnType<typeof settlement>,
 *   nftAt: "seller" | "box" | "none" | number,
 * }} Shot
 *   nftAt: where the auctioned NFT is drawn; a number is the account of the bidder who holds it
 */

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
/** Account that sends 결과 확정 (finalize): D, who is neither the seller nor the winner. Anyone may. */
const FINALIZER = 4;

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
 * A button; when it is off, the reason is under it (design.md 17번: an off button says why).
 * @param {string} label
 * @param {string} reason empty: the button can be pressed
 * @param {() => void} onClick
 * @param {string} [cls]
 */
function actionButton(label, reason, onClick, cls = "") {
  const button = el("button", { type: "button", class: cls }, label);
  if (reason) {
    button.setAttribute("disabled", "");
    button.setAttribute("title", reason);
  } else button.addEventListener("click", onClick);
  return el("span", { class: "action" }, button, reason ? el("span", { class: "why" }, reason) : null);
}

/**
 * A thing someone holds: money that came back, the NFT, a forfeited deposit.
 * @param {string} kind got | lost | wait
 * @param {...(Node | string | null)} children
 */
const tile = (kind, ...children) => el("div", { class: `tile tile-${kind}` }, ...children);

/** @param {bigint} wei */
const eth = (wei) => formatEth(wei.toString());

export class StageScreen {
  /** @param {Participation} p */
  constructor(p) {
    this.p = p;
    this.top = new Part(el("section", { class: "story" }));
    // The box: the NFT, one slot per bidder for the envelope, and the money it holds.
    this.boxNft = new Part(el("div", { class: "box-nft" }));
    this.slots = ROLES.filter((r) => !r.seller).map((role) => ({ role, part: new Part(el("div", { class: "slot" })) }));
    this.boxMoney = new Part(el("div", { class: "box-money" }));
    /** One card per demo account. The parts are separate so one changing never redraws the bid form. */
    this.cards = ROLES.map((role) => {
      const hold = new Part(el("div", { class: "hold" }));
      const action = new Part(el("div", { class: "card-action" }));
      const pay = new Part(el("div", { class: "card-pay" }));
      const avatar = el("span", { class: `avatar avatar-${role.index}` }, role.seller ? "판" : role.name);
      const box = el(
        "section",
        { class: role.seller ? "person seller" : "person" },
        el("header", {}, avatar, el("h3", {}, role.seller ? "판매자" : `입찰자 ${role.name}`)),
        hold.box,
        action.box,
        pay.box,
      );
      return { role, box, avatar, hold, action, pay };
    });
    const [sellerCard, ...bidderCards] = this.cards;
    this.scene = el(
      "div",
      { class: "scene" },
      el(
        "div",
        { class: "scene-top" },
        sellerCard ? sellerCard.box : null,
        el(
          "section",
          { class: "box" },
          el("h2", {}, lockIcon(), "경매함", el("small", {}, "컨트랙트가 맡아 둡니다")),
          el("div", { class: "box-inside" }, this.boxNft.box, el("div", { class: "slots" }, this.slots.map((x) => x.part.box)), this.boxMoney.box),
        ),
      ),
      el("div", { class: "bidders" }, bidderCards.map((c) => c.box)),
    );
    this.tools = new Part(el("details", { class: "tools" }));
    this.root = el("div", { class: "stage" }, this.top.box, this.scene, this.tools.box);
    /** The API's bids of the current auction from the last refresh (values of revealed bids). */
    this.api = /** @type {{ auctionId: string, bids: NonNullable<AuctionFacts["apiBids"]> } | null} */ (null);
    /** Set by "다음 경매": show 맡기기 for the auction after this finished one. */
    this.preparingAfter = /** @type {bigint | null} */ (null);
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
    // Without a node there is nothing the scene could do.
    for (const box of [this.scene, this.tools.box]) box.hidden = !ready;
    if (p.connecting) {
      this.top.show("connecting", () => [el("h1", {}, "경매 진행"), el("p", { class: "story-note" }, "노드에 연결하는 중…")]);
      return (await listAuctions("")).asOf;
    }
    if (!p.chain || !p.store) {
      this.top.show(`off:${p.problem}`, () => [
        el("h1", {}, "경매 진행"),
        el("p", { class: "story-warn" }, p.problem || "브라우저 저장소를 쓸 수 없어 참여 기능을 쓸 수 없습니다 (secret을 저장할 곳이 없음)"),
        p.rpcWarning ? el("p", { class: "story-warn" }, p.rpcWarning) : null,
        el("p", { class: "story-note" }, "경매 조회는 위 메뉴의 경매 목록에서 할 수 있습니다."),
      ]);
      return (await listAuctions("")).asOf;
    }

    const s = await loadStage(p.chain, p.store, p.accounts.slice(0, ROLES.length).map((a) => a.address));
    // Everything read from the chain is drawn first, so the scene works even while the API is down.
    let shot = await this.shoot(s);
    this.draw(shot);
    const asOf = await this.loadApi(s);
    // The API knows the value of a bid revealed from another browser; draw again if that changed anything.
    shot = { ...shot, facts: { ...shot.facts, apiBids: this.apiBidsFor(s) } };
    this.draw(shot);
    return asOf;
  }

  /** @param {Stage} s */
  apiBidsFor(s) {
    return this.api && s.auctionId !== null && this.api.auctionId === s.auctionId.toString() ? this.api.bids : null;
  }

  /**
   * One consistent picture of the auction from the chain: totals (getAuction), where the NFT is.
   * @param {Stage} s
   * @returns {Promise<Shot>}
   */
  async shoot(s) {
    if (this.preparingAfter !== null && this.preparingAfter !== s.auctionId) this.preparingAfter = null; // the next auction exists now
    const preparing = this.preparingAfter !== null;
    const scene = sceneOf(s, preparing);
    /** @type {AuctionFacts} */
    const facts = { leader: "", highestBid: 0n, apiBids: this.apiBidsFor(s) };
    let totalDeposits = 0n;
    if (s.auctionId !== null && this.p.chain) {
      try {
        /** @type {any} */
        const a = await this.p.chain.auction.getFunction("getAuction")(s.auctionId);
        const highestBidder = String(a.highestBidder);
        facts.leader = highestBidder === ZERO_ADDRESS ? "" : highestBidder.toLowerCase();
        facts.highestBid = BigInt(a.highestBid);
        totalDeposits = BigInt(a.totalDeposits);
      } catch {
        // Extra information: without it the scene still works, only 최고가 and the box total are missing.
      }
    }
    /** @type {Shot["nftAt"]} */
    let nftAt = "none";
    if (scene === 1) nftAt = "seller";
    else if (s.nft && this.p.chain) {
      const owner = s.nft.owner.toLowerCase();
      const holder = s.people.find((person) => person.address.toLowerCase() === owner);
      if (owner === this.p.chain.deployment.blindAuction.toLowerCase()) nftAt = "box";
      else if (holder) nftAt = holder.role.seller ? "seller" : holder.role.index;
    }
    return { s, scene, facts, totalDeposits, money: settlement(s, facts), nftAt };
  }

  /**
   * The current auction as the API has it (Indexer → DB, design.md 17번 A). 404: not indexed yet.
   * @param {Stage} s
   * @returns {Promise<AsOf>}
   */
  async loadApi(s) {
    if (s.auctionId !== null) {
      try {
        const data = await getAuction(s.auctionId.toString());
        this.api = { auctionId: data.auction.auctionId, bids: data.auction.bids };
        return data.asOf;
      } catch (err) {
        if (!(err instanceof ApiError) || err.status !== 404) throw err;
      }
    }
    this.api = null;
    return (await listAuctions("")).asOf;
  }

  /** @param {Shot} shot */
  draw(shot) {
    this.showTop(shot);
    this.showBox(shot);
    for (const card of this.cards) this.showCard(card, shot);
    this.showTools();
  }

  /**
   * The four scenes, the one line of this scene, and the one button that moves the story on.
   * @param {Shot} shot
   */
  showTop(shot) {
    const { s, scene } = shot;
    const h = headline(s, this.preparingAfter !== null);
    const g = guide(s);
    const auctionId = s.auctionId;
    const winner = shot.facts.leader ? s.people.find((person) => person.address.toLowerCase() === shot.facts.leader) : undefined;
    /** What happened, in a few words, once the auction is settled. */
    let outcome = "";
    if (scene === 4 && s.phase === "finalized") {
      outcome = shot.facts.leader ? `${winner ? winner.role.name : "낙찰자"} 낙찰 · ${eth(shot.facts.highestBid)}` : "유효한 입찰이 없어 물건은 판매자에게";
    }
    /** @type {{ label: string, run: () => void, note: string }} */
    let next;
    if (scene === 1) next = { label: "경매함에 맡기기", run: () => void this.p.startAuction(), note: "" };
    else if (g.move !== null && auctionId !== null) {
      const move = g.move;
      next = { label: `${g.moveLabel} ▶`, run: () => void this.p.moveTime(auctionId, move), note: "시간 건너뛰기 · 테스트 노드 전용" };
    } else if (s.phase === "awaiting_finalize" && auctionId !== null) {
      next = { label: "결과 확정", run: () => void this.p.finalize(auctionId, FINALIZER), note: "누구나 할 수 있습니다 (여기서는 D)" };
    } else {
      next = {
        label: "다음 경매",
        run: () => {
          this.preparingAfter = auctionId;
          void this.refresh();
        },
        note: "",
      };
    }
    this.top.show(JSON.stringify([auctionId?.toString(), s.phase, scene, h, outcome, this.p.rpcWarning]), () => [
      el(
        "ol",
        { class: "scenes" },
        SCENES.map((name, i) => el("li", { class: i + 1 < scene ? "done" : i + 1 === scene ? "current" : "" }, el("b", {}, String(i + 1)), name)),
      ),
      el(
        "div",
        { class: "story-line" },
        el(
          "div",
          { class: "story-text" },
          el(
            "h1",
            {},
            h.title,
            h.total > 0
              ? el(
                  "span",
                  { class: "pips", title: `${h.done}/${h.total}` },
                  Array.from({ length: h.total }, (_, i) => el("i", { class: i < h.done ? "on" : "" })),
                )
              : null,
          ),
          el(
            "p",
            {},
            outcome ? el("strong", {}, outcome) : null,
            auctionId !== null && scene !== 1 ? el("a", { href: `#/auctions/${auctionId}` }, `경매 ${auctionId}번 기록 보기`) : null,
          ),
        ),
        el("div", { class: "story-next" }, actionButton(next.label, "", next.run, "gold"), next.note ? el("small", { title: g.text }, next.note) : null),
      ),
      this.p.rpcWarning ? el("p", { class: "story-warn" }, this.p.rpcWarning) : null,
    ]);
  }

  /**
   * Inside the 경매함: the NFT while the contract holds it, one envelope slot per bidder, and the
   * deposits it still holds. A slot is its own part, so only the envelope that changed moves.
   * @param {Shot} shot
   */
  showBox(shot) {
    const { s, scene, facts } = shot;
    const inBox = shot.nftAt === "box" && s.nft !== null;
    this.boxNft.show(JSON.stringify([inBox, s.nft?.tokenId.toString()]), () => [
      inBox && s.nft ? el("div", { class: "nft" }, nftArt(s.nft.tokenId, "NFT")) : el("div", { class: "nft nft-gone" }),
    ]);
    for (const { role, part } of this.slots) {
      const person = /** @type {Person} */ (s.people[role.index]);
      // 맡기기: the box is empty; the previous auction's envelopes are not shown.
      const look = scene === 1 ? bidLook({ ...person, bid: null }, s, facts) : bidLook(person, s, facts);
      // The deposit sits with the envelope while the box holds it; once returned it is next to the person.
      const held = scene !== 1 && person.bid !== null && (shot.money.refunds[role.index] ?? 0n) === 0n && s.phase !== "finalized";
      const deposit = held && person.bid ? eth(person.bid.deposit) : "";
      part.show(JSON.stringify([s.auctionId?.toString(), scene, look, deposit]), () => [
        el("span", { class: `slot-name avatar-${role.index}` }, role.name),
        el("div", { class: look.leader ? "env-wrap leader" : "env-wrap" }, look.leader ? crownIcon() : null, envelopeArt(look.art, look.value)),
        look.badge && look.badge[0] !== "sealed" ? el("span", { class: `badge look-${look.badge[0]}` }, look.badge[1]) : null,
        deposit ? el("span", { class: "slot-deposit", title: "보증금: 누구나 볼 수 있습니다" }, coinIcon(), deposit) : null,
      ]);
    }
    // Bids from accounts that are not on this screen (sent by script) count in the total while it runs.
    const known = s.people.reduce((sum, person) => sum + (person.role.seller || !person.bid ? 0n : person.bid.deposit), 0n);
    const others = scene !== 1 && s.phase !== "finalized" && shot.totalDeposits > known ? shot.totalDeposits - known : 0n;
    const holding = scene === 1 ? 0n : shot.money.held + others;
    // Deposits of bids that were never opened leave the box at 결과 확정, to nobody (design.md 4번 Q4).
    const burned = scene === 1 ? 0n : shot.money.forfeit;
    this.boxMoney.show(JSON.stringify([holding.toString(), burned.toString()]), () => [
      el("span", {}, "맡은 보증금"),
      el("strong", { class: holding > 0n ? "" : "none" }, coinIcon(), eth(holding)),
      burned > 0n ? el("span", { class: "burned", title: "공개하지 않은 입찰의 보증금입니다. 판매자도 받지 못합니다." }, `소각 ${eth(burned)}`) : null,
    ]);
  }

  /**
   * A person: what they hold now (the NFT, money that came back, a forfeited deposit), the one thing
   * they can do in this scene, and 출금 while the contract owes them money.
   * @param {{ role: Role, box: HTMLElement, avatar: HTMLElement, hold: Part, action: Part, pay: Part }} card
   * @param {Shot} shot
   */
  showCard(card, shot) {
    const { s, scene, facts, money } = shot;
    const person = /** @type {Person} */ (s.people[card.role.index]);
    const index = card.role.index;
    card.avatar.title = `${person.address} · 지갑 ${formatEthShort(person.balance, 2)}`;
    const hasNft = shot.nftAt === (card.role.seller ? "seller" : index);
    const nftId = s.nft ? s.nft.tokenId.toString() : "next";

    /** @type {Array<[string, string]>} what the person holds, as [kind, words] */
    const things = [];
    if (card.role.seller) {
      if (scene === 4 && s.phase === "finalized") {
        // The seller gets the price only. Forfeited deposits are burned (design.md 4번 Q4), shown at the box.
        if (money.price > 0n) things.push(["got", `받음 ${eth(money.price)}`]);
      } else if (scene !== 1) things.push(["wait", "물건을 맡겼습니다"]);
    } else if (scene !== 1 && person.bid) {
      const back = money.refunds[index] ?? 0n;
      if (back > 0n) things.push(["got", `돌려받음 ${eth(back)}`]);
      if (hasNft && s.phase === "finalized" && facts.leader === person.address.toLowerCase()) things.push(["note", `${eth(facts.highestBid)}에 낙찰`]);
      const look = bidLook(person, s, facts);
      if (look.badge?.[0] === "forfeited") things.push(["lost", `${look.badge[1]} ${eth(person.bid.deposit)}`]);
      if (scene === 2 || (scene === 3 && !person.bid.revealed)) {
        things.push(["secret", person.saved ? `나만 아는 입찰가 ${formatEth(person.saved.value)}` : "봉투를 넣었습니다"]);
      }
    }
    card.hold.show(JSON.stringify([scene, hasNft, hasNft ? nftId : "", things]), () => [
      hasNft ? el("div", { class: "nft" }, nftArt(s.nft && scene !== 1 ? s.nft.tokenId : 0, "NFT")) : null,
      ...things.map(([kind, words]) =>
        kind === "secret"
          ? el("p", { class: "secret-note", title: "입찰가와 secret은 이 브라우저에만 저장됩니다" }, lockIcon(), words)
          : kind === "note"
            ? el("p", { class: "muted small" }, words)
            : tile(kind, kind === "got" ? coinIcon() : null, words),
      ),
    ]);

    // The one thing this person does in this scene. 결과 확정 is the button of the scene, not of a card.
    const { action, withdraw } = cardFor(person, s);
    const auctionId = /** @type {bigint} */ (s.auctionId);
    const act = scene === 1 || !action || action.kind === "withdraw" || action.kind === "finalize" ? null : action;
    const hint = scene === 3 && act?.kind === "reveal" && !act.reason && card.role.index === FINALIZER ? "예시에서는 열지 않습니다" : "";
    card.action.show(JSON.stringify([s.auctionId?.toString(), scene, act, person.bid !== null, person.bid?.revealed, hint]), () => {
      if (!act) return [];
      // Already done: the envelope in the box shows it, a greyed-out button would only add noise.
      if (act.kind === "bid" && person.bid) return [];
      if (act.kind === "reveal" && person.bid?.revealed) return [];
      // No envelope in the box: nothing to open, and nothing to explain.
      if (act.kind === "reveal" && !person.bid) return [];
      if (act.kind === "bid" && !act.reason) return [this.bidForm(index, auctionId, card.role.value, card.role.deposit)];
      if (act.kind === "bid") return [el("p", { class: "why" }, act.reason)];
      return [actionButton("봉투 열기", act.reason, () => void this.p.reveal(auctionId, index), "wide"), hint ? el("p", { class: "why" }, hint) : null];
    });

    // 출금 whenever the contract owes this person money: it pays out at any time (design.md 6번), also
    // money left from an earlier auction. A part of its own, so it never redraws the bid form.
    const pay = action?.kind === "withdraw" ? action : withdraw;
    const owed = person.pending;
    card.pay.show(JSON.stringify([owed.toString(), pay?.reason ?? null]), () =>
      owed > 0n && pay ? [actionButton(`출금 ${eth(owed)}`, pay.reason, () => void this.p.withdraw(index), "wide pay")] : [],
    );
  }

  /**
   * The envelope a bidder is about to put in: the bid (secret) and the deposit (public), prefilled
   * with the design.md 7번 example. The values can be changed.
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
        el("label", { class: "secret", title: "해시로 숨겨서 보냅니다. 공개 단계까지 아무도 볼 수 없습니다." }, el("span", {}, lockIcon(), "입찰가"), valueInput),
        el("label", { title: "입찰과 함께 맡기는 돈입니다. 누구나 볼 수 있습니다." }, el("span", {}, eyeIcon(), "보증금"), depositInput),
        el("button", { type: "submit", class: "wide" }, "봉투 넣기"),
      )
    );
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void this.p.bid(auctionId, valueInput.value, depositInput.value, index);
    });
    return form;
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
        el("p", { class: "muted small" }, "입찰가와 secret은 이 브라우저에만 있습니다. 지우면 공개할 수 없어 보증금이 몰수됩니다. 다섯 사람은 로컬 테스트 노드의 계정 0~4번입니다."),
      ];
    });
  }
}
