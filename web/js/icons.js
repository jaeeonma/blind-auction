// Drawings for the demo screens (design.md 17번): the envelope a bid is (sealed, opened, never opened),
// the auctioned NFT, and small icons for the steps. All built with svg() from dom.js: no image files,
// no HTML strings. A picture carries what a sentence used to say ("입찰가는 비공개" → a sealed envelope).
import { svg } from "./dom.js";

/**
 * @param {string} cls
 * @param {string} viewBox
 * @param {...(Node | null)} children
 */
const frame = (cls, viewBox, ...children) => svg("svg", { class: cls, viewBox, "aria-hidden": "true", focusable: "false" }, ...children);

/**
 * The envelope of one bid.
 * @param {"empty" | "sealed" | "open" | "void"} kind
 *   empty: no bid yet · sealed: bid placed, value hidden · open: revealed, the value is on the paper ·
 *   void: never opened and the auction is over (deposit forfeited)
 * @param {string} [value] text on the paper of an open envelope, e.g. "3 ETH"
 */
export function envelopeArt(kind, value = "") {
  if (kind === "empty") {
    return frame(
      "envelope env-empty",
      "0 0 120 96",
      svg("rect", { x: 8, y: 26, width: 104, height: 62, rx: 8, class: "env-outline" }),
      svg("polyline", { points: "8,30 60,62 112,30", class: "env-outline" }),
    );
  }
  if (kind === "open") {
    return frame(
      "envelope env-open",
      "0 0 120 96",
      svg("polygon", { points: "8,40 60,6 112,40", class: "env-flap-back" }),
      svg("rect", { x: 20, y: 14, width: 80, height: 58, rx: 4, class: "env-paper" }),
      svg("text", { x: 60, y: 42, class: "env-value", "text-anchor": "middle" }, value),
      svg("path", { d: "M8 40 L60 70 L112 40 L112 82 Q112 90 104 90 L16 90 Q8 90 8 82 Z", class: "env-body" }),
      svg("polyline", { points: "8,88 46,62", class: "env-fold" }),
      svg("polyline", { points: "112,88 74,62", class: "env-fold" }),
    );
  }
  return frame(
    `envelope env-${kind}`,
    "0 0 120 96",
    svg("rect", { x: 8, y: 26, width: 104, height: 64, rx: 8, class: "env-body" }),
    svg("polyline", { points: "8,30 60,64 112,30", class: "env-fold" }),
    svg("circle", { cx: 60, cy: 62, r: 15, class: "env-seal" }),
    svg("text", { x: 60, y: 68, class: "env-seal-text", "text-anchor": "middle" }, kind === "void" ? "×" : "?"),
  );
}

/**
 * A picture for the auctioned token. The colours and shapes come from the token id, so the same token
 * always looks the same and two tokens look different.
 * @param {string | bigint | number} tokenId
 */
export function nftArt(tokenId) {
  const n = Number(BigInt(tokenId) % 360n);
  const hue = (n * 47) % 360;
  const c = (/** @type {number} */ shift, /** @type {number} */ light) => `hsl(${(hue + shift) % 360} 70% ${light}%)`;
  return frame(
    "nft-art",
    "0 0 100 100",
    svg("rect", { x: 0, y: 0, width: 100, height: 100, rx: 12, fill: c(0, 88) }),
    svg("circle", { cx: 30 + (n % 5) * 8, cy: 36, r: 24, fill: c(40, 66) }),
    svg("polygon", { points: `${12 + (n % 7) * 3},92 54,${30 + (n % 4) * 6} 92,92`, fill: c(200, 52) }),
    svg("circle", { cx: 72, cy: 28, r: 9, fill: c(120, 96) }),
    svg("text", { x: 50, y: 88, class: "nft-art-id", "text-anchor": "middle" }, `#${tokenId}`),
  );
}

export const coinIcon = () =>
  frame(
    "ico coin",
    "0 0 24 24",
    svg("circle", { cx: 12, cy: 12, r: 10, class: "coin-edge" }),
    svg("circle", { cx: 12, cy: 12, r: 6.5, class: "coin-face" }),
  );

export const lockIcon = () =>
  frame(
    "ico",
    "0 0 24 24",
    svg("rect", { x: 5, y: 11, width: 14, height: 10, rx: 2, class: "ico-fill" }),
    svg("path", { d: "M8 11 V8 a4 4 0 0 1 8 0 V11", class: "ico-line" }),
  );

export const eyeIcon = () =>
  frame(
    "ico",
    "0 0 24 24",
    svg("path", { d: "M2 12 C6 5 18 5 22 12 C18 19 6 19 2 12 Z", class: "ico-line" }),
    svg("circle", { cx: 12, cy: 12, r: 3, class: "ico-fill" }),
  );

export const crownIcon = () =>
  frame("ico crown", "0 0 24 24", svg("path", { d: "M3 18 L4.5 7 L9 12 L12 5 L15 12 L19.5 7 L21 18 Z", class: "ico-fill" }));

export const arrowIcon = () =>
  frame("ico arrow", "0 0 24 24", svg("path", { d: "M4 12 H18 M13 6 L19 12 L13 18", class: "ico-line" }));

/**
 * The picture of a phase, for the step bar: a sealed envelope (입찰), an opened one (공개), an hourglass
 * (종료 대기: closed, waiting for someone to settle) and a handshake of NFT and coin (종료).
 * @param {string} phase
 */
export function phaseIcon(phase) {
  switch (phase) {
    case "bidding":
      return frame(
        "ico step-ico",
        "0 0 32 32",
        svg("rect", { x: 4, y: 9, width: 24, height: 16, rx: 3, class: "ico-line" }),
        svg("polyline", { points: "4,11 16,19 28,11", class: "ico-line" }),
        svg("circle", { cx: 16, cy: 19, r: 3, class: "ico-fill" }),
      );
    case "revealing":
      return frame(
        "ico step-ico",
        "0 0 32 32",
        svg("polyline", { points: "4,13 16,4 28,13", class: "ico-line" }),
        svg("rect", { x: 9, y: 8, width: 14, height: 12, rx: 1.5, class: "ico-fill-soft" }),
        svg("path", { d: "M4 13 L16 21 L28 13 V26 H4 Z", class: "ico-line" }),
      );
    case "awaiting_finalize":
      return frame(
        "ico step-ico",
        "0 0 32 32",
        svg("path", { d: "M9 5 H23 M9 27 H23 M10 5 C10 13 22 13 22 5 M10 27 C10 19 22 19 22 27", class: "ico-line" }),
        svg("path", { d: "M13 26 C13 22 19 22 19 26 Z", class: "ico-fill" }),
      );
    default:
      return frame(
        "ico step-ico",
        "0 0 32 32",
        svg("circle", { cx: 16, cy: 16, r: 11, class: "ico-line" }),
        svg("path", { d: "M10.5 16.5 L14.5 20.5 L22 12", class: "ico-line" }),
      );
  }
}
