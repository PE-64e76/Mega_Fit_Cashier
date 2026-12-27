import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createSale } from "./sale.validation";
import { createProduct, updateProduct } from "../product/product.validation";
import { createFixedProduct } from "../fixedProduct/fixedProduct.validation";

const id = "507f1f77bcf86cd799439011";

describe("sale validation", () => {
    it("accepts a mixed cart and applies the defaults", () => {
        const parsed = createSale.body.parse({
            items: [{ productId: id, quantity: 2 }, { productId: id, quantity: 1, source: "fixedProduct" }],
        });
        assert.equal(parsed.discount, 0);
        assert.equal(parsed.paymentType, "cash");
        assert.equal(parsed.items[0]?.unit, "box");
    });
    it("accepts every supported payment method and rejects others", () => {
        for (const paymentType of ["cash", "visa", "ewallet"]) {
            assert.ok(createSale.body.safeParse({ items: [{ productId: id, quantity: 1 }], paymentType }).success);
        }
        assert.ok(!createSale.body.safeParse({ items: [{ productId: id, quantity: 1 }], paymentType: "cheque" }).success);
    });
    it("rejects zero, negative and fractional quantities, and negative discounts", () => {
        for (const quantity of [0, -1, 1.5]) {
            assert.ok(!createSale.body.safeParse({ items: [{ productId: id, quantity }] }).success, `quantity ${quantity}`);
        }
        assert.ok(!createSale.body.safeParse({ items: [{ productId: id, quantity: 1 }], discount: -5 }).success);
    });
    it("rejects the old pharmacy item sources and units", () => {
        assert.ok(!createSale.body.safeParse({ items: [{ productId: id, quantity: 1, source: "medicine" }] }).success);
        assert.ok(!createSale.body.safeParse({ items: [{ productId: id, quantity: 1, unit: "strip" }] }).success);
    });
});

describe("product validation", () => {
    it("turns blank unit names into the defaults and keeps custom ones", () => {
        const blank = createProduct.body.parse({ name: "Water", price: 10, packagingUnit: "  ", pieceUnit: "" });
        assert.equal(blank.packagingUnit, "علبة");
        assert.equal(blank.pieceUnit, "قطعة");
        const custom = createProduct.body.parse({ name: "Water", price: 10, packagingUnit: "Carton", pieceUnit: "Bottle", piecesPerBox: 12 });
        assert.equal(custom.packagingUnit, "Carton");
        assert.equal(custom.pieceUnit, "Bottle");
    });
    it("rejects negative prices and an unknown expiry field", () => {
        assert.ok(!createProduct.body.safeParse({ name: "Water", price: -1 }).success);
        assert.ok(!createProduct.body.safeParse({ name: "Water", price: 1, expiryDate: "2030-01-01" }).success);
    });
    it("never resets stock to 0 when an edit leaves quantity out", () => {
        const parsed = updateProduct.body.parse({ price: 150 });
        assert.equal("quantity" in parsed, false);
    });
    it("lets an optional category and purchase price through", () => {
        assert.ok(createProduct.body.safeParse({ name: "Whey", price: 900, purchasePrice: 700, category: "Protein" }).success);
        assert.ok(updateProduct.body.safeParse({ category: "" }).success);
    });
});

describe("fixed product validation", () => {
    it("is only a name and a price (no stock, no barcode)", () => {
        assert.ok(createFixedProduct.body.safeParse({ name: "Coffee", price: 25 }).success);
        assert.ok(!createFixedProduct.body.safeParse({ name: "Coffee", price: 25, quantity: 5 }).success);
        assert.ok(!createFixedProduct.body.safeParse({ name: "Coffee", price: 25, barcode: "123" }).success);
    });
});
