import type { Request, Response } from "express";
import { Router } from "express";
import authService from "./auth.service";
import { successResponse } from "../../common/response";
import * as validators from "./auth.validation";
import { validation } from "../../middleware";
import { ILoginResponse } from "./auth.entity";


const router = Router();

router.post("/login",
    validation(validators.login),
    async (req: Request, res: Response): Promise<Response> => {
        const data = await authService.login(req.body);
        return successResponse<ILoginResponse>({ res, data });
    });

// Public: tells the login page whether to show "Create account". Reveals nothing else.
router.get("/setup-status",
    async (_req: Request, res: Response) => {
        const registrationOpen = await authService.isRegistrationOpen();
        return successResponse({ res, data: { registrationOpen } });
    });

router.post("/signup",
    validation(validators.signup),
    async (req: Request, res: Response) => {
        await authService.signup(req.body);
        return successResponse({ res, status: 201, message: "Account created" });
    });

router.post("/request-forget-password-code",
    validation(validators.requestForgotPasswordCode),
    async (req: Request, res: Response) => {
        await authService.requestForgotPasswordCode(req.body.email);
        return successResponse({ res, status: 201 });
    });

router.patch("/verify-forget-password-code",
    validation(validators.verifyForgotPasswordCode),
    async (req: Request, res: Response) => {
        await authService.verifyForgotPasswordCode(req.body.email, req.body.otp);
        return successResponse({ res, status: 200 });
    });

router.patch("/reset-forget-password-code",
    validation(validators.resetForgotPasswordCode),
    async (req: Request, res: Response) => {
        await authService.resetForgotPasswordCode(req.body);
        return successResponse({ res, status: 200 });
    });



export default router;
