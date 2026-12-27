import { z } from "zod";
import { generalValidationFields } from "../../common/validation";

const fixedProductBody = {
    name: z.string({ error: "Fixed product name is required" }).min(2).max(100),
    price: generalValidationFields.money,
};

export const createFixedProduct = {
    body: z.strictObject(fixedProductBody)
};

export const updateFixedProduct = {
    params: z.strictObject({
        id: generalValidationFields.id
    }),
    body: z.strictObject({
        name: fixedProductBody.name.optional(),
        price: fixedProductBody.price.optional(),
        isActive: z.boolean().optional(),
    })
};

export const fixedProductId = {
    params: z.strictObject({
        id: generalValidationFields.id
    })
};

export const listFixedProducts = {
    query: z.strictObject({
        search: z.string().optional(),
        page: z.coerce.number().min(1).optional(),
        limit: z.coerce.number().min(1).max(100).optional(),
    })
};
