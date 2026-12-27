import { z } from "zod";
import { generalValidationFields } from "../../common/validation";
import { DEFAULT_PACKAGING_UNIT, DEFAULT_PIECE_UNIT, normalizeUnitLabelInput } from "../../common/utils/packaging";

// A blank label becomes the default; a missing one stays undefined here and the service
// applies the default when it saves (see ProductService.create / update).
const unitLabel = (fallback: string) =>
    z.preprocess(normalizeUnitLabelInput(fallback), z.string().trim().min(1).max(30)).optional();

const productBody = {
    name: z.string({ error: "Product name is required" }).min(2).max(100),
    price: generalValidationFields.money,
    purchasePrice: generalValidationFields.money.optional(),
    // For a product that is also sold in pieces, this is the TOTAL number of individual
    // pieces in stock (e.g. 5 cartons of 24 = 120), not the box count. See IProduct.
    quantity: generalValidationFields.stockQuantity.default(0),
    barcode: z.string().trim().min(1).max(50).optional(),
    category: z.string().trim().max(50).optional(),
    // Set only for products that are sold both as a full box and as individual pieces.
    piecesPerBox: z.number().int().min(1).max(1000).optional(),
};

export const createProduct = {
    body: z.strictObject({
        ...productBody,
        // Free-text unit names; fall back to the defaults wherever left empty.
        packagingUnit: unitLabel(DEFAULT_PACKAGING_UNIT),
        pieceUnit: unitLabel(DEFAULT_PIECE_UNIT),
    })
};

export const updateProduct = {
    params: z.strictObject({
        id: generalValidationFields.id
    }),
    body: z.strictObject({
        name: productBody.name.optional(),
        price: productBody.price.optional(),
        purchasePrice: productBody.purchasePrice,
        // No default here: an edit that leaves quantity out must keep the current stock, not reset it to 0.
        quantity: generalValidationFields.stockQuantity.optional(),
        barcode: productBody.barcode,
        category: productBody.category,
        piecesPerBox: productBody.piecesPerBox,
        packagingUnit: unitLabel(DEFAULT_PACKAGING_UNIT),
        pieceUnit: unitLabel(DEFAULT_PIECE_UNIT),
        isActive: z.boolean().optional(),
    })
};

export const productId = {
    params: z.strictObject({
        id: generalValidationFields.id
    })
};

export const productByBarcode = {
    params: z.strictObject({
        barcode: z.string({ error: "Barcode is required" })
    })
};

export const listProducts = {
    query: z.strictObject({
        search: z.string().optional(),
        category: z.string().optional(),
        page: z.coerce.number().min(1).optional(),
        limit: z.coerce.number().min(1).max(100).optional(),
    })
};
