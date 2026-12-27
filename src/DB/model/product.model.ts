import { model, Model, models, Schema } from "mongoose";
import { IProduct } from "../../common/interfaces";
import { DEFAULT_PACKAGING_UNIT, DEFAULT_PIECE_UNIT, pricePerPiece } from "../../common/utils/packaging";

const productSchema = new Schema<IProduct>({
    name: {
        type: String,
        required: [true, "Product name is required"],
        trim: true,
        minLength: [2, "Product name must be at least 2 characters"],
    },
    price: {
        type: Number,
        required: [true, "Price is required"],
        min: [0, "Price must be positive"],
    },
    purchasePrice: {
        type: Number,
        min: [0, "Purchase price must be positive"],
    },
    // Total pieces in stock when piecesPerBox is set, plain unit count otherwise.
    // See IProduct for the full explanation.
    quantity: {
        type: Number,
        required: [true, "Quantity is required"],
        min: [0, "Quantity must be zero or more"],
        validate: { validator: Number.isInteger, message: "Quantity must be a whole number" },
        default: 0,
    },
    barcode: {
        type: String,
        trim: true,
    },
    category: {
        type: String,
        trim: true,
        maxLength: [50, "Category must be under 50 characters"],
    },
    isActive: {
        type: Boolean,
        default: true,
    },
    piecesPerBox: {
        type: Number,
        min: [1, "Pieces per box must be at least 1"],
    },
    packagingUnit: {
        type: String,
        trim: true,
        default: DEFAULT_PACKAGING_UNIT,
        maxLength: [30, "Packaging unit must be under 30 characters"],
    },
    pieceUnit: {
        type: String,
        trim: true,
        default: DEFAULT_PIECE_UNIT,
        maxLength: [30, "Piece unit must be under 30 characters"],
    },
}, {
    timestamps: true,
    strict: true,
    strictQuery: true,
    collection: "Products",
    toObject: { virtuals: true },
    toJSON: { virtuals: true },
});

// Barcode is optional (not every product has one), but when present it must be unique.
// A sparse index skips documents where the field is missing, so multiple products
// without a barcode can coexist.
productSchema.index({ barcode: 1 }, { unique: true, sparse: true });
productSchema.index({ name: "text" });
// The list screen filters on isActive and sorts by lowest stock first.
productSchema.index({ isActive: 1, quantity: 1 });

// Price of a single piece, always derived from the box price so it can never go stale.
// Rounded to cents only (see pricePerPiece), e.g. 100/3 = 33.33.
productSchema.virtual("pricePerPiece").get(function (this: IProduct) {
    if (!this.piecesPerBox) { return undefined; }
    return pricePerPiece(this.price, this.piecesPerBox);
});

// How `quantity` (total pieces) breaks down into full sealed boxes + remaining loose pieces.
// e.g. 15 pieces with piecesPerBox=3 -> 5 full boxes + 0 loose; sell 1 piece -> 14 -> 4 + 2.
productSchema.virtual("boxCount").get(function (this: IProduct) {
    if (!this.piecesPerBox) { return undefined; }
    return Math.floor(this.quantity / this.piecesPerBox);
});
productSchema.virtual("remainderPieces").get(function (this: IProduct) {
    if (!this.piecesPerBox) { return undefined; }
    return this.quantity % this.piecesPerBox;
});

export const ProductModel: Model<IProduct> = models.Product || model<IProduct>("Product", productSchema);
