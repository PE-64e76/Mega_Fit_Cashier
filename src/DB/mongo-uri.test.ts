import assert from "node:assert/strict";
import test from "node:test";
import { redactUri, resolveMongoUri, type SrvResolvers } from "./mongo-uri";

const SRV = "mongodb+srv://appuser:s3cret%21@cluster0.example.mongodb.net/megafit?retryWrites=true&w=majority";
const ok: SrvResolvers = {
    resolveSrv: async () => [{ name: "shard-00-00.example.mongodb.net", port: 27017 }, { name: "shard-00-01.example.mongodb.net", port: 27017 }],
    resolveTxt: async () => [["replicaSet=atlas-abc-shard-0&authSource=admin"]],
};
const refused: SrvResolvers = {
    resolveSrv: async () => { throw Object.assign(new Error("querySrv ECONNREFUSED"), { code: "ECONNREFUSED" }); },
    resolveTxt: async () => { throw new Error("refused"); },
};

test("redactUri hides credentials for mongodb, srv and redis URIs", () => {
    const out = redactUri(`x ${SRV} y rediss://default:tok@host:6379 z mongodb://u:p@h/db`);
    assert.doesNotMatch(out, /s3cret|tok|u:p/);
    assert.match(out, /cluster0\.example\.mongodb\.net/);
});

test("non-SRV strings pass through untouched", async () => {
    const r = await resolveMongoUri("mongodb://127.0.0.1:27019/t?replicaSet=rs0", { system: refused, fallback: () => refused });
    assert.deepEqual(r, { uri: "mongodb://127.0.0.1:27019/t?replicaSet=rs0", via: "direct" });
});

test("SRV is kept unchanged when system DNS works", async () => {
    const r = await resolveMongoUri(SRV, { system: ok, fallback: () => refused });
    assert.deepEqual(r, { uri: SRV, via: "system-dns" });
});

test("when system DNS refuses SRV, the same cluster is expanded via public DNS with TLS and replica set", async () => {
    const r = await resolveMongoUri(SRV, { system: refused, fallback: () => ok });
    assert.equal(r.via, "public-dns");
    const m = /^mongodb:\/\/([^:]+):([^@]+)@([^/]+)(\/[^?]*)\?(.*)$/.exec(r.uri);
    assert.ok(m, "standard multi-host string");
    const [, user, pass, , path, query] = m;
    assert.equal(user, "appuser");
    assert.equal(decodeURIComponent(pass ?? ""), "s3cret!");
    assert.equal(path, "/megafit");
    const q = new URLSearchParams(query ?? "");
    assert.match(r.uri, /shard-00-00\.example\.mongodb\.net:27017,shard-00-01\.example\.mongodb\.net:27017/);
    assert.equal(q.get("tls"), "true");
    assert.equal(q.get("replicaSet"), "atlas-abc-shard-0");
    assert.equal(q.get("authSource"), "admin");
    assert.equal(q.get("w"), "majority");
});

test("when both resolvers fail, the original system error is thrown (no silent switch)", async () => {
    await assert.rejects(resolveMongoUri(SRV, { system: refused, fallback: () => refused }), /querySrv ECONNREFUSED/);
});
