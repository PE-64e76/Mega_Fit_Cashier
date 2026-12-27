import { ISaleItem } from "../../common/interfaces";
import { roundMoney } from "../../common/utils/packaging";

// First moment of the month that contains `dateString` ("YYYY-MM-DD") up to, but NOT including, the first
// moment of the next month. Built with the local-time Date constructor like toLocalDayRange, so the month
// follows the server's timezone (Africa/Cairo) including its daylight-saving change, and December rolls
// over into January of the next year.
export function toLocalMonthRange(dateString: string): { start: Date; endExclusive: Date; month: string; } {
    const [year, month] = dateString.split("-").map(Number) as [number, number];
    return {
        start: new Date(year, month - 1, 1, 0, 0, 0, 0),
        endExclusive: new Date(year, month, 1, 0, 0, 0, 0),
        month: `${year}-${String(month).padStart(2, "0")}`,
    };
}

// What the catalog knows about a product's cost. purchasePrice is the cost of one whole unit (box),
// the same unit as the selling price.
export interface ProfitCost { purchasePrice?: number; piecesPerBox?: number; }

export interface ProfitSale { subtotal: number; total: number; items: ISaleItem[]; }

export interface MonthlyProfitResult {
    totalProfit: number;
    // Lines with a known purchase price vs lines left out because the cost is unknown
    // (fixed products have no cost, products without a purchase price, products deleted since).
    costedLines: number;
    uncostedLines: number;
    // What the left-out lines brought in (after discount), so the owner sees how much of the month
    // the profit figure does not cover.
    uncostedRevenue: number;
}

// Profit = money actually received for the lines whose cost is known - what those units cost.
//  - Revenue of a line is its stored total scaled by the invoice's discount (total / subtotal), so an
//    invoice-level discount is shared across lines in proportion to their value and a whole invoice's
//    lines add up to the invoice total.
//  - Cost is purchasePrice per box x quantity, or purchasePrice / piecesPerBox x quantity for a piece sale.
//  - A line with unknown cost is never counted as profit (and never as zero cost): it is reported separately.
// Callers pass completed invoices only; each invoice is visited once.
export function calculateProfit(sales: ProfitSale[], costs: Map<string, ProfitCost>): MonthlyProfitResult {
    let profit = 0, uncostedRevenue = 0, costedLines = 0, uncostedLines = 0;

    for (const sale of sales) {
        const share = sale.subtotal > 0 ? sale.total / sale.subtotal : 1;
        for (const item of sale.items) {
            const revenue = item.total * share;
            const cost = item.itemSource === "FixedProduct" ? undefined : costs.get(item.productId.toString());
            const piecesPerBox = item.piecesPerBox ?? cost?.piecesPerBox;
            const perUnit = cost?.purchasePrice === undefined || cost.purchasePrice === null
                ? undefined
                : item.unit === "piece"
                    ? (piecesPerBox ? cost.purchasePrice / piecesPerBox : undefined)
                    : cost.purchasePrice;

            if (perUnit === undefined) {
                uncostedLines += 1;
                uncostedRevenue += revenue;
                continue;
            }
            costedLines += 1;
            profit += revenue - perUnit * item.quantity;
        }
    }

    return {
        totalProfit: roundMoney(profit),
        costedLines,
        uncostedLines,
        uncostedRevenue: roundMoney(uncostedRevenue),
    };
}
