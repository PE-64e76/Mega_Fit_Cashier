import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Types } from "mongoose";
import { ISaleItem } from "../../common/interfaces";
import { calculateProfit, ProfitCost, ProfitSale, toLocalMonthRange } from "./sale.profit";

const id = () => new Types.ObjectId();
const item = (productId: Types.ObjectId, o: Partial<ISaleItem> & { total: number; quantity: number; }): ISaleItem => ({
    productId, productName: "x", itemSource: "Product", unit: "box", boxPrice: 0, price: 0, ...o,
} as ISaleItem);
const sale = (items: ISaleItem[], discount = 0): ProfitSale => {
    const subtotal = items.reduce((s, i) => s + i.total, 0);
    return { subtotal, total: subtotal - discount, items };
};
const costs = (...entries: [Types.ObjectId, ProfitCost][]) => new Map(entries.map(([k, v]) => [k.toString(), v]));

describe("monthly range boundaries (Africa/Cairo)", () => {
    const inRange = (iso: string, r: { start: Date; endExclusive: Date; }) => { const t = new Date(iso); return t >= r.start && t < r.endExclusive; };

    it("covers the whole month for any day selected, not only that day", () => {
        const a = toLocalMonthRange("2026-12-10"), b = toLocalMonthRange("2026-12-31"), c = toLocalMonthRange("2026-12-01");
        assert.deepEqual([a.start, a.endExclusive], [b.start, b.endExclusive]);
        assert.deepEqual([a.start, a.endExclusive], [c.start, c.endExclusive]);
        assert.equal(a.month, "2026-12");
    });
    it("December: first and last instant included, the next instant excluded, rolls into next year", () => {
        const r = toLocalMonthRange("2026-12-10");
        assert.equal(r.start.toISOString(), "2026-11-30T22:00:00.000Z");
        assert.equal(r.endExclusive.toISOString(), "2026-12-31T22:00:00.000Z");
        assert.ok(inRange("2026-11-30T22:00:00.000Z", r));        // 00:00:00.000 on Dec 1st
        assert.ok(inRange("2026-12-31T21:59:59.999Z", r));        // 23:59:59.999 on Dec 31st
        assert.ok(!inRange("2026-11-30T21:59:59.999Z", r));       // last ms of November
        assert.ok(!inRange("2026-12-31T22:00:00.000Z", r));       // 00:00 on Jan 1st
    });
    it("handles leap-year February and month lengths", () => {
        const feb = toLocalMonthRange("2028-02-15");
        assert.equal(Math.round((feb.endExclusive.getTime() - feb.start.getTime()) / 86_400_000), 29);
        const feb27 = toLocalMonthRange("2027-02-01");
        assert.equal(Math.round((feb27.endExclusive.getTime() - feb27.start.getTime()) / 86_400_000), 28);
    });
    it("follows the daylight-saving change inside the month (April: UTC+2 to UTC+3)", () => {
        const r = toLocalMonthRange("2026-04-10");
        assert.equal(r.start.toISOString(), "2026-03-31T22:00:00.000Z");
        assert.equal(r.endExclusive.toISOString(), "2026-04-30T21:00:00.000Z");
    });
});

describe("monthly profit calculation", () => {
    it("is revenue minus purchase cost for whole-box sales, not revenue", () => {
        const p = id();
        const r = calculateProfit([sale([item(p, { quantity: 3, total: 30 })])], costs([p, { purchasePrice: 6 }]));
        assert.equal(r.totalProfit, 12); // 30 - 3 x 6
        assert.equal(r.uncostedLines, 0);
    });
    it("costs a piece sale as purchasePrice / piecesPerBox per piece", () => {
        const p = id();
        const r = calculateProfit([sale([item(p, { unit: "piece", quantity: 5, piecesPerBox: 10, total: 25 })])], costs([p, { purchasePrice: 30, piecesPerBox: 10 }]));
        assert.equal(r.totalProfit, 10); // 25 - 5 x (30/10)
    });
    it("takes the invoice discount into account, shared across lines by value", () => {
        const a = id(), b = id();
        // subtotal 100 (60 + 40), discount 10 => customer paid 90
        const r = calculateProfit([sale([item(a, { quantity: 1, total: 60 }), item(b, { quantity: 1, total: 40 })], 10)],
            costs([a, { purchasePrice: 30 }], [b, { purchasePrice: 20 }]));
        assert.equal(r.totalProfit, 40); // 90 received - 50 cost
    });
    it("sums several invoices without counting any twice", () => {
        const p = id();
        const one = sale([item(p, { quantity: 1, total: 10 })]);
        const r = calculateProfit([one, sale([item(p, { quantity: 2, total: 20 })])], costs([p, { purchasePrice: 4 }]));
        assert.equal(r.totalProfit, 18); // (10-4) + (20-8)
    });
    it("leaves fixed products and products without a purchase price out, and reports them instead", () => {
        const known = id(), noCost = id(), fixed = id(), gone = id();
        const r = calculateProfit([sale([
            item(known, { quantity: 1, total: 20 }),
            item(noCost, { quantity: 1, total: 15 }),
            item(fixed, { quantity: 2, total: 40, itemSource: "FixedProduct" }),
            item(gone, { quantity: 1, total: 5 }),
        ])], costs([known, { purchasePrice: 8 }], [noCost, {}]));
        assert.equal(r.totalProfit, 12);
        assert.equal(r.costedLines, 1);
        assert.equal(r.uncostedLines, 3);
        assert.equal(r.uncostedRevenue, 60);
    });
    it("treats an entered purchase price of 0 as a real cost, and can be negative (a loss)", () => {
        const free = id(), loss = id();
        assert.equal(calculateProfit([sale([item(free, { quantity: 1, total: 10 })])], costs([free, { purchasePrice: 0 }])).totalProfit, 10);
        assert.equal(calculateProfit([sale([item(loss, { quantity: 1, total: 10 })])], costs([loss, { purchasePrice: 12 }])).totalProfit, -2);
    });
    it("a piece sale of a product whose pieces-per-box is unknown is not guessed", () => {
        const p = id();
        const r = calculateProfit([sale([item(p, { unit: "piece", quantity: 2, total: 8 })])], costs([p, { purchasePrice: 30 }]));
        assert.equal(r.costedLines, 0);
        assert.equal(r.uncostedLines, 1);
    });
    it("no sales gives zero", () => {
        assert.deepEqual(calculateProfit([], new Map()), { totalProfit: 0, costedLines: 0, uncostedLines: 0, uncostedRevenue: 0 });
    });
});
