import { Types } from "mongoose";
import { PaymentTypeEnum, SaleStatusEnum } from "../enum";

export interface ISaleItem {
    productId: Types.ObjectId;
    productName: string;
    barcode?: string;
    quantity: number;
    price: number;
    total: number;
    // Which collection this item was sold from: a stocked product, or a fixed product
    // (no stock).
    itemSource: "Product" | "FixedProduct";
    // Whether `quantity` here counts full boxes or individual pieces.
    unit: "box" | "piece";
    // Snapshot of the product's box price and piece count at sale time. Kept so a
    // cancelled sale can be restored accurately even if the product's price changed since.
    boxPrice: number;
    piecesPerBox?: number;
    // What the whole/sealed unit and the individual unit were called at sale time, so an
    // invoice keeps showing the right words even if the product's labels change later.
    packagingUnit?: string;
    pieceUnit?: string;
}

export interface ISale {
    invoiceNumber: string;
    items: ISaleItem[];
    subtotal: number;
    discount: number;
    total: number;
    cashierId: Types.ObjectId;
    paymentType: PaymentTypeEnum;
    status: SaleStatusEnum;
    notes?: string;
    requestId?: string;
    cancelledBy?: Types.ObjectId;
    cancelledAt?: Date;

    createdAt: Date;
    updatedAt: Date;
}
