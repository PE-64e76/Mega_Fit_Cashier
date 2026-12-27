// Runs the API and transaction tests on throw-away databases (mega_cashier_test_*), with two servers of its own on ports 4101 and 4102.
import { spawn } from "node:child_process";
import mongoose from "mongoose";
import { createClient } from "redis";

const mongoUri = process.env.TEST_MONGO_URI ?? "mongodb://127.0.0.1:27017/?directConnection=true";
const redisUri = process.env.TEST_REDIS_URI ?? "redis://127.0.0.1:6379";
for (const uri of [mongoUri, redisUri]) if (!/^(mongodb|redis):\/\/(127\.0\.0\.1|localhost):\d+(\/\?.*)?$/.test(uri)) throw new Error("TEST_MONGO_URI and TEST_REDIS_URI must be on this computer");

const dbUri = (name) => mongoUri.replace("/?", `/mega_cashier_test_${name}?`);
const password = "Strong#Pass123";
const environment = (slot, name) => ({
    ...process.env, NODE_ENV: "development", HOST: "127.0.0.1", PORT: String(4100 + slot), DB_URI: dbUri(name), REDIS_URI: `${redisUri}/${slot}`, EMAIL_TRANSPORT: "json",
    APPLICATION_NAME: "Mega Fit Cashier", APP_EMAIL: "test@example.com", APP_EMAIL_PASSWORD: "x", SALT_ROUND: "4", ORIGINS: "", ACCESS_TOKEN_EXPIRES_IN: "3600", REFRESH_TOKEN_EXPIRES_IN: "86400",
    USER_ACCESS_TOKEN_SECRET_KEY: "a".repeat(40), USER_REFRESH_TOKEN_SECRET_KEY: "b".repeat(40),
    ADMIN_EMAIL: "admin@example.com", ADMIN_PASSWORD: password, USER_EMAIL: "cashier@example.com", USER_PASSWORD: password,
});
const clean = async () => {
    for (const name of ["api", "setup", "sales"]) {
        const connection = await mongoose.createConnection(dbUri(name)).asPromise();
        await connection.dropDatabase();
        await connection.close();
    }
    for (const slot of [1, 2]) {
        const redis = await createClient({ url: `${redisUri}/${slot}` }).connect();
        await redis.flushDb();
        await redis.close();
    }
};
const node = (args, env) => new Promise((resolve) => spawn(process.execPath, args, { env, stdio: "inherit" }).once("exit", resolve));
const servers = [];
const serve = async (env) => {
    servers.push(spawn(process.execPath, ["dist/main.js"], { env, stdio: "ignore" }));
    const url = `http://127.0.0.1:${env.PORT}`;
    for (let i = 0; i < 300; i++) {
        if (await fetch(`${url}/health`).then((r) => r.ok, () => false)) return url;
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error("the server did not start");
};
process.on("exit", () => servers.forEach((server) => server.kill()));

await clean();
const api = environment(1, "api"), setup = environment(2, "setup");
if (await node(["dist/scripts/seed-accounts.js"], api)) throw new Error("the test accounts were not created");
const [apiUrl, setupUrl] = await Promise.all([serve(api), serve(setup)]);
const test = (file, env) => node(["--test", "--test-reporter=spec", `dist/${file}.test.js`], env);
const codes = [
    await test("test/api.integration", {
        ...api, INTEGRATION_API_URL: apiUrl, INTEGRATION_REAL_MONGODB: "1", INTEGRATION_ADMIN_EMAIL: api.ADMIN_EMAIL, INTEGRATION_ADMIN_PASSWORD: password,
        INTEGRATION_USER_EMAIL: api.USER_EMAIL, INTEGRATION_USER_PASSWORD: password,
    }),
    await test("test/setup.integration", { ...setup, SETUP_API_URL: setupUrl }),
    await test("modules/sale/sale.transaction", { ...api, MONGO_REPLICA_URI: dbUri("sales") }),
];
await clean();
process.exit(codes.some(Boolean) ? 1 : 0);
