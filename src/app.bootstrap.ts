import type { Express, NextFunction, Request, Response } from "express";
import express from "express";
import { accountRouter, authRouter, fixedProductRouter, productRouter, saleRouter, userRouter } from "./modules";
import cors from "cors";
import path from "node:path";
import rateLimit from "express-rate-limit";
import { globalErrorHandler } from "./middleware";
import { connectDB, isDbConnected } from "./DB/connection.db";
import { HOST, NODE_ENV, ORIGINS, PORT } from "./config/config.service";
import { redisService } from "./common/services";
import { redactUri } from "./DB/mongo-uri";


export const bootstrap = async (): Promise<void> => {
    const app: Express = express();

    // Trust the first hop reverse proxy (load balancer / Nginx / hosting platform) so
    // req.protocol, req.ip, and req.host resolve correctly when not running directly on the internet.
    app.set("trust proxy", 1);

    // Don't advertise the framework to potential attackers.
    app.disable("x-powered-by");

    // Global middleware
    // Only the listed origins may call the API from a browser. The built frontend is served
    // from this same server (same origin), so an empty list in production is correct: it
    // allows no other website to talk to the API (the old fallback of "allow everyone" is gone).
    app.use(cors({ origin: ORIGINS }));
    app.use((_req: Request, res: Response, next: NextFunction) => {
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("X-Frame-Options", "DENY");
        res.setHeader("Referrer-Policy", "same-origin");
        next();
    });
    app.use(express.json({ limit: "100kb" }));

    // Rate-limit auth endpoints against brute-force / credential-stuffing attempts.
    app.use("/auth", rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: NODE_ENV === "production" ? 30 : 1000,
        standardHeaders: true,
        legacyHeaders: false,
        message: { message: "Too many attempts, please try again later" },
    }));

    // Readiness probe for the desktop launcher and monitors: 200 only when both stores answer.
    // It reveals nothing but the two states.
    app.get("/health", (_req: Request, res: Response) => {
        const db = isDbConnected();
        const redis = redisService.isReady;
        res.status(db && redis ? 200 : 503).json({ status: db && redis ? "ok" : "starting", db, redis });
    });

    // Serve the new frontend (public/, built from the frontend/ project) at "/"
    app.use(express.static(path.join(__dirname, "../public")));

    // App routing
    app.use("/auth", authRouter);
    app.use("/user", userRouter);
    app.use("/account", accountRouter);
    app.use("/product", productRouter);
    app.use("/fixed-product", fixedProductRouter);
    app.use("/sale", saleRouter);

    // The new frontend is a single-page app (client-side routing via React Router).
    // Any GET request that isn't one of the API prefixes above and isn't a real static
    // file (already handled by express.static, mounted earlier) is a frontend route like
    // "/sales" or "/reports" — serve index.html so the SPA's own router can take over,
    // exactly the same way a direct page load/refresh needs to work.
    app.get(/^(?!\/(auth|user|account|product|fixed-product|sale)(\/|$)).*/, (_req: Request, res: Response) => {
        res.sendFile(path.join(__dirname, "../public/index.html"));
    });

    // Invalid routing
    app.use('/*dummy', (_req: Request, res: Response) => {
        res.status(404).json({ message: "Not Found" });
    });

    // Global error handling
    app.use(globalErrorHandler);

    // Start answering requests first; the stores connect in the background (with retries), so a
    // slow or missing network shows a clear "unavailable" message instead of a dead server.
    // /health reports when both are ready.
    const onListening = () => {
        const url = `http://localhost:${PORT}`;
        console.log(`🚀 Server is running on port ${PORT}`);
        console.log(`👉 Open the app:  ${url}`);
    };
    const server = HOST ? app.listen(PORT, HOST, onListening) : app.listen(PORT, onListening);
    // A port that is already taken must stop the process (the desktop launcher reports it), not leave a half-started server.
    server.on("error", (error) => {
        console.log("Server failed to start:", error.message);
        process.exit(1);
    });
    void connectDB();
    redisService.connect().catch((error) => console.log("Redis connection failed:", redactUri(String(error?.message ?? error))));
};
