export interface IProduct {
    name: string;
    // Selling price of one whole/sealed unit (a box, carton, container, ...).
    price: number;
    // Optional cost of one whole/sealed unit. Informational only: no report uses it.
    purchasePrice?: number;
    // The single source of truth for stock. For a normal product (no piecesPerBox) this is
    // a count of units, exactly as entered. For a product that is also sold in individual
    // pieces, this is the TOTAL number of individual pieces in stock (e.g. 5 cartons of 24
    // bottles = 120) — the box/piece breakdown shown to the user is always derived from
    // this one number.
    quantity: number;
    barcode?: string;
    // Free-text group (e.g. "Water", "Protein"). No fixed list: categories are whatever
    // the staff type, and the list of existing ones is derived from the products.
    category?: string;
    isActive: boolean;

    // Optional: lets the cashier sell individual pieces instead of only a full box.
    piecesPerBox?: number;

    // What to call the whole/sealed unit (e.g. "كرتونة", "علبة", "عبوة") and the individual
    // unit (e.g. "زجاجة", "قطعة", "مغرفة"). Free text, not a fixed list — they fall back to
    // the defaults in common/utils/packaging.ts wherever they are displayed or used if empty.
    packagingUnit?: string;
    pieceUnit?: string;

    createdAt: Date;
    updatedAt: Date;
}
