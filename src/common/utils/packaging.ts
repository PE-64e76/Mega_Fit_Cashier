// Shared "unit label" and quantity math for products: free-text labels for the whole/sealed
// unit (e.g. "كرتونة") and the individual unit (e.g. "زجاجة"), each falling back to a generic
// default wherever unset or blank, plus the box/piece arithmetic used by the sale flow.
export const DEFAULT_PACKAGING_UNIT = "علبة";
export const DEFAULT_PIECE_UNIT = "قطعة";

export type SaleUnit = "box" | "piece";

function normalizeLabel(value: string | null | undefined, fallback: string): string {
    if (value === undefined || value === null) {
        return fallback;
    }
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : fallback;
}

export function normalizePackagingUnit(value?: string | null): string {
    return normalizeLabel(value, DEFAULT_PACKAGING_UNIT);
}

export function normalizePieceUnit(value?: string | null): string {
    return normalizeLabel(value, DEFAULT_PIECE_UNIT);
}

// zod `preprocess` variant: only strings get trimmed/defaulted, everything else
// (including `undefined`, which the individual schemas handle themselves) passes through
// untouched so the surrounding zod validators still produce their normal error messages.
export function normalizeUnitLabelInput(fallback: string) {
    return (value: unknown): unknown => {
        if (typeof value !== "string") {
            return value;
        }
        const trimmed = value.trim();
        return trimmed === "" ? fallback : trimmed;
    };
}

// A product's `quantity` is always stored in pieces when piecesPerBox is set (see IProduct),
// so selling/restoring either a box or a piece is just a stock delta in that same unit —
// no separate "open a box" bookkeeping is needed.
export function quantityToPieces(quantity: number, unit: SaleUnit, piecesPerBox?: number): number {
    if (!piecesPerBox || piecesPerBox <= 1 || quantity <= 0) {
        return quantity;
    }

    return unit === "box" ? quantity * piecesPerBox : quantity;
}

// Money rule (the frontend mirrors this in cartHelpers.ts):
//  * Unit prices are NEVER rounded: a piece costs boxPrice / piecesPerBox at full precision
//    (100 / 3 = 33.333...). The 2-decimal figure on screen is only a display format.
//  * Every amount recorded on an invoice (line total, invoice total) is a whole EGP: the exact
//    value rounded to the nearest integer, halves up (33.5 -> 34).
//  * Lines of the SAME product are rounded cumulatively (see createWholeTotalAllocator), so
//    1+1+1 pieces, one 3-piece line and one whole box of a 100 / 3 product all total exactly 100.
export function roundMoney(value: number): number {
    return Math.round((value + Number.EPSILON) * 100) / 100;
}

// The 1e-9 nudge keeps float noise (e.g. 100.49999999999999 from 10.05 x 10) from rounding down.
export function roundWhole(value: number): number {
    return Math.round(value + 1e-9);
}

export function pricePerPiece(boxPrice: number, piecesPerBox: number): number {
    return boxPrice / piecesPerBox;
}

// Exact (unrounded) value of one sale line.
export function exactLineValue(quantity: number, unit: SaleUnit, boxPrice: number, piecesPerBox?: number): number {
    if (!piecesPerBox || piecesPerBox <= 1 || unit === "box") {
        return quantity * boxPrice;
    }

    const fullBoxes = Math.floor(quantity / piecesPerBox);
    const remainderPieces = quantity % piecesPerBox;

    return fullBoxes * boxPrice + (remainderPieces * boxPrice) / piecesPerBox;
}

// Whole-EGP total of a single line on its own.
export function lineTotalForSaleItem(quantity: number, unit: SaleUnit, boxPrice: number, piecesPerBox?: number): number {
    return roundWhole(exactLineValue(quantity, unit, boxPrice, piecesPerBox));
}

// Lines of the same item (key) share one running exact total; each line gets
// round(running exact) - (whole amounts already given), so the lines always add up to the
// rounded total of the item as a whole instead of drifting by one EGP per line.
export function createWholeTotalAllocator() {
    const running = new Map<string, { exact: number; rounded: number; }>();
    return (key: string, exactLine: number): number => {
        const state = running.get(key) ?? { exact: 0, rounded: 0 };
        state.exact += exactLine;
        const total = roundWhole(state.exact) - state.rounded;
        state.rounded += total;
        running.set(key, state);
        return total;
    };
}
