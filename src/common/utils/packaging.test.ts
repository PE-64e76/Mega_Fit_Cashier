import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
    DEFAULT_PACKAGING_UNIT,
    DEFAULT_PIECE_UNIT,
    lineTotalForSaleItem,
    normalizePackagingUnit,
    normalizePieceUnit,
    pricePerPiece,
    quantityToPieces,
    roundMoney,
    roundWhole,
    exactLineValue,
    createWholeTotalAllocator,
} from "./packaging";
import { escapeRegex } from "./regex";

describe("unit labels", () => {
    it("falls back to the generic defaults when empty or missing", () => {
        assert.equal(normalizePackagingUnit(undefined), DEFAULT_PACKAGING_UNIT);
        assert.equal(normalizePackagingUnit("   "), DEFAULT_PACKAGING_UNIT);
        assert.equal(normalizePieceUnit(null), DEFAULT_PIECE_UNIT);
    });
    it("keeps whatever name the employee typed (trimmed)", () => {
        assert.equal(normalizePackagingUnit("  كرتونة "), "كرتونة");
        assert.equal(normalizePieceUnit("Scoop"), "Scoop");
    });
});

describe("box / piece quantity conversion", () => {
    it("converts boxes to pieces only when the product is split into pieces", () => {
        assert.equal(quantityToPieces(2, "box", 24), 48);
        assert.equal(quantityToPieces(5, "piece", 24), 5);
        assert.equal(quantityToPieces(3, "box", undefined), 3);
        assert.equal(quantityToPieces(3, "box", 1), 3);
    });
    it("keeps the unit price unrounded; only money amounts are rounded to cents", () => {
        assert.equal(pricePerPiece(100, 3), 100 / 3);
        assert.notEqual(pricePerPiece(100, 3), 33.33);
        assert.equal(pricePerPiece(240, 24), 10);
        assert.equal(pricePerPiece(100, 20), 5); // Protein Bar example
    });
    it("bills full boxes at the box price and only the remainder per piece (100 / 3 pieces)", () => {
        assert.equal(lineTotalForSaleItem(1, "piece", 100, 3), 33);
        assert.equal(lineTotalForSaleItem(2, "piece", 100, 3), 67);
        assert.equal(lineTotalForSaleItem(3, "piece", 100, 3), 100); // not 99 or 101
        assert.equal(lineTotalForSaleItem(4, "piece", 100, 3), 133);
        assert.equal(lineTotalForSaleItem(1, "box", 100, 3), 100);
        assert.equal(lineTotalForSaleItem(2, "box", 100, 3), 200);
    });
    it("Protein Bar: 100 per box of 20 -> 5 per piece; 25 pieces = 1 box + 5 pieces = 125", () => {
        assert.equal(lineTotalForSaleItem(7, "piece", 100, 20), 35);
        assert.equal(lineTotalForSaleItem(25, "piece", 100, 20), 125);
        assert.equal(quantityToPieces(2, "box", 20), 40);
    });
    it("Creatine: no piece count -> a single unit at its own price, no splitting", () => {
        assert.equal(lineTotalForSaleItem(2, "box", 1200, undefined), 2400);
        assert.equal(quantityToPieces(2, "box", undefined), 2);
        assert.equal(lineTotalForSaleItem(3, "box", 19.99, undefined), 60); // 59.97 -> whole EGP
    });
    it("roundMoney keeps cents and avoids float noise", () => {
        assert.equal(roundMoney(0.1 + 0.2), 0.3);
        assert.equal(roundMoney(1.005), 1.01);
    });
    it("roundWhole: nearest EGP, halves up (33.3, 33.5, 33.6, 66.7) and no float-noise misses", () => {
        assert.equal(roundWhole(33.3), 33);
        assert.equal(roundWhole(33.5), 34);
        assert.equal(roundWhole(33.6), 34);
        assert.equal(roundWhole(66.7), 67);
        assert.equal(roundWhole(10.05 * 10), 101); // 100.49999999999999 in floating point... must still be half-up
        assert.equal(roundWhole(0), 0);
    });
    it("equivalent carts of a 100 / 3 product all total exactly 100 (1+1+1 lines, one 3-piece line, one box)", () => {
        const sum = (lines: Array<[number, "box" | "piece"]>) => {
            const allocate = createWholeTotalAllocator();
            return lines.map(([q, u]) => allocate("p", exactLineValue(q, u, 100, 3))).reduce((a, b) => a + b, 0);
        };
        assert.equal(sum([[1, "piece"], [1, "piece"], [1, "piece"]]), 100);
        assert.equal(sum([[3, "piece"]]), 100);
        assert.equal(sum([[1, "box"]]), 100);
        assert.equal(sum([[1, "piece"], [2, "piece"]]), 100);
        assert.equal(sum([[1, "box"], [1, "piece"], [1, "piece"], [1, "piece"]]), 200);
        assert.equal(sum([[1, "piece"], [1, "piece"]]), 67);
        const allocate = createWholeTotalAllocator();
        assert.deepEqual([1, 2, 3].map(() => allocate("p", exactLineValue(1, "piece", 100, 3))), [33, 34, 33]);
    });
    it("different products are rounded independently", () => {
        const allocate = createWholeTotalAllocator();
        assert.equal(allocate("a", exactLineValue(1, "piece", 100, 3)), 33);
        assert.equal(allocate("b", exactLineValue(1, "piece", 100, 3)), 33);
    });
    it("bills a product without pieces as quantity x price", () => {
        assert.equal(lineTotalForSaleItem(4, "box", 15, undefined), 60);
    });
});

describe("search text escaping", () => {
    it("turns regex syntax into literal text", () => {
        const re = new RegExp(escapeRegex("a.b(c)+"), "i");
        assert.ok(re.test("xxA.B(C)+yy"));
        assert.ok(!re.test("axb(c)+"));
    });
});
