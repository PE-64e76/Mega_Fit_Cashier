import { connect, connection, set } from "mongoose";
import { DB_URI } from "../config/config.service";
import { redactUri, resolveMongoUri } from "./mongo-uri";

// Fail fast (instead of waiting the 10 s default) when a query is issued while the database is unreachable.
set("bufferTimeoutMS", 5000);

export const isDbConnected = (): boolean => connection.readyState === 1;

let handlersAttached = false;
const attachHandlers = () => {
    if (handlersAttached) return;
    handlersAttached = true;
    connection.on("disconnected", () => console.log("Database connection lost; the driver is reconnecting 📡"));
    connection.on("reconnected", () => console.log("Database connection restored ✅"));
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Connects to MongoDB (Atlas needs a replica set: transactions depend on it) and keeps retrying with
// a growing pause until it succeeds, so the server can be started before the network is up.
// After the first connection the driver reconnects by itself, and nothing is replayed here:
// a write that did not commit is reported as failed, never as successful.
export const connectDB = async (): Promise<void> => {
    if (!DB_URI) {
        console.log("DB_URI is not set: the database cannot be reached 😤");
        return;
    }
    attachHandlers();
    for (let attempt = 1; ; attempt++) {
        try {
            const { uri, via } = await resolveMongoUri(DB_URI);
            if (via === "public-dns") console.log("Atlas SRV lookup failed on the system DNS; resolved through public DNS instead");
            await connect(uri, { serverSelectionTimeoutMS: 15000, maxPoolSize: 10 });
            console.log("DB connected successfully 📊");
            return;
        } catch (error) {
            const reason = redactUri(error instanceof Error ? error.message : String(error));
            console.log(`Fail to connect to database (attempt ${attempt}): ${reason} 😤`);
            await sleep(Math.min(30000, 1000 * 2 ** Math.min(attempt, 5)));
        }
    }
};
