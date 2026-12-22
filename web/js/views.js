// The three read-only screens (design.md 17번 A) and the pieces they share with the 경매 진행 screen.
// Each takes API data and returns DOM nodes built with el() / svg(): values go in as text, never as HTML.
import { el } from "./dom.js";
import { PHASES, bidResult, formatEth, formatTime, nextStep, shortAddress, statusLabel } from "./format.js";
import { coinIcon, envelopeArt, nftArt, phaseIcon } from "./icons.js";

/**
 * @typedef {{ blockNumber: number, blockTime: number }} AsOf
 * @typedef {{ winner: string | null, winningBid: string, forfeited: string }} Result
 * @typedef {{ auctionId: string, seller: string, nftAddress: string, tokenId: string, biddingEnd: number,
 *             revealEnd: number, status: string, result: Result | null }} Auction
 * @typedef {{ bidder: string, commitment: string, deposit: string, revealed: boolean, value: string | null,
 *             result: string }} Bid
 * @typedef {Record<string, string>} Names lowercase address → name on screen ("A", "판매자"); used by 경매 진행
 */

/** What each phase means, in the words of the envelope picture. */
const PHASE_CAPTION = /** @type {Record<string, string>} */ ({
  bidding: "봉투를 낸다",
  revealing: "봉투를 연다",
  awaiting_finalize: "마감, 정산 대기",
  finalized: "낙찰과 정산 끝",
});

/** @param {string} status */
export const statusBadge = (status) => el("span", { class: `badge status-${status}` }, statusLabel(status));

/**
 * @param {string} result
 * @param {string} auctionStatus
 */
const resultBadge = (result, auctionStatus) => {
  const r = bidResult(result, auctionStatus);
  return el("span", { class: `badge result-${r.code}` }, r.label);
};

/**
 * An address as a link to that wallet's auctions, with its name in front when the screen knows one.
 * @param {string} address
 * @param {Names} [names]
 */
const addressLink = (address, names = {}) => {
  const name = names[address.toLowerCase()];
  return el(
    "a",
    { href: `#/users/${address}`, title: address, class: "who" },
    name ? el("strong", {}, name) : null,
    el("span", { class: "mono" }, shortAddress(address)),
  );
};

/**
 * The four phases as a row of pictures, the current one highlighted (design.md 5번).
 * @param {string} status a phase code; anything else (no auction yet) highlights none
 */
export function phaseSteps(status) {
  const current = PHASES.indexOf(status);
  return el(
    "ol",
    { class: "steps" },
    PHASES.map((p, i) =>
      el(
        "li",
        { class: i < current ? "done" : i === current ? "current" : "" },
        el("span", { class: "step-bubble" }, phaseIcon(p)),
        el("span", { class: "step-text" }, el("strong", {}, `${i + 1}. ${statusLabel(p)}`), el("small", {}, PHASE_CAPTION[p] ?? "")),
      ),
    ),
  );
}

/**
 * Four dots for a card of the list: how far this auction is.
 * @param {string} status
 */
function miniSteps(status) {
  const current = PHASES.indexOf(status);
  return el(
    "span",
    { class: "mini-steps", title: statusLabel(status) },
    PHASES.map((_, i) => el("i", { class: i < current ? "done" : i === current ? "current" : "" })),
  );
}

/**
 * One labelled value in a row of tiles.
 * @param {string} label
 * @param {...(Node | string | null)} value
 */
const tile = (label, ...value) => el("div", { class: "tile" }, el("span", { class: "tile-label" }, label), el("div", { class: "tile-value" }, ...value));

/**
 * @param {Auction} a
 */
function resultSummary(a) {
  if (!a.result) return el("span", { class: "muted" }, "아직 결과 없음");
  if (!a.result.winner) return el("span", { class: "muted" }, "유효 입찰 없음");
  return el("span", {}, "낙찰 ", el("strong", {}, formatEth(a.result.winningBid)), " · ", addressLink(a.result.winner));
}

/**
 * @param {Auction} a
 * @param {number} blockTime
 */
function nextStepLine(a, blockTime) {
  const step = nextStep(a, blockTime);
  return step.remaining ? el("span", {}, `${step.label} `, el("strong", {}, step.remaining)) : el("span", { class: "muted" }, step.label);
}

const FILTERS = /** @type {const} */ ([
  ["", "전체"],
  ["active", "진행 중"],
  ["finalized", "종료"],
]);

/**
 * 경매 목록: one card per auction.
 * @param {{ asOf: AsOf, auctions: Auction[] }} data
 * @param {"" | "active" | "finalized"} status
 */
export function auctionList(data, status) {
  const head = el(
    "div",
    { class: "page-head" },
    el("h1", {}, "경매 목록"),
    el(
      "nav",
      { class: "tabs" },
      FILTERS.map(([value, label]) =>
        el("a", { href: value ? `#/auctions?status=${value}` : "#/auctions", class: value === status ? "tab active" : "tab" }, label),
      ),
    ),
  );
  if (data.auctions.length === 0) return [head, el("p", { class: "empty" }, "경매가 없습니다.")];
  return [
    head,
    el(
      "div",
      { class: "auction-grid" },
      data.auctions.map((a) =>
        el(
          "article",
          { class: "auction-card" },
          el("a", { href: `#/auctions/${a.auctionId}`, class: "auction-card-art", "aria-label": `경매 ${a.auctionId}번 상세` }, nftArt(a.tokenId)),
          el(
            "div",
            { class: "auction-card-body" },
            el("h2", {}, el("a", { href: `#/auctions/${a.auctionId}` }, `경매 ${a.auctionId}번`), " ", statusBadge(a.status)),
            miniSteps(a.status),
            el("p", {}, nextStepLine(a, data.asOf.blockTime)),
            el("p", {}, resultSummary(a)),
            el("p", { class: "muted small" }, "판매자 ", addressLink(a.seller)),
          ),
        ),
      ),
    ),
  ];
}

