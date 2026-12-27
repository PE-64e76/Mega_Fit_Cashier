import type { Request, Response } from "express";
import { Router } from "express";
import fixedProductService from "./fixedProduct.service";
import { successResponse } from "../../common/response";
import * as validators from "./fixedProduct.validation";
import { authentication, validation } from "../../middleware";

const router = Router();

router.use(authentication());

router.post("/",
    validation(validators.createFixedProduct),
    async (req: Request, res: Response) => {
        const data = await fixedProductService.create(req.body);
        return successResponse({ res, status: 201, data });
    });

router.get("/",
    validation(validators.listFixedProducts),
    async (req: Request, res: Response) => {
        const { data, pagination } = await fixedProductService.list(req.query as any);
        return successResponse({ res, data: { fixedProducts: data, pagination } });
    });

router.get("/:id",
    validation(validators.fixedProductId),
    async (req: Request, res: Response) => {
        const data = await fixedProductService.getById(req.params.id as string);
        return successResponse({ res, data });
    });

router.put("/:id",
    validation(validators.updateFixedProduct),
    async (req: Request, res: Response) => {
        const data = await fixedProductService.update(req.params.id as string, req.body);
        return successResponse({ res, data });
    });

router.delete("/:id",
    validation(validators.fixedProductId),
    async (req: Request, res: Response) => {
        const data = await fixedProductService.delete(req.params.id as string);
        return successResponse({ res, data });
    });

export default router;
