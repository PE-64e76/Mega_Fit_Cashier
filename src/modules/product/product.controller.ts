import type { Request, Response } from "express";
import { Router } from "express";
import productService from "./product.service";
import { successResponse } from "../../common/response";
import * as validators from "./product.validation";
import { authentication, validation } from "../../middleware";

const router = Router();

router.use(authentication());

router.post("/",
    validation(validators.createProduct),
    async (req: Request, res: Response) => {
        const data = await productService.create(req.body);
        return successResponse({ res, status: 201, data });
    });

router.get("/",
    validation(validators.listProducts),
    async (req: Request, res: Response) => {
        const { data, pagination } = await productService.list(req.query as any);
        return successResponse({ res, data: { products: data, pagination } });
    });

router.get("/categories",
    async (_req: Request, res: Response) => {
        const data = await productService.listCategories();
        return successResponse({ res, data: { categories: data } });
    });

router.get("/barcode/:barcode",
    validation(validators.productByBarcode),
    async (req: Request, res: Response) => {
        const data = await productService.getByBarcode(req.params.barcode as string);
        return successResponse({ res, data });
    });

router.get("/:id",
    validation(validators.productId),
    async (req: Request, res: Response) => {
        const data = await productService.getById(req.params.id as string);
        return successResponse({ res, data });
    });

router.put("/:id",
    validation(validators.updateProduct),
    async (req: Request, res: Response) => {
        const data = await productService.update(req.params.id as string, req.body);
        return successResponse({ res, data });
    });

router.delete("/:id",
    validation(validators.productId),
    async (req: Request, res: Response) => {
        const data = await productService.delete(req.params.id as string);
        return successResponse({ res, data });
    });

export default router;
