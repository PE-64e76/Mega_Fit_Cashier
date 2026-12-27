// Atlas connectivity diagnostic. Run on the affected PC / network:
//   set DB_URI=<your Atlas string> && node dist/scripts/check-connection.js
// Prints each step (DNS SRV/TXT through the system resolver and through public DNS, TCP, TLS, database ping)
// with credentials hidden, then says which method this network supports. Read-only: it only runs "ping".
import dns from "node:dns";
import net from "node:net";
import tls from "node:tls";
import mongoose from "mongoose";
import { redactUri, resolveMongoUri } from "../DB/mongo-uri";

const uri = process.argv[2] || process.env.DB_URI;
const line = (ok: boolean | null, msg: string) => console.log(`${ok === null ? "INFO" : ok ? " OK " : "FAIL"}  ${redactUri(msg)}`);
const attempt = async <T>(label: string, fn: () => Promise<T>): Promise<T | null> => {
    try { const r = await fn(); line(true, label); return r; } catch (e) { line(false, `${label}: ${(e as Error).message}`); return null; }
};
const tcp = (host: string, port: number) => new Promise<void>((res, rej) => { const s = net.connect({ host, port, timeout: 6000 }, () => { s.destroy(); res(); }); s.on("timeout", () => { s.destroy(); rej(new Error("timeout")); }); s.on("error", rej); });
const tlsHandshake = (host: string, port: number) => new Promise<void>((res, rej) => { const s = tls.connect({ host, port, servername: host, timeout: 8000 }, () => { s.end(); res(); }); s.on("timeout", () => { s.destroy(); rej(new Error("timeout")); }); s.on("error", rej); });

(async () => {
    if (!uri) { console.log("Set DB_URI (or pass it as the first argument)."); process.exit(2); }
    line(null, `connection string: ${uri}`);
    line(null, `system DNS servers: ${dns.getServers().join(", ") || "(none)"}`);
    let hosts: { name: string; port: number; }[] = [];
    if (/^mongodb\+srv:\/\//i.test(uri)) {
        const host = new URL(uri).hostname;
        const sys = await attempt(`system DNS  SRV _mongodb._tcp.${host}`, () => dns.promises.resolveSrv(`_mongodb._tcp.${host}`));
        await attempt(`system DNS  TXT ${host}`, () => dns.promises.resolveTxt(host));
        const pub = new dns.promises.Resolver({ timeout: 4000, tries: 2 });
        pub.setServers(["1.1.1.1", "8.8.8.8"]);
        const pubSrv = await attempt(`public DNS  SRV _mongodb._tcp.${host} (1.1.1.1 / 8.8.8.8)`, () => pub.resolveSrv(`_mongodb._tcp.${host}`));
        hosts = sys ?? pubSrv ?? [];
        line(null, sys ? "verdict: this network's DNS handles SRV; the app uses the SRV string as is." : pubSrv ? "verdict: system DNS cannot answer SRV but public DNS can; the app expands the SAME cluster to the standard string automatically." : "verdict: SRV lookup fails on both; fix DNS/firewall (UDP+TCP 53 to 1.1.1.1/8.8.8.8) or use another network.");
    } else {
        const list = uri.replace(/^mongodb:\/\/([^@/]*@)?/i, "").split(/[/?]/)[0] ?? "";
        hosts = list.split(",").map((h) => ({ name: h.split(":")[0] as string, port: Number(h.split(":")[1] || 27017) }));
    }
    for (const h of hosts.slice(0, 3)) {
        await attempt(`TCP  ${h.name}:${h.port}`, () => tcp(h.name, h.port));
        await attempt(`TLS  ${h.name}:${h.port}`, () => tlsHandshake(h.name, h.port));
    }
    const resolved = await attempt("resolve connection string", () => resolveMongoUri(uri));
    if (resolved) {
        line(null, `method used by the app: ${resolved.via}`);
        const ok = await attempt("database login + ping (replica set discovery)", async () => {
            await mongoose.connect(resolved.uri, { serverSelectionTimeoutMS: 15000 });
            await mongoose.connection.db!.admin().ping();
        });
        await mongoose.disconnect().catch(() => {});
        process.exit(ok ? 0 : 1);
    }
    process.exit(1);
})();
