// End-to-end API test against a RUNNING server and database. Skipped unless INTEGRATION_API_URL
// is set, so `npm test` never touches a real database. Run them with `npm run test:api`.
//
//   INTEGRATION_API_URL=http://localhost:3000
//   INTEGRATION_ADMIN_EMAIL / INTEGRATION_ADMIN_PASSWORD / INTEGRATION_USER_EMAIL / INTEGRATION_USER_PASSWORD
import { describe, it, before } from "node:test";
import assert from "node:assert/strict";

const BASE = process.env.INTEGRATION_API_URL;
const skip = !BASE;
// The two race tests need a database with real single-document atomic updates (MongoDB).
// Stand-ins such as FerretDB lose concurrent updates, so they only run when this is set.
const skipRaces = !process.env.INTEGRATION_REAL_MONGODB;

type Json = Record<string, any>;
async function api(method: string, path: string, token?: string, body?: unknown): Promise<{ status: number; body: Json; }> {
    const res = await fetch(`${BASE}${path}`, {
        method,
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: (await res.json().catch(() => ({}))) as Json };
}

const login = async (emailVar: string, passwordVar: string) => {
    const res = await api("POST", "/auth/login", undefined, { email: process.env[emailVar], password: process.env[passwordVar] });
    assert.equal(res.status, 200, `login ${emailVar}`);
    return res.body.data.access_token as string;
};

describe("Mega Fit Cashier API", { skip }, () => {
    let admin = "";
    let user = "";
    let water: Json = {};
    let coffee: Json = {};
    const barcode = `TEST-${Date.now()}`;

    before(async () => {
        admin = await login("INTEGRATION_ADMIN_EMAIL", "INTEGRATION_ADMIN_PASSWORD");
        user = await login("INTEGRATION_USER_EMAIL", "INTEGRATION_USER_PASSWORD");
    });

    describe("authentication", () => {
        it("rejects wrong credentials", async () => {
            const res = await api("POST", "/auth/login", undefined, { email: process.env.INTEGRATION_ADMIN_EMAIL, password: "Wrong#Pass1234" });
            assert.ok(res.status >= 400 && !res.body.data);
        });
        it("rejects public registration once both accounts exist, and reports setup closed", async () => {
            const res = await api("POST", "/auth/signup", undefined, { firstName: "Eve", lastName: "Hacker", email: "eve@example.com", password: "Abcdef#123456", confirmPassword: "Abcdef#123456" });
            assert.equal(res.status, 403);
            assert.equal((await api("GET", "/auth/setup-status")).body.data.registrationOpen, false);
        });
        it("returns the account's role and never the password hash", async () => {
            const a = await api("GET", "/user/", admin);
            const u = await api("GET", "/user/", user);
            assert.equal(a.body.data.role, "admin");
            assert.equal(u.body.data.role, "user");
            assert.equal(a.body.data.password, undefined);
        });
        it("requires a token for the API", async () => {
            assert.equal((await api("GET", "/product/")).status, 401);
        });
    });

    describe("report authorization", () => {
        for (const path of ["/sale/reports/daily", "/sale/reports/daily-products", "/sale/reports/monthly-profit"]) {
            it(`${path}: no token 401, User 403, Admin 200`, async () => {
                assert.equal((await api("GET", path)).status, 401);
                assert.equal((await api("GET", path, user)).status, 403);
                assert.equal((await api("GET", path, admin)).status, 200);
            });
        }
        it("does not block the shared operational endpoints for the User", async () => {
            assert.equal((await api("GET", "/sale/", user)).status, 200);
            assert.equal((await api("GET", "/product/", user)).status, 200);
            assert.equal((await api("GET", "/fixed-product/", user)).status, 200);
        });
    });

    describe("inventory products (as the User account)", () => {
        it("creates a product sold by carton and by bottle", async () => {
            const res = await api("POST", "/product/", user, {
                name: "Test Water", price: 120, purchasePrice: 90, quantity: 48, barcode,
                category: "Water", piecesPerBox: 24, packagingUnit: "Carton", pieceUnit: "Bottle",
            });
            assert.equal(res.status, 201);
            water = res.body.data;
            assert.equal(water.pricePerPiece, 5);
            assert.equal(water.boxCount, 2);
        });
        it("applies the generic unit defaults when none are given", async () => {
            const res = await api("POST", "/product/", user, { name: "Test Snack", price: 10, quantity: 5 });
            assert.equal(res.body.data.packagingUnit, "علبة");
            assert.equal(res.body.data.pieceUnit, "قطعة");
            await api("DELETE", `/product/${res.body.data._id}`, user);
        });
        it("searches by name, by barcode, and by category", async () => {
            assert.ok((await api("GET", "/product/?search=Test%20Water", user)).body.data.products.length >= 1);
            assert.equal((await api("GET", `/product/barcode/${barcode}`, user)).body.data._id, water._id);
            assert.ok((await api("GET", "/product/?category=Water", user)).body.data.products.some((p: Json) => p._id === water._id));
            assert.ok((await api("GET", "/product/categories", user)).body.data.categories.includes("Water"));
        });
        it("treats regex characters in the search box literally", async () => {
            const res = await api("GET", "/product/?search=.*", user);
            assert.equal(res.status, 200);
            assert.equal(res.body.data.products.length, 0);
        });
        it("rejects a duplicate barcode with 409", async () => {
            const res = await api("POST", "/product/", user, { name: "Other", price: 1, quantity: 1, barcode });
            assert.equal(res.status, 409);
        });
        it("rejects invalid prices and quantities", async () => {
            assert.equal((await api("POST", "/product/", user, { name: "Bad", price: -5, quantity: 1 })).status, 400);
            assert.equal((await api("POST", "/product/", user, { name: "Bad", price: 5, quantity: -1 })).status, 400);
        });
        it("edits selling and purchase prices", async () => {
            const res = await api("PUT", `/product/${water._id}`, user, { price: 144, purchasePrice: 100 });
            assert.equal(res.body.data.price, 144);
            assert.equal(res.body.data.purchasePrice, 100);
            await api("PUT", `/product/${water._id}`, user, { price: 120 });
        });
    });

    describe("fixed products (as the User account)", () => {
        it("creates, edits, lists and sells a name-and-price item without stock", async () => {
            const created = await api("POST", "/fixed-product/", user, { name: "Test Coffee", price: 25 });
            assert.equal(created.status, 201);
            coffee = created.body.data;
            assert.equal(coffee.quantity, undefined);
            assert.equal((await api("PUT", `/fixed-product/${coffee._id}`, user, { price: 30 })).body.data.price, 30);
            assert.ok((await api("GET", "/fixed-product/?search=Coffee", user)).body.data.fixedProducts.length >= 1);
        });
    });

    describe("cashier and invoices", () => {
        let sale: Json = {};
        const stock = async () => (await api("GET", `/product/${water._id}`, user)).body.data.quantity as number;

        it("sells a mixed invoice: carton + loose bottles + fixed product, with a discount and e-wallet", async () => {
            const res = await api("POST", "/sale/", user, {
                items: [
                    { productId: water._id, quantity: 1, source: "product", unit: "box" },
                    { productId: water._id, quantity: 3, source: "product", unit: "piece" },
                    { productId: coffee._id, quantity: 2, source: "fixedProduct" },
                ],
                discount: 10, paymentType: "ewallet",
            });
            assert.equal(res.status, 201, String(res.body.message));
            sale = res.body.data;
            // 1 carton 120 + 3 bottles x 5 + 2 coffees x 30 = 195, minus 10
            assert.equal(sale.subtotal, 195);
            assert.equal(sale.total, 185);
            assert.equal(sale.paymentType, "ewallet");
            assert.equal(await stock(), 48 - 24 - 3, "fixed products must not deduct stock; carton = 24 bottles");
        });
        it("refuses to oversell and leaves stock untouched", async () => {
            const res = await api("POST", "/sale/", user, { items: [{ productId: water._id, quantity: 22, unit: "piece" }] });
            assert.equal(res.status, 400);
            assert.equal(await stock(), 21);
        });
        it("never oversells under concurrent checkouts (stock 21, five sales of 5 bottles)", { skip: skipRaces }, async () => {
            const results = await Promise.all(Array.from({ length: 5 }, () =>
                api("POST", "/sale/", user, { items: [{ productId: water._id, quantity: 5, unit: "piece" }] })));
            const ok = results.filter((r) => r.status === 201).length;
            assert.equal(ok, 4);
            assert.equal(await stock(), 1);
            for (const r of results.filter((r) => r.status === 201)) {
                await api("PUT", `/sale/${r.body.data._id}/cancel`, user);
            }
            assert.equal(await stock(), 21);
        });
        it("cancels an invoice: restores stock, records who and when, and refuses a second cancel", async () => {
            const before = Date.now();
            const res = await api("PUT", `/sale/${sale._id}/cancel`, user);
            assert.equal(res.status, 200);
            assert.equal(res.body.data.status, "cancelled");
            assert.ok(new Date(res.body.data.cancelledAt).getTime() >= before - 1000);
            assert.ok(res.body.data.cancelledBy);
            assert.equal(await stock(), 48);
            assert.equal((await api("PUT", `/sale/${sale._id}/cancel`, user)).status, 409);
        });
        it("restores stock only once when two cancels race", { skip: skipRaces }, async () => {
            const s = await api("POST", "/sale/", user, { items: [{ productId: water._id, quantity: 10, unit: "piece" }] });
            assert.equal(await stock(), 38);
            const results = await Promise.all([1, 2, 3].map(() => api("PUT", `/sale/${s.body.data._id}/cancel`, user)));
            assert.equal(results.filter((r) => r.status === 200).length, 1);
            assert.equal(await stock(), 48);
        });
        it("keeps the invoice price snapshot when the product price changes later", async () => {
            const s = await api("POST", "/sale/", user, { items: [{ productId: water._id, quantity: 1, unit: "box" }] });
            await api("PUT", `/product/${water._id}`, user, { price: 999 });
            const fetched = await api("GET", `/sale/${s.body.data._id}`, user);
            assert.equal(fetched.body.data.total, 120);
            assert.equal(fetched.body.data.items[0].boxPrice, 120);
            await api("PUT", `/product/${water._id}`, user, { price: 120 });
            await api("PUT", `/sale/${s.body.data._id}/cancel`, user);
        });
        it("lists and filters invoices for the User", async () => {
            const res = await api("GET", `/sale/?invoiceNumber=${sale.invoiceNumber}`, user);
            assert.equal(res.body.data.sales.length, 1);
            assert.equal((await api("GET", "/sale/?status=cancelled", user)).status, 200);
        });
    });

    describe("split and unsplit products, exact decimal pricing", () => {
        const made: string[] = [];
        const mk = async (body: Json) => { const r = await api("POST", "/product/", user, body); assert.equal(r.status, 201, String(r.body.message)); made.push(r.body.data._id); return r.body.data as Json; };
        const get = async (id: string) => (await api("GET", `/product/${id}`, user)).body.data as Json;
        const sell = async (items: Json[]) => api("POST", "/sale/", user, { items });
        const sales: string[] = [];

        it("Protein Bar (100 per box of 20): 5 per piece; 1 box + 3 pieces = 115, stock 23 pieces gone", async () => {
            const bar = await mk({ name: "Protein Bar Test", price: 100, quantity: 200, piecesPerBox: 20, packagingUnit: "Box", pieceUnit: "Piece" });
            assert.equal(bar.pricePerPiece, 5);
            assert.equal(bar.boxCount, 10);
            const r = await sell([{ productId: bar._id, quantity: 1, unit: "box" }, { productId: bar._id, quantity: 3, unit: "piece" }]);
            assert.equal(r.status, 201, String(r.body.message));
            sales.push(r.body.data._id);
            assert.equal(r.body.data.total, 115);
            assert.equal((await get(bar._id)).quantity, 200 - 23);
        });
        it("100 per box of 3: unit price unrounded; 1,2,3,4 pieces = 33, 67, 100, 133 whole EGP", async () => {
            const odd = await mk({ name: "Odd Pack Test", price: 100, quantity: 30, piecesPerBox: 3 });
            assert.equal(odd.pricePerPiece, 100 / 3, "unit price keeps full precision");
            for (const [qty, total] of [[1, 33], [2, 67], [3, 100], [4, 133]] as const) {
                const r = await sell([{ productId: odd._id, quantity: qty, unit: "piece" }]);
                assert.equal(r.status, 201, String(r.body.message));
                sales.push(r.body.data._id);
                assert.equal(r.body.data.total, total, `${qty} pieces`);
                assert.equal(r.body.data.items[0].price, 100 / 3, "stored unit price is not rounded");
            }
            assert.equal((await get(odd._id)).quantity, 30 - 10);
        });
        it("the same 3 pieces of a 100 / 3 product total exactly 100 however they are entered", async () => {
            const odd = await mk({ name: "Repeat Lines Test", price: 100, quantity: 30, piecesPerBox: 3 });
            const totals: number[] = [];
            const run = async (items: Json[]) => {
                const r = await sell(items);
                assert.equal(r.status, 201, String(r.body.message));
                sales.push(r.body.data._id);
                totals.push(r.body.data.total);
                // the saved invoice is exactly what the sale response said
                const saved = (await api("GET", `/sale/${r.body.data._id}`, user)).body.data;
                assert.equal(saved.total, r.body.data.total);
                assert.equal(saved.subtotal, saved.items.reduce((a: number, i: Json) => a + i.total, 0), "line totals add up to the subtotal");
                return saved;
            };
            const p = odd._id;
            const three = await run([{ productId: p, quantity: 1, unit: "piece" }, { productId: p, quantity: 1, unit: "piece" }, { productId: p, quantity: 1, unit: "piece" }]);
            assert.deepEqual(three.items.map((i: Json) => i.total), [33, 34, 33]);
            await run([{ productId: p, quantity: 3, unit: "piece" }]);
            await run([{ productId: p, quantity: 1, unit: "box" }]);
            await run([{ productId: p, quantity: 1, unit: "piece" }, { productId: p, quantity: 2, unit: "piece" }]);
            assert.deepEqual(totals, [100, 100, 100, 100]);
            const mixed = await run([{ productId: p, quantity: 1, unit: "box" }, { productId: p, quantity: 1, unit: "piece" }, { productId: p, quantity: 1, unit: "piece" }]);
            assert.equal(mixed.total, 167, "1 box + 2 pieces = 166.67 -> 167");
            assert.equal((await get(p)).quantity, 30 - 3 - 3 - 3 - 3 - 5);
        });
        it("Creatine (1200, no unit count): one independent unit, cannot be sold by the piece", async () => {
            const c = await mk({ name: "Creatine Test", price: 1200, quantity: 5 });
            assert.equal(c.pricePerPiece, undefined);
            assert.equal(c.piecesPerBox, undefined);
            assert.equal((await sell([{ productId: c._id, quantity: 1, unit: "piece" }])).status, 400);
            const r = await sell([{ productId: c._id, quantity: 2, unit: "box" }]);
            assert.equal(r.status, 201, String(r.body.message));
            sales.push(r.body.data._id);
            assert.equal(r.body.data.total, 2400);
            assert.equal((await get(c._id)).quantity, 3);
            assert.equal((await sell([{ productId: c._id, quantity: 4, unit: "box" }])).status, 400, "no oversell");
        });
        it("rejects fractional stock and over-precise money directly at the API (no silent rounding)", async () => {
            const bad = (body: Json) => api("POST", "/product/", user, { name: "Bad Qty", price: 5, quantity: 1, ...body });
            assert.equal((await bad({ quantity: 10.5 })).status, 400);
            assert.equal((await bad({ price: 10.005 })).status, 400);
            assert.equal((await bad({ purchasePrice: 1.234 })).status, 400);
            assert.equal((await bad({ piecesPerBox: 2.5 })).status, 400);
            const p = await mk({ name: "Valid Qty Test", price: 19.99, quantity: 7 });
            assert.equal(p.price, 19.99, "legitimate decimal prices are kept");
            assert.equal((await api("PUT", `/product/${p._id}`, user, { quantity: 2.5 })).status, 400);
            assert.equal((await api("PUT", `/product/${p._id}`, user, { quantity: -1 })).status, 400);
            assert.equal((await get(p._id)).quantity, 7, "a rejected edit leaves stock untouched");
            assert.equal((await api("PUT", `/product/${p._id}`, user, { quantity: 0 })).status, 200);
            assert.equal((await sell([{ productId: p._id, quantity: 1.5, unit: "box" }])).status, 400);
            assert.equal((await api("POST", "/sale/", user, { items: [{ productId: p._id, quantity: 1, unit: "box" }], discount: 0.001 })).status, 400);
            assert.equal((await sell([{ productId: p._id, quantity: 1, unit: "box" }])).status, 400, "stock 0 cannot be sold");
        });
        it("mixed sale with a discount: whole-EGP totals, and the daily report agrees", async () => {
            const odd = await mk({ name: "Report Odd Test", price: 100, quantity: 30, piecesPerBox: 3 });
            const cr = await mk({ name: "Report Cream Test", price: 19.99, quantity: 5 });
            const daily = async () => (await api("GET", "/sale/reports/daily", admin)).body.data;
            const before = await daily();
            const r = await api("POST", "/sale/", user, {
                items: [{ productId: odd._id, quantity: 1, unit: "box" }, { productId: odd._id, quantity: 2, unit: "piece" }, { productId: cr._id, quantity: 3, unit: "box" }],
                discount: 0.67, paymentType: "visa",
            });
            assert.equal(r.status, 201, String(r.body.message));
            sales.push(r.body.data._id);
            assert.deepEqual(r.body.data.items.map((i: Json) => i.total), [100, 67, 60]);
            // 100 + 67 + 60 = 227, minus 0.67 = 226.33 -> 226 whole EGP
            assert.equal(r.body.data.subtotal, 227);
            assert.equal(r.body.data.total, 226);
            const after = await daily();
            assert.equal(after.totalRevenue - before.totalRevenue, 226);
            assert.equal(after.paymentSummary.visa.total - before.paymentSummary.visa.total, 226);
            assert.equal(Math.round((after.totalDiscount - before.totalDiscount) * 100) / 100, 0.67);
            const sum = (await api("GET", "/sale/reports/daily-products", admin)).body.data;
            const o = sum.products.find((x: Json) => x.productId === odd._id);
            assert.equal(o.revenue, 167);
            assert.equal(o.quantitySold, 5);
            assert.equal(sum.products.find((x: Json) => x.productId === cr._id).revenue, 60);
        });
        it("cancelling restores the exact pieces; cleanup", async () => {
            for (const id of sales) { assert.equal((await api("PUT", `/sale/${id}/cancel`, user)).status, 200); }
            // created order: Protein Bar, Odd Pack, Repeat Lines, Creatine, Valid Qty (set to 0), Report Odd, Report Cream
            const quantities = (await Promise.all(made.map(get))).map((p) => p.quantity);
            assert.deepEqual(quantities, [200, 30, 30, 5, 0, 30, 5], "every cancelled sale restored its exact stock");
            for (const id of made) { await api("DELETE", `/product/${id}`, user); }
        });
    });

    describe("reports (Admin)", () => {
        it("count completed and cancelled sales separately, by payment method, with both product types", async () => {
            const live = await api("POST", "/sale/", user, {
                items: [{ productId: water._id, quantity: 2, unit: "piece" }, { productId: coffee._id, quantity: 1, source: "fixedProduct" }],
                paymentType: "visa",
            });
            const daily = (await api("GET", "/sale/reports/daily", admin)).body.data;
            assert.ok(daily.cancelledSales >= 1);
            assert.ok(daily.paymentSummary.visa.total >= live.body.data.total);
            assert.ok("ewallet" in daily.paymentSummary);
            const summary = (await api("GET", "/sale/reports/daily-products", admin)).body.data;
            const w = summary.products.find((p: Json) => p.productId === water._id);
            const c = summary.fixedProducts.find((f: Json) => f.fixedProductId === coffee._id);
            assert.equal(w.quantitySold, 2, "cancelled sales are excluded from product totals");
            assert.equal(w.revenue, 10);
            assert.equal(w.piecesPerBox, 24);
            assert.equal(c.quantitySold, 1);
            assert.equal(c.revenue, 30);
        });
        it("rejects a malformed date", async () => {
            assert.equal((await api("GET", "/sale/reports/daily?date=nope", admin)).status, 400);
        });
    });

    describe("deleting", () => {
        it("soft-deletes a product, hides it, and frees its barcode for reuse", async () => {
            assert.equal((await api("DELETE", `/product/${water._id}`, user)).status, 200);
            assert.equal((await api("GET", `/product/barcode/${barcode}`, user)).status, 404);
            const again = await api("POST", "/product/", user, { name: "Reused barcode", price: 1, quantity: 1, barcode });
            assert.equal(again.status, 201);
            await api("DELETE", `/product/${again.body.data._id}`, user);
        });
        it("refuses to sell a deleted product but still shows its historical invoices", async () => {
            assert.equal((await api("POST", "/sale/", user, { items: [{ productId: water._id, quantity: 1 }] })).status, 400);
            assert.ok((await api("GET", "/sale/?limit=100", user)).body.data.sales.length > 0);
        });
        it("deletes a fixed product", async () => {
            assert.equal((await api("DELETE", `/fixed-product/${coffee._id}`, user)).status, 200);
        });
    });

    describe("desktop resilience: readiness and retried checkouts", () => {
        let item: Json = {};
        const stockOf = async () => (await api("GET", `/product/${item._id}`, user)).body.data.quantity as number;
        const sell = (requestId?: string) => api("POST", "/sale/", user, { items: [{ productId: item._id, quantity: 2 }], ...(requestId ? { requestId } : {}) });

        before(async () => {
            const res = await api("POST", "/product/", user, { name: "Idempotency Item", price: 10, quantity: 20, barcode: `IDEM-${Date.now()}` });
            assert.equal(res.status, 201);
            item = res.body.data;
        });

        it("/health is 200 only when the database and Redis are ready", async () => {
            const res = await fetch(`${BASE}/health`);
            assert.equal(res.status, 200);
            assert.deepEqual(await res.json(), { status: "ok", db: true, redis: true });
        });
        it("a retried checkout with the same requestId returns the same invoice and deducts stock once", async () => {
            const id = `retry-${Date.now()}-aaaa`;
            const first = await sell(id);
            const retry = await sell(id);
            assert.equal(first.status, 201);
            assert.equal(retry.status, 201);
            assert.equal(retry.body.data._id, first.body.data._id);
            assert.equal(retry.body.data.invoiceNumber, first.body.data.invoiceNumber);
            assert.equal(await stockOf(), 18);
            await api("PUT", `/sale/${first.body.data._id}/cancel`, user);
        });
        it("a different requestId is a new invoice", async () => {
            const a = await sell(`new-${Date.now()}-aaaa`);
            const b = await sell(`new-${Date.now()}-bbbb`);
            assert.notEqual(a.body.data._id, b.body.data._id);
            assert.equal(await stockOf(), 16);
            for (const r of [a, b]) await api("PUT", `/sale/${r.body.data._id}/cancel`, user);
            assert.equal(await stockOf(), 20);
        });
        it("two simultaneous submits of the same checkout create one invoice", { skip: skipRaces }, async () => {
            const id = `twin-${Date.now()}-aaaa`;
            const [x, y] = await Promise.all([sell(id), sell(id)]);
            assert.equal(x.status, 201);
            assert.equal(y.status, 201);
            assert.equal(x.body.data._id, y.body.data._id);
            assert.equal(await stockOf(), 18);
            await api("PUT", `/sale/${x.body.data._id}/cancel`, user);
        });
        it("rejects a malformed requestId", async () => {
            assert.equal((await sell("bad id!")).status, 400);
            assert.equal(await stockOf(), 20);
        });
        it("cleanup", async () => {
            assert.equal((await api("DELETE", `/product/${item._id}`, user)).status, 200);
        });
    });

    describe("monthly profit report (إجمالي الشهر)", () => {
        let item: Json = {};
        let fixed: Json = {};
        const today = new Date().toISOString().slice(0, 10);
        const monthly = async (date = today) => (await api("GET", `/sale/reports/monthly-profit?date=${date}`, admin)).body.data;
        const sell = (items: Json[]) => api("POST", "/sale/", user, { items });

        before(async () => {
            const p = await api("POST", "/product/", user, { name: "Profit Item", price: 10, purchasePrice: 6, quantity: 20, barcode: `PROFIT-${Date.now()}` });
            assert.equal(p.status, 201);
            item = p.body.data;
            const f = await api("POST", "/fixed-product/", user, { name: "Profit Coffee", price: 25 });
            assert.equal(f.status, 201);
            fixed = f.body.data;
        });

        it("adds sale price minus purchase cost, counts fixed products as unknown cost, and ignores cancelled invoices", async () => {
            const before = await monthly();
            const old = await monthly("2020-01-15");

            const a = await sell([{ productId: item._id, quantity: 2 }]);                                   // revenue 20, cost 12
            assert.equal(a.status, 201);
            const afterA = await monthly();
            assert.equal(Math.round((afterA.totalProfit - before.totalProfit) * 100) / 100, 8);
            assert.equal(afterA.completedSales, before.completedSales + 1);

            const b = await sell([{ productId: item._id, quantity: 1 }, { productId: fixed._id, quantity: 1, source: "fixedProduct" }]); // +4, fixed excluded
            assert.equal(b.status, 201);
            const afterB = await monthly();
            assert.equal(Math.round((afterB.totalProfit - afterA.totalProfit) * 100) / 100, 4);
            assert.equal(afterB.uncostedLines, before.uncostedLines + 1);
            assert.equal(Math.round((afterB.uncostedRevenue - before.uncostedRevenue) * 100) / 100, 25);

            const c = await sell([{ productId: item._id, quantity: 5 }]);
            assert.equal(c.status, 201);
            assert.equal((await api("PUT", `/sale/${c.body.data._id}/cancel`, user)).status, 200);
            const afterC = await monthly();
            assert.equal(afterC.totalProfit, afterB.totalProfit, "a cancelled invoice must not count");
            assert.equal(afterC.completedSales, afterB.completedSales);

            assert.equal((await monthly("2020-01-15")).totalProfit, old.totalProfit, "another month is unaffected");
            assert.equal((await monthly(`${today.slice(0, 8)}01`)).totalProfit, afterC.totalProfit, "any day of the month gives the same month total");

            for (const s of [a, b]) await api("PUT", `/sale/${s.body.data._id}/cancel`, user);
            assert.equal((await monthly()).totalProfit, before.totalProfit);
        });
        it("cleanup", async () => {
            assert.equal((await api("DELETE", `/product/${item._id}`, user)).status, 200);
            await api("DELETE", `/fixed-product/${fixed._id}`, user);
        });
    });
});
