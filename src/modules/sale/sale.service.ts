import { ClientSession, connection, QueryFilter, Types } from "mongoose";
import { BadRequestException, ConflictException, NotFoundException } from "../../common/exceptions";
import { ISale, ISaleItem } from "../../common/interfaces";
import { PaymentTypeEnum, SaleStatusEnum } from "../../common/enum";
import { ProductRepository } from "../../DB/repository/product.repository";
import { FixedProductRepository } from "../../DB/repository/fixedProduct.repository";
import { SaleRepository } from "../../DB/repository/sale.repository";
import { CreateSaleDTO, DailyReportQueryDTO, ListSalesQueryDTO } from "./sale.dto";
import { IPagination } from "../product/product.entity";
import { IDailyProductSummary, IDailyProductSummaryItem, IDailyReport, IDailyFixedProductSummaryItem, IMonthlyProfit } from "./sale.entity";
import { calculateProfit, ProfitCost, toLocalMonthRange } from "./sale.profit";
import {
    applyCurrentNamesToSale,
    applyCurrentNamesToSales,
    buildItemDisplayLookup,
    resolveItemCatalogEntry,
    resolveItemDisplayName,
    saleItemGroupKey,
} from "./saleItemName.resolver";
import {
    DEFAULT_PACKAGING_UNIT,
    DEFAULT_PIECE_UNIT,
    createWholeTotalAllocator,
    exactLineValue,
    pricePerPiece,
    roundMoney,
    roundWhole,
    quantityToPieces,
} from "../../common/utils/packaging";
import { escapeRegex } from "../../common/utils";

// A product's `quantity` is always stored in pieces when piecesPerBox is set (see IProduct),
// so selling/restoring either a box or a piece is just a stock delta in that same unit.
export function stockDelta(unit: "box" | "piece", count: number, piecesPerBox?: number): number {
    return quantityToPieces(count, unit, piecesPerBox);
}

// Report and invoice-list days are the business's local days. config.service sets the
// process timezone (Africa/Cairo by default), and the local-time Date constructor below
// follows that zone's real UTC offset for the given date — including daylight saving, which
// a fixed "+02:00" offset got wrong for half of the year.
export function toLocalDayRange(dateString: string): { start: Date; end: Date; } {
    const [year, month, day] = dateString.split("-").map(Number) as [number, number, number];
    return {
        start: new Date(year, month - 1, day, 0, 0, 0, 0),
        end: new Date(year, month - 1, day, 23, 59, 59, 999),
    };
}

