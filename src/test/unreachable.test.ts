// Starts the real server with a database and Redis that refuse connections (nothing listens on port 1).
// It must stay alive, say "starting" on /health, and answer API calls with a clear 503, not hang or crash.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import net from "node:net";
import { join } from "node:path";
import test from "node:test";

const freePort = () => new Promise<number>((resolve) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = (s.address() as net.AddressInfo).port; s.close(() => resolve(p)); }); });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("server with unreachable MongoDB and Redis stays up, reports 503 and never hangs", { timeout: 60_000 }, async () => {
    const port = await freePort();
    const child = spawn(process.execPath, [join(__dirname, "..", "main.js")], {
        env: {
            PATH: process.env.PATH, NODE_ENV: "production", HOST: "127.0.0.1", PORT: String(port),
            DB_URI: "mongodb://127.0.0.1:1/none?serverSelectionTimeoutMS=500", REDIS_URI: "redis://127.0.0.1:1",
            USER_ACCESS_TOKEN_SECRET_KEY: "x".repeat(40), USER_REFRESH_TOKEN_SECRET_KEY: "y".repeat(40), APPLICATION_NAME: "Mega Fit Cashier",
        },
        stdio: "ignore",
    });
    try {
        let health: Response | null = null;
        for (let i = 0; i < 40 && !health; i++) { health = await fetch(`http://127.0.0.1:${port}/health`).catch(() => null); if (!health) await sleep(250); }
        assert.ok(health, "server must listen even though the stores are down");
        assert.equal(health.status, 503);
        assert.equal(((await health.json()) as { status: string; }).status, "starting");

        const t = Date.now();
        const login = await fetch(`http://127.0.0.1:${port}/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "a@b.co", password: "Abcdef#123456" }) });
        assert.equal(login.status, 503);
        assert.match(((await login.json()) as { message: string; }).message, /nothing was saved|Cannot reach/i);
        assert.ok(Date.now() - t < 25_000, "must fail in bounded time");
        assert.equal(child.exitCode, null, "process must survive the outage");
    } finally {
        child.kill();
    }
});
