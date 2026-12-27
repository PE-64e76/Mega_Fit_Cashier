import { z } from "zod";
import { createFixedProduct, listFixedProducts, updateFixedProduct } from "./fixedProduct.validation";

export type CreateFixedProductDTO = z.infer<typeof createFixedProduct.body>;
export type UpdateFixedProductDTO = z.infer<typeof updateFixedProduct.body>;
export type ListFixedProductsQueryDTO = z.infer<typeof listFixedProducts.query>;
