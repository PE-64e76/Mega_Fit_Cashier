import { model, Model, models, Schema } from "mongoose";
import { IFixedProduct } from "../../common/interfaces";

const fixedProductSchema = new Schema<IFixedProduct>({
    name: {
        type: String,
        required: [true, "Fixed product name is required"],
        trim: true,
        minLength: [2, "Fixed product name must be at least 2 characters"],
    },
    price: {
        type: Number,
        required: [true, "Price is required"],
        min: [0, "Price must be positive"],
    },
    isActive: {
        type: Boolean,
        default: true,
    },
}, {
    timestamps: true,
    strict: true,
    strictQuery: true,
    collection: "FixedProducts",
});

fixedProductSchema.index({ name: "text" });

export const FixedProductModel: Model<IFixedProduct> = models.FixedProduct || model<IFixedProduct>("FixedProduct", fixedProductSchema);
