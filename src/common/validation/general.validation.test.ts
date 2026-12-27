import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { generalValidationFields as f } from "./general.validation";

describe("stock quantity validation", () => {
    it("accepts whole numbers including 0", () => {
        for (const v of [0, 1, 20, 100000]) assert.ok(f.stockQuantity.safeParse(v).success, String(v));
    });
    it("rejects fractions, negatives and non-numbers instead of rounding", () => {
        for (const v of [10.5, 0.1, -1, NaN, Infinity, "5", null]) assert.ok(!f.stockQuantity.safeParse(v).success, String(v));
    });
});

describe("money validation", () => {
    it("accepts up to 2 decimals", () => {
        for (const v of [0, 5, 19.99, 0.07, 33.33, 1234567.89, 0.1 + 0.2]) assert.ok(f.money.safeParse(v).success, String(v));
    });
    it("rejects negatives and more than 2 decimals instead of rounding", () => {
        for (const v of [-0.01, 10.005, 33.333, 1e-7, NaN, Infinity]) assert.ok(!f.money.safeParse(v).success, String(v));
    });
});
