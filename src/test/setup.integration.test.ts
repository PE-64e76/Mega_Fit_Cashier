// Initial setup + Admin account management, against a RUNNING server on an EMPTY database.
// Skipped unless SETUP_API_URL is set. The database must contain no accounts when this starts
// (use a throwaway database). Start the server with EMAIL_TRANSPORT=json so no real email is sent.
// Run it with `npm run test:api`.
import { describe, it } from "node:test";
import assert from "node:assert/strict";

const BASE = process.env.SETUP_API_URL;
const skip = !BASE;
type Json = Record<string, any>;
async function api(method: string, path: string, token?: string, body?: unknown): Promise<{ status: number; body: Json; }> {
    const res = await fetch(`${BASE}${path}`, {
        method,
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: (await res.json().catch(() => ({}))) as Json };
}
const PASSWORD = "Strong#Pass123";
const form = (email: string, extra: Json = {}) => ({ firstName: "Test", lastName: "Person", email, password: PASSWORD, confirmPassword: PASSWORD, ...extra });
const loginToken = async (email: string) => (await api("POST", "/auth/login", undefined, { email, password: PASSWORD })).body.data?.access_token as string;

describe("initial setup and account management", { skip }, () => {
    let adminToken = "";
    let userToken = "";
    let userId = "";
    let adminId = "";
    let adminEmail = "";

    it("setup is open on an empty system", async () => {
        const res = await api("GET", "/auth/setup-status");
        assert.equal(res.body.data.registrationOpen, true);
    });

    it("validates the fields and refuses a client-supplied role", async () => {
        assert.equal((await api("POST", "/auth/signup", undefined, form("a@example.com", { password: "weak", confirmPassword: "weak" }))).status, 400);
        assert.equal((await api("POST", "/auth/signup", undefined, form("a@example.com", { confirmPassword: "Different#Pass1" }))).status, 400);
        assert.equal((await api("POST", "/auth/signup", undefined, form("not-an-email"))).status, 400);
        assert.equal((await api("POST", "/auth/signup", undefined, form("a@example.com", { role: "admin" }))).status, 400);
        assert.equal((await api("GET", "/auth/setup-status")).body.data.registrationOpen, true);
    });

    it("concurrent registrations create exactly one Admin and one User, and reject the rest", async () => {
        const emails = Array.from({ length: 6 }, (_, i) => `race${i}@example.com`);
        const results = await Promise.all(emails.map((e) => api("POST", "/auth/signup", undefined, form(e))));
        const created = results.filter((r) => r.status === 201);
        assert.equal(created.length, 2, `statuses: ${results.map((r) => r.status).join(",")}`);
        assert.ok(results.filter((r) => r.status !== 201).every((r) => r.status === 403));

        const roles: string[] = [];
        for (let i = 0; i < emails.length; i++) {
            if (results[i]!.status !== 201) continue;
            const token = await loginToken(emails[i]!);
            const profile = (await api("GET", "/user/", token)).body.data;
            roles.push(profile.role);
            if (profile.role === "admin") { adminToken = token; adminId = profile._id; adminEmail = emails[i]!; } else { userToken = token; userId = profile._id; }
        }
        assert.deepEqual(roles.sort(), ["admin", "user"]);
    });

    it("registration is now closed: status false and the API rejects it", async () => {
        assert.equal((await api("GET", "/auth/setup-status")).body.data.registrationOpen, false);
        assert.equal((await api("POST", "/auth/signup", undefined, form("third@example.com"))).status, 403);
    });

    it("Registered Accounts: Admin sees both accounts (no password data); User gets 403 everywhere", async () => {
        const list = await api("GET", "/account", adminToken);
        assert.equal(list.status, 200);
        const accounts = list.body.data.accounts as Json[];
        assert.deepEqual(accounts.map((a) => a.role).sort(), ["admin", "user"]);
        assert.ok(accounts.every((a) => a.email && a.firstName && a.password === undefined));
        assert.equal((await api("GET", "/account")).status, 401);
        assert.equal((await api("GET", "/account", userToken)).status, 403);
        assert.equal((await api("PATCH", `/account/${userId}`, userToken, { firstName: "Hack" })).status, 403);
        assert.equal((await api("POST", `/account/${adminId}/password-reset`, userToken)).status, 403);
        assert.equal((await api("DELETE", `/account/${adminId}`, userToken)).status, 403);
    });

    it("Admin can start a password reset for both accounts; a second request waits for the cooldown", async () => {
        assert.equal((await api("POST", `/account/${userId}/password-reset`, adminToken)).status, 201);
        assert.equal((await api("POST", `/account/${adminId}/password-reset`, adminToken)).status, 201);
        assert.equal((await api("POST", `/account/${userId}/password-reset`, adminToken)).status, 409);
    });

    it("public forgot-password answers the same for known and unknown emails (no account enumeration)", async () => {
        const unknown = await api("POST", "/auth/request-forget-password-code", undefined, { email: "nobody@example.com" });
        const known = await api("POST", "/auth/request-forget-password-code", undefined, { email: adminEmail });
        const knownAgain = await api("POST", "/auth/request-forget-password-code", undefined, { email: adminEmail });
        assert.equal(unknown.status, 201);
        assert.equal(known.status, knownAgain.status);
        assert.deepEqual(unknown.body, known.body);
    });

    it("Admin can edit the User's basic info but not the Admin's, and cannot change a role or password through it", async () => {
        const ok = await api("PATCH", `/account/${userId}`, adminToken, { firstName: "Renamed", lastName: "Cashier" });
        assert.equal(ok.status, 200);
        assert.equal(ok.body.data.firstName, "Renamed");
        assert.equal((await api("PATCH", `/account/${adminId}`, adminToken, { firstName: "Nope" })).status, 403);
        assert.equal((await api("PATCH", `/account/${userId}`, adminToken, { role: "admin" })).status, 400);
        assert.equal((await api("PATCH", `/account/${userId}`, adminToken, { password: PASSWORD })).status, 400);
        assert.equal((await api("PATCH", `/account/${userId}`, adminToken, { email: adminEmail })).status, 409);
    });

    it("the Admin account can never be deleted", async () => {
        assert.equal((await api("DELETE", `/account/${adminId}`, adminToken)).status, 409);
        assert.equal((await api("GET", "/user/", adminToken)).body.data.role, "admin");
    });

    it("deleting the User account does NOT reopen registration", async () => {
        assert.equal((await api("DELETE", `/account/${userId}`, adminToken)).status, 200);
        assert.ok([401, 404].includes((await api("GET", "/user/", userToken)).status), "a deleted account's token must stop working");
        assert.equal((await api("GET", "/auth/setup-status")).body.data.registrationOpen, false);
        assert.equal((await api("POST", "/auth/signup", undefined, form("after-delete@example.com"))).status, 403);
        assert.equal(((await api("GET", "/account", adminToken)).body.data.accounts as Json[]).length, 1);
    });
});