/**
 * 경매 상세
 * @param {{ asOf: AsOf, auction: Auction & { bids: Bid[] } }} data
 */
export function auctionDetail(data) {
  const a = data.auction;
  const step = nextStep(a, data.asOf.blockTime);
  return [
    el("p", { class: "crumb" }, el("a", { href: "#/auctions" }, "← 경매 목록")),
    el(
      "section",
      { class: "detail-head" },
      el("div", { class: "detail-art" }, nftArt(a.tokenId)),
      el(
        "div",
        { class: "detail-main" },
        el("h1", {}, `경매 ${a.auctionId}번 `, statusBadge(a.status)),
        phaseSteps(a.status),
      ),
    ),
    el(
      "section",
      { class: "tiles" },
      tile("판매자", addressLink(a.seller)),
      tile("경매 물건", `토큰 ${a.tokenId}번`),
      tile("입찰 마감", formatTime(a.biddingEnd)),
      tile("공개 마감", formatTime(a.revealEnd)),
      tile("다음 단계", step.remaining ? `${step.label} ${step.remaining}` : step.label),
    ),
    el("section", { class: "panel" }, el("h2", {}, "결과"), resultBlock(a)),
    el("section", { class: "panel" }, el("h2", {}, `입찰 ${a.bids.length}건`), bidsTable(a)),
  ];
}

/**
 * 결과 (winner, winning bid, forfeited). Shared by the detail and the 경매 진행 screen.
 * @param {Auction} a
 * @param {Names} [names]
 */
export function resultBlock(a, names = {}) {
  if (!a.result) return el("p", { class: "muted" }, "아직 끝나지 않았습니다.");
  const forfeited = tile("몰수금 (판매자 몫)", coinIcon(), el("strong", {}, formatEth(a.result.forfeited)));
  if (!a.result.winner) return el("div", { class: "tiles" }, tile("낙찰자", "유효 입찰 없음 · NFT는 판매자에게"), forfeited);
  return el(
    "div",
    { class: "tiles result" },
    tile("낙찰자", addressLink(a.result.winner, names)),
    tile("낙찰가", coinIcon(), el("strong", {}, formatEth(a.result.winningBid))),
    forfeited,
  );
}

/**
 * 입찰 목록. The value stays a sealed envelope until it is revealed (design.md 8번).
 * Shared by the detail and the 경매 진행 screen.
 * @param {Auction & { bids: Bid[] }} a
 * @param {Names} [names]
 */
export function bidsTable(a, names = {}) {
  if (a.bids.length === 0) return el("p", { class: "empty" }, "아직 입찰이 없습니다.");
  return el(
    "table",
    { class: "bids" },
    el("thead", {}, el("tr", {}, ["입찰자", "보증금 (공개)", "입찰가", "결과", "체인에 올라간 해시"].map((h) => el("th", {}, h)))),
    el(
      "tbody",
      {},
      a.bids.map((b) =>
        el(
          "tr",
          {},
          el("td", {}, addressLink(b.bidder, names)),
          el("td", { class: "num" }, formatEth(b.deposit)),
          el(
            "td",
            { class: "num" },
            b.value === null
              ? el("span", { class: "sealed-cell" }, envelopeArt("sealed"), "비공개")
              : el("span", { class: "sealed-cell" }, envelopeArt("open"), el("strong", {}, formatEth(b.value))),
          ),
          el("td", {}, resultBadge(b.result, a.status)),
          el("td", { class: "mono muted", title: b.commitment }, shortAddress(b.commitment)),
        ),
      ),
    ),
  );
}

/**
 * 사용자별 참여 경매
 * @param {{ asOf: AsOf, address: string, auctions: Array<Auction & { myBid: Bid }> }} data
 */
export function userAuctions(data) {
  const header = [
    el("p", { class: "crumb" }, el("a", { href: "#/auctions" }, "← 경매 목록")),
    el("div", { class: "page-head" }, el("h1", {}, "참여한 경매")),
    el("p", { class: "mono muted" }, data.address),
  ];
  if (data.auctions.length === 0) return [...header, el("p", { class: "empty" }, "이 주소로 입찰한 경매가 없습니다.")];
  return [
    ...header,
    el(
      "section",
      { class: "panel" },
      el(
        "table",
        { class: "bids" },
        el("thead", {}, el("tr", {}, ["경매", "상태", "내 보증금", "내 입찰가", "내 결과", "경매 결과"].map((h) => el("th", {}, h)))),
        el(
          "tbody",
          {},
          data.auctions.map((a) =>
            el(
              "tr",
              {},
              el("td", {}, el("a", { href: `#/auctions/${a.auctionId}` }, `${a.auctionId}번`)),
              el("td", {}, statusBadge(a.status)),
              el("td", { class: "num" }, formatEth(a.myBid.deposit)),
              el(
                "td",
                { class: "num" },
                a.myBid.value === null
                  ? el("span", { class: "sealed-cell" }, envelopeArt("sealed"), "비공개")
                  : el("span", { class: "sealed-cell" }, envelopeArt("open"), el("strong", {}, formatEth(a.myBid.value))),
              ),
              el("td", {}, resultBadge(a.myBid.result, a.status)),
              el("td", {}, resultSummary(a)),
            ),
          ),
        ),
      ),
    ),
  ];
}
