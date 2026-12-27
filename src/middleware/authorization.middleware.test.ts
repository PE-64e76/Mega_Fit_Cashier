import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Request, Response } from "express";
import { authorization } from "./authorization.middleware";
import { RoleEnum } from "../common/enum";
import { ForbiddenException } from "../common/exceptions";
import { accountRouter, authRouter, saleRouter } from "../modules";

const run = (role: RoleEnum) => {
    let nextCalled = false;
    const req = { user: { role } } as unknown as Request;
    authorization(RoleEnum.Admin)(req, {} as Response, () => { nextCalled = true; });
    return nextCalled;
};

describe("authorization middleware", () => {
    it("lets the Admin through", () => {
        assert.equal(run(RoleEnum.Admin), true);
    });
    it("rejects the User with 403", () => {
        assert.throws(() => run(RoleEnum.User), (error: unknown) => error instanceof ForbiddenException && error.statusCode === 403);
    });
    it("rejects an account that has no role", () => {
        assert.throws(() => run(undefined as unknown as RoleEnum), ForbiddenException);
    });
});

type Layer = { route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: Function; }>; }; };
const routes = (router: unknown) => ((router as { stack: Layer[]; }).stack).filter((l) => l.route).map((l) => l.route!);

describe("route table", () => {
    it("keeps the one-time signup but exposes no email-confirmation endpoints", () => {
        const paths = routes(authRouter).map((r) => r.path);
        for (const gone of ["/confirm-email", "/resend-confirm-email"]) {
            assert.ok(!paths.includes(gone), gone);
        }
        assert.ok(paths.includes("/login") && paths.includes("/signup") && paths.includes("/setup-status"));
    });
    it("puts the Admin authorization in front of every account-management route", () => {
        const layers = (accountRouter as unknown as { stack: Array<{ route?: unknown; handle: Function; }>; }).stack;
        const firstRouteAt = layers.findIndex((l) => l.route);
        const guards = layers.slice(0, firstRouteAt);
        assert.ok(guards.some((l) => l.handle.toString().includes("allowedRoles")), "authorization must run before any route");
        assert.ok(firstRouteAt > 0 && routes(accountRouter).length === 4);
    });
    it("guards all report routes with the Admin authorization and nothing else with it", () => {
        const guarded = routes(saleRouter).filter((r) => r.stack.some((s) => s.handle.length === 3 && s.handle.toString().includes("allowedRoles")));
        assert.deepEqual(guarded.map((r) => r.path).sort(), ["/reports/daily", "/reports/daily-products", "/reports/monthly-profit"]);
    });
});
