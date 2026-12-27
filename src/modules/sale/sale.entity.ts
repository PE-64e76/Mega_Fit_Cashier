export interface IDailyReport {
    date: Date;
    totalSales: number;
    completedSales: number;
    cancelledSales: number;
    totalRevenue: number;
    totalDiscount: number;
    totalItems: number;
    averageSale: number;
    paymentSummary: {
        cash: { count: number; total: number; };
        visa: { count: number; total: number; };
        ewallet: { count: number; total: number; };
    };
}

export interface IDailyProductSummaryItem {
    productId: string;
    name: string;
    // Total sold, in pieces when this product is split (piecesPerBox set), plain unit
    // count otherwise — the same single-source-of-truth convention used for stock (see
    // IProduct). Box sales and piece sales of the same product are combined into this one
    // number rather than kept as separate rows.
    quantitySold: number;
    piecesPerBox?: number;
    // What the whole/sealed unit and the individual unit are called; they fall back to the
    // defaults when displayed if they weren't set on the underlying sale items.
    packagingUnit?: string;
    pieceUnit?: string;
    // Derived from quantitySold, only present when piecesPerBox is set: how many full
    // boxes' worth were sold, and any leftover loose pieces beyond that.
    boxesSold?: number;
    remainderPiecesSold?: number;
    revenue: number;
}

export interface IDailyFixedProductSummaryItem {
    fixedProductId: string;
    name: string;
    quantitySold: number;
    revenue: number;
}

// A same-day, per-product breakdown of everything sold, built by aggregating that day's
// completed sales — never a separately-tracked counter, so a cancelled sale (or one that
// gets cancelled later) is automatically left out with no manual adjustment needed.
export interface IDailyProductSummary {
    date: Date;
    products: IDailyProductSummaryItem[];
    fixedProducts: IDailyFixedProductSummaryItem[];
}

export interface IMonthlyProfit {
    // "YYYY-MM" of the month that contains the requested date.
    month: string;
    totalProfit: number;
    completedSales: number;
    // Lines left out of totalProfit because their purchase price is unknown, and what they brought in.
    uncostedLines: number;
    uncostedRevenue: number;
}
