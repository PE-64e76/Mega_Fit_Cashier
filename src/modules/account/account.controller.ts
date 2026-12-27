import type { Request, Response } from "express";
import { Router } from "express";
import accountService from "./account.service";
import { successResponse } from "../../common/response";
import { RoleEnum } from "../../common/enum";
import * as validators from "./account.validation";
import { authentication, authorization, validation } from "../../middleware";

const router = Router();

// Every route here is Admin-only, enforced on the server.
router.use(authentication(), authorization(RoleEnum.Admin));

router.get("/",
    async (_req: Request, res: Response) => {
        const data = await accountService.list();
        return successResponse({ res, data: { accounts: data } });
    });

router.patch("/:id",
    validation(validators.updateAccount),
    async (req: Request, res: Response) => {
        const data = await accountService.update(req.params.id as string, req.body);
        return successResponse({ res, data });
    });

router.post("/:id/password-reset",
    validation(validators.accountById),
    async (req: Request, res: Response) => {
        await accountService.sendPasswordReset(req.params.id as string);
        return successResponse({ res, status: 201, message: "Reset code sent to the account's email" });
    });

router.delete("/:id",
    validation(validators.accountById),
    async (req: Request, res: Response) => {
        await accountService.remove(req.params.id as string);
        return successResponse({ res });
    });

export default router;
