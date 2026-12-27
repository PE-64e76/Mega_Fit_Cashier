import { z } from "zod";
import { createProduct, listProducts, updateProduct } from "./product.validation";

export type CreateProductDTO = z.infer<typeof createProduct.body>;
export type UpdateProductDTO = z.infer<typeof updateProduct.body>;
export type ListProductsQueryDTO = z.infer<typeof listProducts.query>;
