import { Types } from "mongoose";
import { ISale, ISaleItem } from "../../common/interfaces";
import { ProductRepository } from "../../DB/repository/product.repository";
import { FixedProductRepository } from "../../DB/repository/fixedProduct.repository";

export interface ItemCatalogEntry {
    name: string;
    piecesPerBox?: number;
    packagingUnit?: string;
    pieceUnit?: string;
}

export interface ItemDisplayLookup {
    product: Map<string, ItemCatalogEntry>;
    fixedProduct: Map<string, ItemCatalogEntry>;
}

export interface ItemRepositories {
    productRepository: ProductRepository;
    fixedProductRepository: FixedProductRepository;
}

function uniqueIds(items: ISaleItem[], source: ISaleItem["itemSource"]): Types.ObjectId[] {
    const seen = new Set<string>();
    const ids: Types.ObjectId[] = [];
    for (const item of items) {
        if (item.itemSource !== source) {
            continue;
        }
        const key = item.productId.toString();
        if (seen.has(key)) {
            continue;
        }
        seen.add(key);
        ids.push(item.productId);
    }
    return ids;
}

function toCatalogMap(docs: Array<{ _id?: Types.ObjectId; name: string; piecesPerBox?: number; packagingUnit?: string; pieceUnit?: string; }>): Map<string, ItemCatalogEntry> {
    const map = new Map<string, ItemCatalogEntry>();
    for (const doc of docs) {
        if (!doc._id) {
            continue;
        }
        const entry: ItemCatalogEntry = { name: doc.name };
        if (doc.piecesPerBox !== undefined) {
            entry.piecesPerBox = doc.piecesPerBox;
        }
        if (doc.packagingUnit !== undefined) {
            entry.packagingUnit = doc.packagingUnit;
        }
        if (doc.pieceUnit !== undefined) {
            entry.pieceUnit = doc.pieceUnit;
        }
        map.set(doc._id.toString(), entry);
    }
    return map;
}

export function saleItemGroupKey(item: ISaleItem): string {
    return `${item.itemSource}:${item.productId.toString()}`;
}

export function resolveItemCatalogEntry(
    item: Pick<ISaleItem, "productId" | "itemSource">,
    lookup: ItemDisplayLookup,
): ItemCatalogEntry | undefined {
    const id = item.productId.toString();
    return item.itemSource === "FixedProduct" ? lookup.fixedProduct.get(id) : lookup.product.get(id);
}

export function resolveItemDisplayName(item: ISaleItem, lookup: ItemDisplayLookup): string {
    return resolveItemCatalogEntry(item, lookup)?.name ?? item.productName;
}

export async function buildItemDisplayLookup(
    items: ISaleItem[],
    repositories: ItemRepositories,
): Promise<ItemDisplayLookup> {
    const productIds = uniqueIds(items, "Product");
    const fixedProductIds = uniqueIds(items, "FixedProduct");
    const projection = { name: 1, piecesPerBox: 1, packagingUnit: 1, pieceUnit: 1 };

    const [products, fixedProducts] = await Promise.all([
        productIds.length
            ? repositories.productRepository.find({
                filter: { _id: { $in: productIds } },
                projection,
                options: { lean: true },
            })
            : Promise.resolve([]),
        fixedProductIds.length
            ? repositories.fixedProductRepository.find({
                filter: { _id: { $in: fixedProductIds } },
                projection,
                options: { lean: true },
            })
            : Promise.resolve([]),
    ]);

    return {
        product: toCatalogMap(products),
        fixedProduct: toCatalogMap(fixedProducts),
    };
}

export async function applyCurrentNamesToSales(
    sales: ISale[],
    repositories: ItemRepositories,
): Promise<ISale[]> {
    if (sales.length === 0) {
        return sales;
    }

    const allItems = sales.flatMap((sale) => sale.items);
    const lookup = await buildItemDisplayLookup(allItems, repositories);

    for (const item of allItems) {
        item.productName = resolveItemDisplayName(item, lookup);
    }

    return sales;
}

export async function applyCurrentNamesToSale(
    sale: ISale,
    repositories: ItemRepositories,
): Promise<ISale> {
    await applyCurrentNamesToSales([sale], repositories);
    return sale;
}
