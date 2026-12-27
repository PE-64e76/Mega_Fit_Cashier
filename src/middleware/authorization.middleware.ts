import type { NextFunction, Request, Response } from "express";
import { RoleEnum } from "../common/enum";
import { ForbiddenException } from "../common/exceptions";

// Must run after authentication(), which attaches req.user. The check is done here, on the
// server, so hiding a menu entry in the frontend is never the only protection.
export const authorization = (...allowedRoles: RoleEnum[]) => {
    return (req: Request, _res: Response, next: NextFunction) => {
        if (!allowedRoles.includes(req.user.role)) {
            throw new ForbiddenException("You are not allowed to access this resource");
        }
        next();
    };
};
