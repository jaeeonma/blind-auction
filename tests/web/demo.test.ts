import { Contract, Wallet } from "ethers";
import { beforeEach, describe, expect, inject, it } from "vitest";
import { mintNft, placeBid, revealFromStore, withdrawAll, finalizeAuction, moveTimeTo, auctionEnds } from "../../web/js/actions.js";
import { NFT_ABI, connect, testAccounts, type Chain } from "../../web/js/chain.js";
import {
  ROLES,
  bidLook,
  cardFor,
  currentAuctionId,
  depositFate,
  guide,
  headline,
  sceneOf,
  settlement,
  loadStage,
  ownerName,
  startAuction,
  type AuctionFacts,
  type Person,
  type Stage,
} from "../../web/js/demo.js";
import { SecretStore } from "../../web/js/secrets.js";
import { deployContracts, eth, type Chain as TestChain } from "../helpers/chain.js";

// 경매 진행 화면 (design.md 17번 B): what to do next, which button each card shows and why it is off,
// the state read from the chain, and "새 경매 시작".

class MemoryStorage {
  map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  key(i: number) {
    return [...this.map.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
}

/** A person for the pure tests. */
const person = (index: number, extra: Partial<Person> = {}): Person => ({
  role: ROLES[index]!,
  address: `0x${String(index).repeat(40)}`,
  balance: eth("10000"),
  pending: 0n,
  bid: null,
  saved: null,
  savedError: "",
  ...extra,
});
const stage = (phase: string, people: Person[] = ROLES.map((r) => person(r.index)), storeAvailable = true): Stage => ({
  auctionId: phase === "none" ? null : 0n,
  phase,
  storeAvailable,
  people,
  nft: null,
});
const bidOf = (deposit: string, revealed = false) => ({ commitment: "0x" + "ab".repeat(32), deposit: eth(deposit), revealed });

describe("web: 경매 진행 화면 (pure)", () => {
  it("prefills the design.md 7번 example and marks D as the one who does not reveal", () => {
    expect(ROLES.map((r) => [r.name, r.value, r.deposit])).toEqual([
      ["판매자", "", ""],
      ["A", "3", "5"],
      ["B", "4", "4"],
      ["C", "3", "2"],
      ["D", "1", "3"],
    ]);
    expect(ROLES[4]!.note).toContain("공개하지 않음");
  });

  it("tells what to do next and which time button to show, phase by phase", () => {
    expect(guide(stage("none"))).toEqual({ text: '아직 경매가 없습니다. "새 경매 시작"을 누르세요.', move: null, moveLabel: "" });

    const twoBids = stage("bidding", [person(0), person(1, { bid: bidOf("5") }), person(2, { bid: bidOf("4") }), person(3), person(4)]);
    expect(guide(twoBids)).toEqual({
      text: 'A~D가 카드에서 입찰합니다 (2/4명 입찰함). 다 입찰했으면 "입찰 마감으로"를 누르세요.',
      move: "reveal",
      moveLabel: "입찰 마감으로",
    });

    const oneRevealed = stage("revealing", [person(0), person(1, { bid: bidOf("5", true) }), person(2, { bid: bidOf("4") }), person(3), person(4)]);
    expect(guide(oneRevealed)).toMatchObject({ move: "end", moveLabel: "공개 마감으로" });
    expect(guide(oneRevealed).text).toContain("(1/2명 공개함)");

    expect(guide(stage("awaiting_finalize"))).toMatchObject({ move: null });
    expect(guide(stage("awaiting_finalize")).text).toContain('"종료"');
    expect(guide(stage("finalized")).text).toContain('"새 경매 시작"');
  });

  it("bidding: a bid button, off with the reason when the wallet already bid or nothing can be saved", () => {
    expect(cardFor(person(1), stage("bidding"))).toEqual({ status: "", action: { kind: "bid", label: "입찰", reason: "" }, withdraw: null });
    expect(cardFor(person(1, { bid: bidOf("5") }), stage("bidding")).action?.reason).toBe("이미 입찰했습니다 (지갑당 한 번)");
    expect(cardFor(person(1), stage("bidding", undefined, false)).action?.reason).toBe(
      "브라우저 저장소를 쓸 수 없어 secret을 저장할 곳이 없습니다",
    );
    // The seller does not bid in the example: no button, a status line instead.
    expect(cardFor(person(0), stage("bidding"))).toEqual({
      status: "입찰을 기다리는 중 (이 예시에서 판매자는 입찰하지 않음)",
      action: null,
      withdraw: null,
    });
  });

  it("revealing: a reveal button, off with the reason", () => {
    const saved = { value: eth("3").toString() } as Person["saved"];
    const reason = (p: Person) => cardFor(p, stage("revealing")).action?.reason;
    expect(reason(person(1, { bid: bidOf("5"), saved }))).toBe("");
    expect(reason(person(1))).toBe("입찰하지 않아서 공개할 것이 없습니다");
    expect(reason(person(1, { bid: bidOf("5", true), saved }))).toBe("이미 공개했습니다");
    expect(reason(person(1, { bid: bidOf("5") }))).toBe("이 브라우저에 secret이 없습니다 (아래 가져오기로 넣을 수 있음)");
    expect(reason(person(1, { bid: bidOf("5"), savedError: "손상" }))).toBe("이 브라우저에 저장된 secret이 손상되었습니다");
    expect(cardFor(person(1, { bid: bidOf("5"), saved }), stage("revealing")).status).toBe("입찰함 · 보증금 5 ETH · 이 브라우저에 저장된 입찰가 3 ETH");
    expect(cardFor(person(0), stage("revealing")).action).toBeNull();
  });

  it("awaiting finalize: everyone gets 종료; finalized: 출금, off when the ledger is empty", () => {
    for (const i of [0, 1, 4]) expect(cardFor(person(i), stage("awaiting_finalize")).action).toEqual({ kind: "finalize", label: "종료", reason: "" });
    expect(cardFor(person(0, { pending: eth("7") }), stage("finalized")).action).toEqual({ kind: "withdraw", label: "출금", reason: "" });
    expect(cardFor(person(2), stage("finalized")).action?.reason).toBe("장부에 받을 돈이 없습니다");
    expect(cardFor(person(1), stage("none")).action).toBeNull();
    // An unrevealed bid is shown as forfeited (design.md 4번 Q4), the revealed one as revealed.
    expect(cardFor(person(4, { bid: bidOf("3") }), stage("awaiting_finalize")).status).toBe("공개하지 않음 · 보증금 3 ETH는 종료하면 몰수되어 소각");
    expect(cardFor(person(4, { bid: bidOf("3") }), stage("finalized")).status).toBe("공개하지 않아 보증금 3 ETH 몰수");
    expect(cardFor(person(1, { bid: bidOf("5", true) }), stage("finalized")).status).toBe("공개함 · 보증금 5 ETH");
  });

  it("names the NFT owner instead of showing the address", () => {
    const people = ROLES.map((r) => person(r.index));
    const auctionContract = "0x" + "ac".repeat(20);
    expect(ownerName(auctionContract.toUpperCase().replace("0X", "0x"), auctionContract, people)).toBe("경매 컨트랙트 (보관 중)");
    expect(ownerName(people[0]!.address, auctionContract, people)).toBe("판매자");
    expect(["A", "B", "C", "D"].map((_, i) => ownerName(people[i + 1]!.address, auctionContract, people))).toEqual(["A", "B", "C", "D"]);
    // Someone outside the demo accounts (e.g. account 5 via the scripts): a short address.
    expect(ownerName("0x" + "5".repeat(40), auctionContract, people)).toBe("0x5555…5555");
  });

  it("shows 출금 in every phase while the ledger has money (withdraw is allowed any time, design.md 6번)", () => {
    const withdraw = { kind: "withdraw", label: "출금", reason: "" };
    // Money left from an earlier auction: 출금 sits next to the phase's own button, or alone.
    for (const phase of ["none", "bidding", "revealing", "awaiting_finalize"]) {
      for (const i of [0, 1]) {
        const card = cardFor(person(i, { pending: eth("7") }), stage(phase));
        expect(card.withdraw, `${phase}, card ${i}`).toEqual(withdraw);
      }
    }
    // The phase's button stays as it was.
    expect(cardFor(person(1, { pending: eth("2") }), stage("bidding")).action).toEqual({ kind: "bid", label: "입찰", reason: "" });
    expect(cardFor(person(0, { pending: eth("2") }), stage("bidding")).action).toBeNull();
    // Finalized: 출금 is the phase's button itself, not a second one.
    expect(cardFor(person(1, { pending: eth("5") }), stage("finalized"))).toMatchObject({ action: withdraw, withdraw: null });
    // An empty ledger adds nothing before the end (the finalized 출금 says why it is off, as before).
    for (const phase of ["none", "bidding", "revealing", "awaiting_finalize", "finalized"]) {
      expect(cardFor(person(1), stage(phase)).withdraw, phase).toBeNull();
    }
  });
});

describe("web: 경매 진행 화면 on the test node", () => {
  let t: TestChain;
  let c: Chain;
  let store: SecretStore;
  let addresses: string[];

  beforeEach(async () => {
    t = await deployContracts(inject("rpcUrl"));
    c = await connect(inject("rpcUrl"), {
      network: "localhost",
      chainId: 31337,
      blindAuction: t.auctionAddress,
      mockNft: await t.nft.getAddress(),
      deployBlock: t.deployBlock,
    });
    store = new SecretStore(new MemoryStorage());
    addresses = (await testAccounts(c.provider, 5)).map((a) => a.address);
    return () => c.provider.destroy();
  });

  it("starts with no auction, then 새 경매 시작 mints only when the seller has no unused NFT", async () => {
    const seller = await c.provider.getSigner(0);
    expect(await currentAuctionId(c)).toBeNull();
    expect((await loadStage(c, store, addresses)).phase).toBe("none");

    const first = await startAuction(c, seller);
    expect(first).toMatchObject({ auctionId: 0n, minted: true });
    expect(first.revealEnd - first.biddingEnd).toBe(86400n);
    expect(await currentAuctionId(c)).toBe(0n);

    // An NFT left over (e.g. a create that failed after the mint) is used instead of minting again.
    const { tokenId } = await mintNft(c, seller);
    const second = await startAuction(c, seller);
    expect(second).toMatchObject({ auctionId: 1n, tokenId, minted: false });
    expect(await currentAuctionId(c)).toBe(1n);
  });

  it("reads the phase and each account's bid, saved secret and ledger through the example", async () => {
    const signer = (i: number) => c.provider.getSigner(i);
    const { auctionId } = await startAuction(c, await signer(0));
    await placeBid(c, await signer(1), store, auctionId, eth("3"), eth("5"));
    await placeBid(c, await signer(4), store, auctionId, eth("1"), eth("3"));

    let s = await loadStage(c, store, addresses);
    expect(s.phase).toBe("bidding");
    expect(s.people.map((p) => Boolean(p.bid))).toEqual([false, true, false, false, true]);
    expect(s.people[1]!.saved?.value).toBe(eth("3").toString());
    expect(guide(s).text).toContain("(2/4명 입찰함)");

    const { biddingEnd, revealEnd } = await auctionEnds(c, auctionId);
    await moveTimeTo(c, biddingEnd);
    await revealFromStore(c, await signer(1), store, auctionId);
    await moveTimeTo(c, revealEnd);
    await finalizeAuction(c, await signer(4), auctionId);

    s = await loadStage(c, store, addresses);
    expect(s.phase).toBe("finalized");
    // A won at 3 with a deposit of 5: 2 back to A. The seller gets the price 3 only: D's 3 was not
    // revealed, so it is burned at finalize and credited to nobody (design.md 4번 Q4).
    expect(s.people.map((p) => p.pending)).toEqual([eth("3"), eth("2"), 0n, 0n, 0n]);
    expect(cardFor(s.people[2]!, s).action?.reason).toBe("장부에 받을 돈이 없습니다");
    await withdrawAll(c, await signer(0));
    expect((await loadStage(c, store, addresses)).people[0]!.pending).toBe(0n);
  });

  it("reads the NFT owner from the chain: the auction contract, then the winner", async () => {
    const signer = (i: number) => c.provider.getSigner(i);
    const created = await startAuction(c, await signer(0));
    const owner = async () => {
      const s = await loadStage(c, store, addresses);
      return { nft: s.nft, name: ownerName(s.nft!.owner, t.auctionAddress, s.people) };
    };
    // Right after creation the contract keeps the NFT (design.md 4번).
    let o = await owner();
    expect(o.nft).toEqual({ contract: await t.nft.getAddress(), tokenId: created.tokenId, owner: t.auctionAddress });
    expect(o.name).toBe("경매 컨트랙트 (보관 중)");

    await placeBid(c, await signer(1), store, created.auctionId, eth("3"), eth("5"));
    await placeBid(c, await signer(2), store, created.auctionId, eth("4"), eth("4"));
    await moveTimeTo(c, created.biddingEnd);
    await revealFromStore(c, await signer(1), store, created.auctionId);
    await revealFromStore(c, await signer(2), store, created.auctionId);
    expect((await owner()).name).toBe("경매 컨트랙트 (보관 중)"); // still kept while revealing
    await moveTimeTo(c, created.revealEnd);
    await finalizeAuction(c, await signer(3), created.auctionId);

    // After finalize the winner (B, the higher bid) holds it.
    o = await owner();
    expect(o.nft!.owner.toLowerCase()).toBe(addresses[2]!.toLowerCase());
    expect(o.name).toBe("B");
  });

  it("when the NFT owner cannot be read, loadStage still succeeds with nft null (the cards keep updating)", async () => {
    const signer = (i: number) => c.provider.getSigner(i);
    const created = await startAuction(c, await signer(0));
    await placeBid(c, await signer(1), store, created.auctionId, eth("3"), eth("5"));
    // An NFT handle whose ownerOf fails: an address without a contract (the call cannot be decoded).
    const broken: Chain = { ...c, nft: new Contract(Wallet.createRandom().address, NFT_ABI, c.provider) };
    await expect(broken.nft.getFunction("ownerOf")(created.tokenId)).rejects.toThrow();

    const s = await loadStage(broken, store, addresses);
    expect(s.nft).toBeNull();
    expect(s.phase).toBe("bidding");
    expect(s.people[1]!.bid?.deposit).toBe(eth("5"));
    expect(guide(s).text).toContain("(1/4명 입찰함)");
  });

  it("an auction finalized without a valid bid gives the NFT back to the seller", async () => {
    const signer = (i: number) => c.provider.getSigner(i);
    const created = await startAuction(c, await signer(0));
    await placeBid(c, await signer(4), store, created.auctionId, eth("1"), eth("3")); // D never reveals
    await moveTimeTo(c, created.revealEnd);
    await finalizeAuction(c, await signer(4), created.auctionId);
    const s = await loadStage(c, store, addresses);
    expect(s.nft!.owner.toLowerCase()).toBe(addresses[0]!.toLowerCase());
    expect(ownerName(s.nft!.owner, t.auctionAddress, s.people)).toBe("판매자");
  });

  it("after 새 경매 시작 without withdrawing, the ledger from the earlier auction can still be paid out", async () => {
    const signer = (i: number) => c.provider.getSigner(i);
    const first = await startAuction(c, await signer(0));
    await placeBid(c, await signer(1), store, first.auctionId, eth("3"), eth("5"));
    await moveTimeTo(c, first.biddingEnd);
    await revealFromStore(c, await signer(1), store, first.auctionId);
    await moveTimeTo(c, first.revealEnd);
    await finalizeAuction(c, await signer(1), first.auctionId);

    // Nobody withdrew; the next auction starts and is in its bidding phase.
    await startAuction(c, await signer(0));
    const s = await loadStage(c, store, addresses);
    expect(s.phase).toBe("bidding");
    expect(s.people.map((p) => p.pending)).toEqual([eth("3"), eth("2"), 0n, 0n, 0n]);
    expect(cardFor(s.people[0]!, s)).toMatchObject({ action: null, withdraw: { kind: "withdraw", reason: "" } });
    expect(cardFor(s.people[1]!, s)).toMatchObject({ action: { kind: "bid", reason: "" }, withdraw: { kind: "withdraw", reason: "" } });
    expect(cardFor(s.people[2]!, s).withdraw).toBeNull();

    await withdrawAll(c, await signer(0));
    await withdrawAll(c, await signer(1));
    const after = await loadStage(c, store, addresses);
    expect(after.people.every((p) => p.pending === 0n && cardFor(p, after).withdraw === null)).toBe(true);
  });
});

// The drawings of the 경매 진행 screen (design.md 17번 B): the envelope of each bidder and the bar that
// shows where every deposit went. Decided here without the DOM, drawn in stage.js.
describe("web: 경매 진행 화면의 그림 (pure)", () => {
  const savedBid = (value: string) => ({ value: eth(value).toString() }) as Person["saved"];
  const facts = (extra: Partial<AuctionFacts> = {}): AuctionFacts => ({ leader: "", highestBid: 0n, apiBids: null, ...extra });
  // design.md 7번: A 5/3, B 4/4, C 2/3, D 3/미공개 (보증금/입찰가). B is the highest valid bid.
  const A = (revealed: boolean) => person(1, { bid: bidOf("5", revealed), saved: savedBid("3") });
  const B = (revealed: boolean) => person(2, { bid: bidOf("4", revealed), saved: savedBid("4") });
  const C = (revealed: boolean) => person(3, { bid: bidOf("2", revealed), saved: savedBid("3") });
  const D = () => person(4, { bid: bidOf("3"), saved: savedBid("1") });
  const bWins = facts({ leader: B(true).address, highestBid: eth("4") });

  it("scenes: four, in the order things happen; 종료 대기 and 종료 are one scene", () => {
    expect(["none", "bidding", "revealing", "awaiting_finalize", "finalized"].map((phase) => sceneOf(stage(phase)))).toEqual([1, 2, 3, 4, 4]);
    // "다음 경매" on a finished auction shows 맡기기 again; it never hides an auction that is still running.
    expect(sceneOf(stage("finalized"), true)).toBe(1);
    for (const phase of ["bidding", "revealing", "awaiting_finalize"]) expect(sceneOf(stage(phase), true)).not.toBe(1);
  });

  it("headline: one line per scene, with how many have bid or revealed", () => {
    expect(headline(stage("none"))).toEqual({ title: "판매자가 물건을 경매함에 맡깁니다", done: 0, total: 0 });
    expect(headline(stage("finalized"), true).title).toBe(headline(stage("none")).title);
    const twoBids = stage("bidding", [person(0), A(false), B(false), person(3), person(4)]);
    expect(headline(twoBids)).toMatchObject({ done: 2, total: 4 });
    // While revealing the dots count the bids that exist, not all four cards.
    const oneRevealed = stage("revealing", [person(0), A(true), B(false), person(3), person(4)]);
    expect(headline(oneRevealed)).toMatchObject({ done: 1, total: 2 });
    expect(headline(stage("awaiting_finalize")).total).toBe(0);
    expect(headline(stage("awaiting_finalize")).title).toContain("확정");
    expect(headline(stage("finalized")).title).toBe("물건과 돈을 나눴습니다");
  });

  it("envelope: empty before the bid, sealed while hidden, never showing the value", () => {
    expect(bidLook(person(1), stage("bidding"), facts())).toEqual({ art: "empty", value: "", badge: null, leader: false });
    // The browser knows its own value (saved), but the sealed envelope does not show it.
    for (const phase of ["bidding", "revealing"]) {
      expect(bidLook(A(false), stage(phase), facts())).toEqual({ art: "sealed", value: "", badge: ["sealed", "비공개"], leader: false });
    }
  });

  it("envelope: opened with the value; highest so far, lost and invalid are told apart", () => {
    const s = stage("revealing");
    expect(bidLook(B(true), s, bWins)).toEqual({ art: "open", value: "4 ETH", badge: ["lead", "최고가"], leader: true });
    expect(bidLook(A(true), s, bWins)).toMatchObject({ art: "open", value: "3 ETH", badge: ["lost", "패찰"] });
    // Before the Indexer has read the reveal: deposit 2 < value 3 is invalid by the same rule (design.md 4번).
    expect(bidLook(C(true), s, bWins).badge).toEqual(["invalid", "무효"]);
    // Once the API has it, its result and value are used, also when this browser has no saved copy.
    const apiBids = [{ bidder: C(true).address, value: eth("3").toString(), result: "invalid" }];
    const noCopy = person(3, { bid: bidOf("2", true) });
    expect(bidLook(noCopy, s, { ...bWins, apiBids })).toMatchObject({ value: "3 ETH", badge: ["invalid", "무효"] });
    expect(bidLook(noCopy, s, bWins)).toMatchObject({ art: "open", value: "공개", badge: ["lost", "패찰"] });
    // After finalize the leader is the winner.
    expect(bidLook(B(true), stage("finalized"), bWins).badge).toEqual(["won", "낙찰"]);
  });

  it("envelope: a bid that was not revealed is forfeited once the reveal phase is over", () => {
    expect(bidLook(D(), stage("awaiting_finalize"), bWins)).toMatchObject({ art: "sealed", badge: ["forfeited", "몰수 예정"] });
    expect(bidLook(D(), stage("finalized"), bWins)).toEqual({ art: "void", value: "", badge: ["forfeited", "몰수"], leader: false });
  });

  it("deposit bar: every deposit is held, returned, paid as the price or forfeited, and the pieces add up (design.md 7번)", () => {
    const sum = (pieces: Array<{ kind: string; amount: bigint }>, kind: string) =>
      pieces.filter((x) => x.kind === kind).reduce((t, x) => t + x.amount, 0n);
    expect(depositFate(person(1), stage("bidding"), facts())).toEqual([]);

    // Bidding: everything is held by the contract.
    const bidding = stage("bidding");
    const all = [A(false), B(false), C(false), D()].flatMap((p) => depositFate(p, bidding, facts()));
    expect(all.every((x) => x.kind === "held")).toBe(true);
    expect(sum(all, "held")).toBe(eth("14"));

    // Revealing, A → B → C done: A and C are returned at once, B (highest) and D (sealed) stay held.
    const revealing = stage("revealing");
    const mid = [A(true), B(true), C(true), D()].flatMap((p) => depositFate(p, revealing, bWins));
    expect(sum(mid, "refund")).toBe(eth("7"));
    expect(sum(mid, "held")).toBe(eth("7"));

    // Finalized: the seller gets the price 4, D's 3 is forfeited (burned), bidders get back 5 + 2; total 14.
    const done = stage("finalized");
    const end = [A(true), B(true), C(true), D()].flatMap((p) => depositFate(p, done, bWins));
    expect(sum(end, "price")).toBe(eth("4"));
    expect(sum(end, "forfeit")).toBe(eth("3"));
    expect(sum(end, "refund")).toBe(eth("7"));
    expect(sum(end, "held")).toBe(0n);
    expect(end.reduce((t, x) => t + x.amount, 0n)).toBe(eth("14"));

    // The same pieces summed for the scene: what is in the box, with each bidder, and with the seller.
    expect(settlement(stage("bidding", [person(0), A(false), B(false), C(false), D()]), facts())).toEqual({
      held: eth("14"),
      price: 0n,
      forfeit: 0n,
      refunds: {},
    });
    expect(settlement(stage("revealing", [person(0), A(true), B(true), C(true), D()]), bWins)).toEqual({
      held: eth("7"),
      price: 0n,
      forfeit: 0n,
      refunds: { 1: eth("5"), 3: eth("2") },
    });
    expect(settlement(stage("finalized", [person(0), A(true), B(true), C(true), D()]), bWins)).toEqual({
      held: 0n,
      price: eth("4"),
      forfeit: eth("3"),
      refunds: { 1: eth("5"), 2: 0n, 3: eth("2") },
    });

    // A winner who deposited more than the bid gets the rest back (보증금 − 낙찰가).
    const rich = person(2, { bid: bidOf("6", true) });
    expect(depositFate(rich, done, facts({ leader: rich.address, highestBid: eth("4") }))).toEqual([
      { kind: "price", amount: eth("4") },
      { kind: "refund", amount: eth("2") },
    ]);
  });
});