function formatLocalDate(date: Date): string {
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${date.getFullYear()}-${month}-${day}`;
}

const saleOptionsPopulate = [
    { path: "cashierId", select: "firstName lastName" },
    { path: "cancelledBy", select: "firstName lastName" },
];

class SaleService {
    private readonly saleRepository: SaleRepository;
    private readonly productRepository: ProductRepository;
    private readonly fixedProductRepository: FixedProductRepository;
    constructor() {
        this.saleRepository = new SaleRepository();
        this.productRepository = new ProductRepository();
        this.fixedProductRepository = new FixedProductRepository();
    }

    private get itemRepositories() {
        return { productRepository: this.productRepository, fixedProductRepository: this.fixedProductRepository };
    }

    // Adds stock back for each product. Always called inside the cancel transaction.
    private async adjustStock(deltas: Map<string, number>, session: ClientSession): Promise<void> {
        for (const [id, delta] of deltas) {
            await this.productRepository.updateOne({
                filter: { _id: new Types.ObjectId(id) },
                data: { $inc: { quantity: delta } },
                options: { session },
            });
        }
    }

    async create({ items, discount, paymentType, notes, requestId }: CreateSaleDTO, cashierId: Types.ObjectId): Promise<ISale> {
        // A retried checkout (same requestId) returns the invoice that was already saved.
        const alreadySaved = async () => requestId ? await this.saleRepository.findOne({ filter: { requestId } }) : null;
        const previous = await alreadySaved();
        if (previous) {
            return previous;
        }

        // Fetch every referenced product / fixed product in one query each (not one per cart
        // line), then look them up in memory.
        const productIds = items.filter((item) => item.source === "product").map((item) => item.productId);
        const fixedProductIds = items.filter((item) => item.source === "fixedProduct").map((item) => item.productId);
        const [products, fixedProducts] = await Promise.all([
            productIds.length ? this.productRepository.find({ filter: { _id: { $in: productIds } } }) : Promise.resolve([]),
            fixedProductIds.length ? this.fixedProductRepository.find({ filter: { _id: { $in: fixedProductIds } } }) : Promise.resolve([]),
        ]);
        const productById = new Map<string, any>(products.map((p) => [p._id.toString(), p]));
        const fixedProductById = new Map<string, any>(fixedProducts.map((p) => [p._id.toString(), p]));

        const saleItems: ISaleItem[] = [];
        const allocateTotal = createWholeTotalAllocator();
        let subtotal = 0;
        const requestedPiecesByProduct = new Map<string, { name: string; pieces: number; }>();

        for (const item of items) {
            // A fixed product (coffee, tea, a shake, ...) has no stock to check or
            // decrement — it's just a name and a price.
            if (item.source === "fixedProduct") {
                const fixedProduct = fixedProductById.get(item.productId);
                if (!fixedProduct) {
                    throw new NotFoundException(`Fixed product not found: ${item.productId}`);
                }
                if (!fixedProduct.isActive) {
                    throw new BadRequestException(`Fixed product is not active: ${fixedProduct.name}`);
                }

                const total = allocateTotal(`fixed:${item.productId}`, fixedProduct.price * item.quantity);
                subtotal += total;

                saleItems.push({
                    productId: fixedProduct._id,
                    productName: fixedProduct.name,
                    quantity: item.quantity,
                    price: fixedProduct.price,
                    total,
                    itemSource: "FixedProduct",
                    unit: "box",
                    boxPrice: fixedProduct.price,
                });
                continue;
            }

            const product = productById.get(item.productId);
            if (!product) {
                throw new NotFoundException(`Product not found: ${item.productId}`);
            }
            if (!product.isActive) {
                throw new BadRequestException(`Product is not active: ${product.name}`);
            }
            if (item.unit === "piece" && !product.piecesPerBox) {
                throw new BadRequestException(`This product is not sold by pieces: ${product.name}`);
            }

            const key = product._id.toString();
            const existing = requestedPiecesByProduct.get(key);
            const pieces = quantityToPieces(item.quantity, item.unit, product.piecesPerBox);
            requestedPiecesByProduct.set(key, { name: product.name, pieces: (existing?.pieces ?? 0) + pieces });

            const unitPrice = item.unit === "piece"
                ? pricePerPiece(product.price, product.piecesPerBox as number)
                : product.price;

            const total = allocateTotal(`product:${key}`, exactLineValue(item.quantity, item.unit, product.price, product.piecesPerBox));
            subtotal += total;

            saleItems.push({
                productId: product._id,
                productName: product.name,
                barcode: product.barcode,
                quantity: item.quantity,
                price: unitPrice,
                total,
                itemSource: "Product",
                unit: item.unit,
                boxPrice: product.price,
                piecesPerBox: product.piecesPerBox,
                packagingUnit: product.packagingUnit || DEFAULT_PACKAGING_UNIT,
                pieceUnit: product.pieceUnit || DEFAULT_PIECE_UNIT,
            });
        }

        const total = roundWhole(subtotal - discount);
        if (total < 0) {
            throw new BadRequestException("Discount cannot be greater than subtotal");
        }

        // Stock deductions and the invoice are ONE MongoDB transaction (this needs a replica
        // set): if any product runs short or saving the invoice fails,
        // everything is rolled back and nothing is left deducted. The decrement is conditional
        // ("only if enough is left"), so concurrent sales can never drive stock negative; a
        // transaction that loses a write race on the same product is retried by Mongoose.
        //
        // The invoice number is "last number + 1", picked just before saving, so two sales
        // saved at the same instant can pick the same one. The unique index rejects the
        // second; the whole transaction is then simply run again and picks the next number.
        for (let attempt = 1; ; attempt++) {
            try {
                return await connection.transaction(async (session) => {
                    for (const [id, { name, pieces }] of requestedPiecesByProduct) {
                        const result = await this.productRepository.updateOne({
                            filter: { _id: new Types.ObjectId(id), quantity: { $gte: pieces } },
                            data: { $inc: { quantity: -pieces } },
                            options: { session },
                        });
                        if (result.matchedCount === 0) {
                            throw new BadRequestException(`Insufficient quantity for: ${name}`);
                        }
                    }
                    return await this.saleRepository.createOne({
                        data: {
                            items: saleItems,
                            subtotal,
                            discount,
                            total,
                            cashierId,
                            paymentType,
                            notes,
                            requestId,
                            status: SaleStatusEnum.Completed,
                        },
                        options: { session },
                    });
                });
            } catch (error) {
                // Lost a race with the same checkout sent twice: its stock deduction was rolled
                // back with this transaction, so just hand back the invoice that won.
                if (requestId && (error as { code?: number; }).code === 11000) {
                    const winner = await alreadySaved();
                    if (winner) {
                        return winner;
                    }
                }
                if ((error as { code?: number; }).code !== 11000 || attempt >= 10) {
                    throw error;
                }
                await new Promise((resolve) => setTimeout(resolve, Math.random() * 25));
            }
        }
    }

    async list(query: ListSalesQueryDTO): Promise<{ data: ISale[], pagination: IPagination; }> {
        const { status, startDate, endDate, invoiceNumber, page = 1, limit = 20 } = query;

        const filter: QueryFilter<ISale> = {};
        if (status) {
            filter.status = status;
        }
        if (invoiceNumber) {
            filter.invoiceNumber = { $regex: escapeRegex(invoiceNumber.trim()), $options: "i" };
        }
        if (startDate || endDate) {
            filter.createdAt = {};
            if (startDate) {
                const { start } = toLocalDayRange(startDate);
                filter.createdAt.$gte = start;
            }
            if (endDate) {
                const { end } = toLocalDayRange(endDate);
                filter.createdAt.$lte = end;
            }
        }

        const [data, total] = await Promise.all([
            this.saleRepository.find({
                filter,
                // Read-only listing (nothing here is ever saved back), and the Sale schema has
                // no virtuals, so a lean query skips document hydration entirely.
                options: { page, limit, sort: { createdAt: -1 }, populate: saleOptionsPopulate, lean: true },
            }),
            this.saleRepository.count({ filter }),
        ]);

        return {
            data: await applyCurrentNamesToSales(data, this.itemRepositories),
            pagination: { page, limit, total, pages: Math.ceil(total / limit) },
        };
    }

    async getById(id: string): Promise<ISale> {
        const sale = await this.saleRepository.findById({
            id,
            options: { populate: saleOptionsPopulate },
        });
        if (!sale) {
            throw new NotFoundException("Sale not found");
        }
        return applyCurrentNamesToSale(sale, this.itemRepositories);
    }

    async cancel(id: string, cancelledBy: Types.ObjectId) {
        const sale = await this.saleRepository.findById({ id });
        if (!sale) {
            throw new NotFoundException("Sale not found");
        }
        if (sale.status === SaleStatusEnum.Cancelled) {
            throw new ConflictException("Sale is already cancelled");
        }

        const restore = new Map<string, number>();
        for (const item of sale.items) {
            if (item.itemSource === "FixedProduct") {
                continue; // nothing to restore
            }
            const key = item.productId.toString();
            restore.set(key, (restore.get(key) ?? 0) + stockDelta(item.unit, item.quantity, item.piecesPerBox));
        }

        // Status change and stock restoration are ONE transaction: if restoring fails, the
        // cancellation is not committed either. The status update is conditional ("only if
        // not already cancelled"), so two simultaneous cancels can't both restore stock.
        await connection.transaction(async (session) => {
            const claimed = await this.saleRepository.updateOne({
                filter: { _id: sale._id, status: { $ne: SaleStatusEnum.Cancelled } },
                data: { $set: { status: SaleStatusEnum.Cancelled, cancelledBy, cancelledAt: new Date() } },
                options: { session },
            });
            if (claimed.matchedCount === 0) {
                throw new ConflictException("Sale is already cancelled");
            }
            await this.adjustStock(restore, session);
        });

        return this.getById(id);
    }

    async dailyReport({ date }: DailyReportQueryDTO): Promise<IDailyReport> {
        const reportDate = date ? new Date(date) : new Date();
        const dayKey = date || formatLocalDate(reportDate);
        const { start: startOfDay, end: endOfDay } = toLocalDayRange(dayKey);

        const sales = await this.saleRepository.find({
            filter: { createdAt: { $gte: startOfDay, $lte: endOfDay } },
            // Only the fields the totals below read.
            projection: { status: 1, total: 1, discount: 1, paymentType: 1, "items.quantity": 1 },
            options: { lean: true },
        });

        const completedSales = sales.filter((sale) => sale.status === SaleStatusEnum.Completed);
        const cancelledSales = sales.filter((sale) => sale.status === SaleStatusEnum.Cancelled);

        const totalRevenue = roundMoney(completedSales.reduce((sum, sale) => sum + sale.total, 0));
        const totalDiscount = roundMoney(completedSales.reduce((sum, sale) => sum + sale.discount, 0));
        const totalItems = completedSales.reduce(
            (sum, sale) => sum + sale.items.reduce((itemSum: number, item: ISaleItem) => itemSum + item.quantity, 0),
            0,
        );
        const paymentSummary = {
            cash: { count: 0, total: 0 },
            visa: { count: 0, total: 0 },
            ewallet: { count: 0, total: 0 },
        };

        for (const sale of completedSales) {
            if (sale.paymentType === PaymentTypeEnum.Visa) {
                paymentSummary.visa.count += 1;
                paymentSummary.visa.total += sale.total;
            } else if (sale.paymentType === PaymentTypeEnum.EWallet) {
                paymentSummary.ewallet.count += 1;
                paymentSummary.ewallet.total += sale.total;
            } else {
                // Sales created before payment type tracking are treated as cash.
                paymentSummary.cash.count += 1;
                paymentSummary.cash.total += sale.total;
            }
        }

        for (const bucket of Object.values(paymentSummary)) { bucket.total = roundMoney(bucket.total); }

        return {
            date: reportDate,
            totalSales: sales.length,
            completedSales: completedSales.length,
            cancelledSales: cancelledSales.length,
            totalRevenue,
            totalDiscount,
            totalItems,
            averageSale: completedSales.length > 0 ? roundMoney(totalRevenue / completedSales.length) : 0,
            paymentSummary,
        };
    }

    // Profit for the whole calendar month that contains `date`. Completed invoices only (a cancelled
    // invoice is never read), each visited once. See calculateProfit for how profit is defined.
    async monthlyProfit({ date }: DailyReportQueryDTO): Promise<IMonthlyProfit> {
        const { start, endExclusive, month } = toLocalMonthRange(date || formatLocalDate(new Date()));

        const sales = await this.saleRepository.find({
            filter: { createdAt: { $gte: start, $lt: endExclusive }, status: SaleStatusEnum.Completed },
            projection: { subtotal: 1, total: 1, items: 1 },
            options: { lean: true },
        });

        const productIds = new Set<string>();
        for (const sale of sales) {
            for (const item of sale.items) {
                if (item.itemSource !== "FixedProduct") { productIds.add(item.productId.toString()); }
            }
        }
        const products = productIds.size
            ? await this.productRepository.find({
                filter: { _id: { $in: [...productIds].map((id) => new Types.ObjectId(id)) } },
                projection: { purchasePrice: 1, piecesPerBox: 1 },
                options: { lean: true },
            })
            : [];
        const costs = new Map<string, ProfitCost>(products.map((p) => [p._id.toString(), { purchasePrice: p.purchasePrice, piecesPerBox: p.piecesPerBox }]));

        const { totalProfit, uncostedLines, uncostedRevenue } = calculateProfit(sales, costs);
        return { month, totalProfit, completedSales: sales.length, uncostedLines, uncostedRevenue };
    }

    // Per-product (and per-fixed-product) totals for a day, built purely from that day's
    // completed sales. Only "Completed" sales are read, so a cancelled invoice — or one
    // cancelled after the fact — is automatically excluded with nothing to subtract by hand.
    async dailyProductSummary({ date }: DailyReportQueryDTO): Promise<IDailyProductSummary> {
        const reportDate = date ? new Date(date) : new Date();
        const dayKey = date || formatLocalDate(reportDate);
        const { start: startOfDay, end: endOfDay } = toLocalDayRange(dayKey);

        const sales = await this.saleRepository.find({
            filter: {
                createdAt: { $gte: startOfDay, $lte: endOfDay },
                status: SaleStatusEnum.Completed,
            },
            projection: { items: 1 },
            options: { lean: true },
        });

        const productTotals = new Map<string, IDailyProductSummaryItem>();
        const fixedProductTotals = new Map<string, IDailyFixedProductSummaryItem>();
        const allItems: ISaleItem[] = [];

        for (const sale of sales) {
            for (const item of sale.items) {
                allItems.push(item);

                if (item.itemSource === "FixedProduct") {
                    const groupKey = saleItemGroupKey(item);
                    const existing = fixedProductTotals.get(groupKey);
                    if (existing) {
                        existing.quantitySold += item.quantity;
                        existing.revenue += item.total;
                    } else {
                        fixedProductTotals.set(groupKey, {
                            fixedProductId: item.productId.toString(),
                            name: item.productName,
                            quantitySold: item.quantity,
                            revenue: item.total,
                        });
                    }
                    continue;
                }

                // A box sale and a piece sale of the same product are the same product leaving
                // the shelf, just counted in different units — convert a box sale into its
                // piece-equivalent (using this item's own piecesPerBox snapshot) so both add
                // into the same running total, exactly like stock quantity already does.
                const soldInPieces = (item.piecesPerBox && item.unit === "box")
                    ? item.quantity * item.piecesPerBox
                    : item.quantity;

                const groupKey = saleItemGroupKey(item);
                const existing = productTotals.get(groupKey);
                if (existing) {
                    existing.quantitySold += soldInPieces;
                    existing.revenue += item.total;
                } else {
                    productTotals.set(groupKey, {
                        productId: item.productId.toString(),
                        name: item.productName,
                        quantitySold: soldInPieces,
                        piecesPerBox: item.piecesPerBox,
                        packagingUnit: item.packagingUnit,
                        pieceUnit: item.pieceUnit,
                        revenue: item.total,
                    });
                }
            }
        }

        const lookup = await buildItemDisplayLookup(allItems, this.itemRepositories);

        const products = Array.from(productTotals.values()).map((entry) => {
            const catalogItem = { productId: new Types.ObjectId(entry.productId), itemSource: "Product" as const };
            entry.name = resolveItemDisplayName({ ...catalogItem, productName: entry.name } as ISaleItem, lookup);

            const catalog = resolveItemCatalogEntry(catalogItem, lookup);
            if (catalog?.piecesPerBox) {
                entry.piecesPerBox = catalog.piecesPerBox;
            }
            if (catalog?.packagingUnit) {
                entry.packagingUnit = catalog.packagingUnit;
            }
            if (catalog?.pieceUnit) {
                entry.pieceUnit = catalog.pieceUnit;
            }

            entry.revenue = roundMoney(entry.revenue);
            if (entry.piecesPerBox) {
                entry.boxesSold = Math.floor(entry.quantitySold / entry.piecesPerBox);
                entry.remainderPiecesSold = entry.quantitySold % entry.piecesPerBox;
            }
            return entry;
        });

        const fixedProducts = Array.from(fixedProductTotals.values()).map((entry) => {
            entry.name = resolveItemDisplayName({
                productId: new Types.ObjectId(entry.fixedProductId),
                productName: entry.name,
                itemSource: "FixedProduct",
            } as ISaleItem, lookup);
            entry.revenue = roundMoney(entry.revenue);
            return entry;
        });

        return {
            date: reportDate,
            // Highest-earning product first — sorted by revenue, not units sold.
            products: products.sort((a, b) => b.revenue - a.revenue),
            fixedProducts: fixedProducts.sort((a, b) => b.revenue - a.revenue),
        };
    }
}

export default new SaleService();
