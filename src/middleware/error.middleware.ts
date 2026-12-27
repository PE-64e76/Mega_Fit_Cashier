import type { NextFunction, Request, Response } from "express";
import { NODE_ENV } from "../config/config.service";

interface IError extends Error {
    statusCode?: number,
    code?: number,
}

// Errors that mean "the database or cache cannot be reached right now" (network down, hotspot
// dropped), as opposed to a bug: the cashier gets a clear, retryable 503.
const UNREACHABLE = new Set(["MongoServerSelectionError", "MongooseServerSelectionError", "MongoNetworkError", "MongoNetworkTimeoutError", "MongoNotConnectedError", "ClientOfflineError", "ConnectionTimeoutError", "SocketClosedUnexpectedlyError"]);
const isUnreachable = (error: IError): boolean =>
    UNREACHABLE.has(error.name) || /buffering timed out|ECONNREFUSED|ENOTFOUND|ETIMEDOUT/.test(error.message ?? "");

export const globalErrorHandler = (error: IError, _req: Request, res: Response, _next: NextFunction) => {
    if (!error.statusCode && isUnreachable(error)) {
        return res.status(503).json({ message: "Cannot reach the database right now. Check the internet connection and try again; nothing was saved." });
    }
    // A MongoDB duplicate-key error (e.g. a barcode that already belongs to another product)
    // is a conflict the user can fix, not a server failure.
    const isDuplicateKey = error.code === 11000;
    const status = error.statusCode || (isDuplicateKey ? 409 : 500);
    const isProduction = NODE_ENV === "production";

    // In production a server-side failure (5xx) never exposes internal details (driver messages,
    // causes, stack); the client only needs to know it failed. 4xx messages are meant for the user.
    const hideDetails = isProduction && status >= 500;

    return res.status(status).json({
        message: isDuplicateKey
            ? "A record with the same unique value (e.g. barcode) already exists"
            : (hideDetails ? "Internal server error" : (error.message || "Internal server error")),
        ...(hideDetails ? {} : { cause: error.cause }),
        ...(isProduction ? {} : { stack: error.stack, error }),
    });

};
