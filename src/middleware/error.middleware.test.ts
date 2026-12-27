import { describe, it } from "node:test";
import assert from "node:assert/strict";

// NODE_ENV is read when config.service is first loaded, so set it before requiring the handler.
process.env.NODE_ENV = "production";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { globalErrorHandler } = require("./error.middleware") as typeof import("./error.middleware");
const handlerFor = async (_env: string) => globalErrorHandler;
function run(handler: any, error: any) {
    let out: any = {};
    let status = 0;
    const res: any = { status(s: number) { status = s; return this; }, json(b: any) { out = b; return this; } };
    handler(error, {} as any, res, () => undefined);
    return { status, out };
}

describe("global error handler", () => {
    it("production: a 500 never leaks internal details", async () => {
        const h = await handlerFor("production");
        const { status, out } = run(h, Object.assign(new Error("E11000 collection: secretdb.users index: x"), { cause: { host: "db1" } }));
        assert.equal(status, 500);
        assert.equal(out.message, "Internal server error");
        assert.equal(out.cause, undefined);
        assert.equal(out.stack, undefined);
    });
    it("production: a 4xx keeps its user-facing message", async () => {
        const h = await handlerFor("production");
        const { status, out } = run(h, Object.assign(new Error("Insufficient quantity for: Water"), { statusCode: 400 }));
        assert.equal(status, 400);
        assert.equal(out.message, "Insufficient quantity for: Water");
    });
    it("a duplicate key is a 409 with a fixed message", async () => {
        const h = await handlerFor("production");
        const { status, out } = run(h, Object.assign(new Error("dup key {x}"), { code: 11000 }));
        assert.equal(status, 409);
        assert.ok(!out.message.includes("{x}"));
    });
});
