// Transaction and concurrency tests. They need a REAL MongoDB replica set (transactions do not
// exist on a standalone server and FerretDB cannot do them), so they only run when
// MONGO_REPLICA_URI is set, e.g.
//   MONGO_REPLICA_URI="mongodb://127.0.0.1:27019/megafit_txn_test?replicaSet=rs0&directConnection=true"
// The database named in the URI is DROPPED at the start, so its name must contain "test".
// Run it with `npm run test:api`.
import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { connect, connection, Types } from "mongoose";
import saleService from "./sale.service";
import { ProductModel, SaleModel } from "../../DB/model";

const URI = process.env.MONGO_REPLICA_URI;
const skip = !URI;
const svc = saleService as any;
const cashier = new Types.ObjectId();

async function makeProduct(name: string, quantity: number, extra: Record<string, unknown> = {}) {
    const p = await ProductModel.create({ name, price: 120, quantity, ...extra });
    return p._id.toString();
}
const stockOf = async (id: string) => (await ProductModel.findById(id).lean())!.quantity;
const line = (productId: string, quantity: number, unit: "box" | "piece" = "box") => ({ productId, quantity, source: "product" as const, unit });
const sell = (items: ReturnType<typeof line>[]) => saleService.create({ items, discount: 0, paymentType: "cash" } as any, cashier) as Promise<any>;

describe("MongoDB transactions (real replica set)", { skip }, () => {
    before(async () => {
        const dbName = new URL(URI as string).pathname.slice(1);
        assert.ok(dbName.includes("test"), "refusing to run: the database name in MONGO_REPLICA_URI must contain 'test'");
        await connect(URI as string, { serverSelectionTimeoutMS: 15000 });
        await connection.dropDatabase();
        await Promise.all([ProductModel.init(), SaleModel.init()]); // build unique indexes
    });
    beforeEach(async () => {
        await Promise.all([ProductModel.deleteMany({}), SaleModel.deleteMany({})]);
    });
    after(async () => {
        if (!skip) { await connection.dropDatabase(); await connection.close(); }
    });

    it("a multi-item sale where one product runs short leaves BOTH products untouched and creates no invoice", async () => {
        const a = await makeProduct("Item A", 10);
        const b = await makeProduct("Item B", 1);
        await assert.rejects(sell([line(a, 3), line(b, 2)]), /Insufficient quantity/);
        assert.equal(await stockOf(a), 10);
        assert.equal(await stockOf(b), 1);
        assert.equal(await SaleModel.countDocuments(), 0);
    });

    it("if saving the invoice fails after stock was deducted, the deductions are rolled back", async () => {
        const a = await makeProduct("Item A", 10);
        const b = await makeProduct("Item B", 10);
        const original = svc.saleRepository.createOne;
        svc.saleRepository.createOne = async () => { throw new Error("simulated failure while saving the invoice"); };
        try {
            await assert.rejects(sell([line(a, 4), line(b, 5)]), /simulated failure/);
        } finally {
            svc.saleRepository.createOne = original;
        }
        assert.equal(await stockOf(a), 10);
        assert.equal(await stockOf(b), 10);
        assert.equal(await SaleModel.countDocuments(), 0);
    });

    it("a successful multi-item sale deducts every product and saves the invoice together", async () => {
        const a = await makeProduct("Item A", 10);
        const b = await makeProduct("Item B", 24, { piecesPerBox: 24 });
        const sale = await sell([line(a, 3), line(b, 5, "piece")]);
        assert.equal(await stockOf(a), 7);
        assert.equal(await stockOf(b), 19);
        assert.equal(sale.status, "completed");
        assert.equal(await SaleModel.countDocuments(), 1);
    });

    it("if restoring stock fails during a cancel, the cancellation is NOT committed", async () => {
        const a = await makeProduct("Item A", 10);
        const sale = await sell([line(a, 4)]);
        assert.equal(await stockOf(a), 6);
        const original = svc.adjustStock;
        svc.adjustStock = async () => { throw new Error("simulated failure while restoring stock"); };
        try {
            await assert.rejects(saleService.cancel(sale._id.toString(), cashier), /simulated failure/);
        } finally {
            svc.adjustStock = original;
        }
        const after = await SaleModel.findById(sale._id).lean();
        assert.equal(after!.status, "completed");
        assert.equal(after!.cancelledAt, undefined);
        assert.equal(await stockOf(a), 6);
    });

    it("a successful cancel restores stock and records who and when; a second cancel is refused", async () => {
        const a = await makeProduct("Item A", 10);
        const sale = await sell([line(a, 4)]);
        await saleService.cancel(sale._id.toString(), cashier);
        const after = await SaleModel.findById(sale._id).lean();
        assert.equal(after!.status, "cancelled");
        assert.ok(after!.cancelledAt instanceof Date);
        assert.equal(String(after!.cancelledBy), String(cashier));
        assert.equal(await stockOf(a), 10);
        await assert.rejects(saleService.cancel(sale._id.toString(), cashier), /already cancelled/);
        assert.equal(await stockOf(a), 10);
    });

    it("concurrent sales never oversell (stock 21, ten sales of 5 -> exactly 4 succeed)", async () => {
        const a = await makeProduct("Item A", 21);
        const results = await Promise.allSettled(Array.from({ length: 10 }, () => sell([line(a, 5)])));
        const ok = results.filter((r) => r.status === "fulfilled");
        assert.equal(ok.length, 4);
        assert.equal(await stockOf(a), 1);
        assert.equal(await SaleModel.countDocuments(), 4);
        const numbers = (await SaleModel.find().lean()).map((s) => s.invoiceNumber);
        assert.equal(new Set(numbers).size, 4, "invoice numbers must be unique");
        for (const r of results.filter((x) => x.status === "rejected")) {
            assert.match(String((r as PromiseRejectedResult).reason?.message), /Insufficient quantity/);
        }
    });

    it("concurrent sales across two products never leave stock negative or half-deducted", async () => {
        const a = await makeProduct("Item A", 10);
        const b = await makeProduct("Item B", 10);
        await Promise.allSettled(Array.from({ length: 12 }, () => sell([line(a, 1), line(b, 2)])));
        const sold = await SaleModel.countDocuments();
        assert.equal(await stockOf(a), 10 - sold);
        assert.equal(await stockOf(b), 10 - 2 * sold);
        assert.ok(sold === 5 && (await stockOf(b)) === 0, `expected exactly 5 sales to fit, got ${sold}`);
    });

    it("concurrent cancels restore stock exactly once", async () => {
        const a = await makeProduct("Item A", 10);
        const sale = await sell([line(a, 4)]);
        const results = await Promise.allSettled(Array.from({ length: 8 }, () => saleService.cancel(sale._id.toString(), cashier)));
        assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
        assert.equal(await stockOf(a), 10);
    });
});
