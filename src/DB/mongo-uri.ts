import dns from "node:dns";

// Hides "user:password@" in any text (log lines, driver errors) before it is printed.
export const redactUri = (text: string): string =>
    text.replace(/(mongodb(?:\+srv)?:\/\/)[^@\s/]+@/gi, "$1<redacted>@").replace(/(rediss?:\/\/)[^@\s/]+@/gi, "$1<redacted>@");

export interface SrvResolvers {
    resolveSrv(host: string): Promise<Array<{ name: string; port: number; }>>;
    resolveTxt(host: string): Promise<string[][]>;
}

const systemResolvers: SrvResolvers = { resolveSrv: (h) => dns.promises.resolveSrv(h), resolveTxt: (h) => dns.promises.resolveTxt(h) };

// Public resolvers used only when the network's own DNS cannot answer SRV/TXT queries
// (some mobile-hotspot and router resolvers refuse them).
const publicResolvers = (): SrvResolvers => {
    const resolver = new dns.promises.Resolver({ timeout: 4000, tries: 2 });
    resolver.setServers(["1.1.1.1", "8.8.8.8"]);
    return { resolveSrv: (h) => resolver.resolveSrv(h), resolveTxt: (h) => resolver.resolveTxt(h) };
};

export interface ResolvedMongoUri { uri: string; via: "direct" | "system-dns" | "public-dns"; }

// One production connection method: the Atlas SRV string. If the network's DNS can resolve it, the
// driver gets the SRV string unchanged. If not, the SAME cluster is looked up through public DNS
// and expanded into the equivalent standard string (same hosts, same replica set, TLS on, same
// database and credentials). If that fails too, the original DNS error is thrown: there is no
// silent switch to a different database.
export async function resolveMongoUri(
    uri: string,
    resolvers: { system: SrvResolvers; fallback: () => SrvResolvers; } = { system: systemResolvers, fallback: publicResolvers },
): Promise<ResolvedMongoUri> {
    if (!/^mongodb\+srv:\/\//i.test(uri)) {
        return { uri, via: "direct" };
    }
    const parsed = new URL(uri);
    const srvName = `_mongodb._tcp.${parsed.hostname}`;

    try {
        await resolvers.system.resolveSrv(srvName);
        return { uri, via: "system-dns" };
    } catch (systemError) {
        try {
            const fallback = resolvers.fallback();
            const records = await fallback.resolveSrv(srvName);
            if (records.length === 0) throw systemError;
            const txt = await fallback.resolveTxt(parsed.hostname).catch(() => [] as string[][]);

            const params = new URLSearchParams(txt.flat().join("&"));
            parsed.searchParams.forEach((value, key) => params.set(key, value));
            params.set("tls", "true");

            const hosts = records.map((r) => `${r.name}:${r.port}`).join(",");
            const auth = parsed.username ? `${parsed.username}:${parsed.password}@` : "";
            return { uri: `mongodb://${auth}${hosts}${parsed.pathname || "/"}?${params.toString()}`, via: "public-dns" };
        } catch {
            throw systemError;
        }
    }
}
