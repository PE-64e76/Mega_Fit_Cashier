import { model, Model, models, Schema } from "mongoose";
import { ISale, ISaleItem } from "../../common/interfaces";
import { PaymentTypeEnum, SaleStatusEnum } from "../../common/enum";
import { DEFAULT_PACKAGING_UNIT, DEFAULT_PIECE_UNIT } from "../../common/utils/packaging";

const saleItemSchema = new Schema<ISaleItem>({
    productId: {
        type: Schema.Types.ObjectId,
        refPath: "items.itemSource",
        required: true,
    },
    productName: {
        type: String,
        required: true,
    },
    barcode: {
        type: String,
    },
    itemSource: {
        type: String,
        enum: ["Product", "FixedProduct"],
        default: "Product",
    },
    unit: {
        type: String,
        enum: ["box", "piece"],
        default: "box",
    },
    boxPrice: {
        type: Number,
        required: true,
    },
    piecesPerBox: {
        type: Number,
    },
    packagingUnit: {
        type: String,
        default: DEFAULT_PACKAGING_UNIT,
    },
    pieceUnit: {
        type: String,
        default: DEFAULT_PIECE_UNIT,
    },
    quantity: {
        type: Number,
        required: true,
        min: [1, "Quantity must be at least 1"],
    },
    price: {
        type: Number,
        required: true,
        min: [0, "Price must be positive"],
    },
    total: {
        type: Number,
        required: true,
    },
}, { _id: false });

const saleSchema = new Schema<ISale>({
    invoiceNumber: {
        type: String,
        unique: true,
    },
    items: {
        type: [saleItemSchema],
        required: true,
        validate: {
            validator: (items: ISaleItem[]) => items && items.length > 0,
            message: "Invoice must have at least one item",
        },
    },
    subtotal: {
        type: Number,
        required: true,
        min: [0, "Subtotal must be positive"],
    },
    discount: {
        type: Number,
        default: 0,
        min: [0, "Discount must be positive"],
    },
    total: {
        type: Number,
        required: true,
        min: [0, "Total must be positive"],
    },
    cashierId: {
        type: Schema.Types.ObjectId,
        ref: "User",
        required: true,
    },
    paymentType: {
        type: String,
        enum: PaymentTypeEnum,
        default: PaymentTypeEnum.Cash,
        required: true,
    },
    status: {
        type: String,
        enum: SaleStatusEnum,
        default: SaleStatusEnum.Completed,
    },
    // Client-generated key for one checkout attempt. A retry after a network failure carries the
    // same key, so it can never create a second invoice (see SaleService.create).
    requestId: {
        type: String,
        trim: true,
        maxLength: 64,
    },
    notes: {
        type: String,
        default: "",
    },
    cancelledBy: {
        type: Schema.Types.ObjectId,
        ref: "User",
    },
    cancelledAt: {
        type: Date,
    },
}, {
    timestamps: true,
    strict: true,
    strictQuery: true,
    collection: "Sales",
});

// Generate a unique invoice number before saving: INV-YYYYMMDD-XXXX
saleSchema.pre("save", async function (this) {
    if (!this.isNew || this.invoiceNumber) {
        return;
    }

    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, "0");
    const day = String(today.getDate()).padStart(2, "0");
    const dateStr = `${year}${month}${day}`;

    const lastInvoice = await SaleModel
        .findOne({ invoiceNumber: new RegExp(`^INV-${dateStr}`) })
        .sort({ invoiceNumber: -1 });

    let sequence = 1;
    if (lastInvoice) {
        const lastSequence = parseInt(lastInvoice.invoiceNumber.split("-")[2] as string, 10);
        sequence = lastSequence + 1;
    }

    this.invoiceNumber = `INV-${dateStr}-${String(sequence).padStart(4, "0")}`;
});

saleSchema.index({ requestId: 1 }, { unique: true, sparse: true });
saleSchema.index({ createdAt: -1 });
// No separate { status } index (the compound one below already serves status-only filters) and
// none on cashierId (nothing filters by it): every extra index is another write on each sale.
// Reports and the invoice list filter on status and a createdAt range.
saleSchema.index({ status: 1, createdAt: -1 });

export const SaleModel: Model<ISale> = models.Sale || model<ISale>("Sale", saleSchema);
