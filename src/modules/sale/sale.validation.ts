import { z } from "zod";
import { generalValidationFields } from "../../common/validation";
import { PaymentTypeEnum, SaleStatusEnum } from "../../common/enum";

export const createSale = {
    body: z.strictObject({
        items: z.array(z.strictObject({
            productId: generalValidationFields.id,
            quantity: z.number({ error: "Quantity is required" }).int().min(1),
            source: z.enum(["product", "fixedProduct"]).default("product"),
            unit: z.enum(["box", "piece"]).default("box"),
        })).min(1, { error: "Sale must have at least one item" }),
        discount: generalValidationFields.money.default(0),
        paymentType: z.enum(PaymentTypeEnum).default(PaymentTypeEnum.Cash),
        notes: z.string().max(500).optional(),
        // Same key on a retry of the same checkout = the same invoice, never a duplicate.
        requestId: z.string().regex(/^[A-Za-z0-9-]{8,64}$/).optional(),
    })
};

export const saleId = {
    params: z.strictObject({
        id: generalValidationFields.id
    })
};

export const listSales = {
    query: z.strictObject({
        status: z.enum(SaleStatusEnum).optional(),
        startDate: z.iso.date().optional(),
        endDate: z.iso.date().optional(),
        invoiceNumber: z.string().optional(),
        page: z.coerce.number().min(1).optional(),
        limit: z.coerce.number().min(1).max(100).optional(),
    })
};

export const dailyReport = {
    query: z.strictObject({
        date: z.iso.date().optional(),
    })
};
