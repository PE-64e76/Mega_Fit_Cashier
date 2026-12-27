import { IProduct } from "../../common/interfaces";
import { NotFoundException } from "../../common/exceptions";
import { ProductRepository } from "../../DB/repository/product.repository";
import { CreateProductDTO, ListProductsQueryDTO, UpdateProductDTO } from "./product.dto";
import { IPagination } from "./product.entity";
import { QueryFilter } from "mongoose";
import { normalizePackagingUnit, normalizePieceUnit } from "../../common/utils/packaging";
import { escapeRegex } from "../../common/utils";

class ProductService {
    private readonly productRepository: ProductRepository;
    constructor() {
        this.productRepository = new ProductRepository();
    }

    async create(data: CreateProductDTO): Promise<IProduct> {
        return await this.productRepository.createOne({
            data: {
                ...data,
                packagingUnit: normalizePackagingUnit(data.packagingUnit),
                pieceUnit: normalizePieceUnit(data.pieceUnit),
            },
        });
    }

    async list(query: ListProductsQueryDTO): Promise<{ data: IProduct[], pagination: IPagination; }> {
        const { search, category, page = 1, limit = 20 } = query;

        const filter: QueryFilter<IProduct> = { isActive: true };
        if (search) {
            // Search by product name or barcode, whichever the cashier typed / scanned.
            const pattern = escapeRegex(search.trim());
            filter.$or = [
                { name: { $regex: pattern, $options: "i" } },
                { barcode: { $regex: pattern, $options: "i" } },
            ];
        }
        if (category) {
            filter.category = category;
        }

        const [data, total] = await Promise.all([
            // Lowest quantity first, so the cashier immediately sees what needs restocking.
            this.productRepository.find({ filter, options: { page, limit, sort: { quantity: 1 } } }),
            this.productRepository.count({ filter }),
        ]);

        return {
            data,
            pagination: { page, limit, total, pages: Math.ceil(total / limit) },
        };
    }

    // Categories are whatever the staff typed on their products; this is the distinct list.
    async listCategories(): Promise<string[]> {
        const categories = await this.productRepository.distinct({ field: "category", filter: { isActive: true } });
        return categories.filter((category) => !!category).sort((a, b) => a.localeCompare(b));
    }

    async getById(id: string): Promise<IProduct> {
        const product = await this.productRepository.findById({ id });
        if (!product) {
            throw new NotFoundException("Product not found");
        }
        return product;
    }

    async getByBarcode(barcode: string): Promise<IProduct> {
        const product = await this.productRepository.findOne({
            filter: { barcode, isActive: true }
        });
        if (!product) {
            throw new NotFoundException("Product not found");
        }
        return product;
    }

    async update(id: string, data: UpdateProductDTO): Promise<IProduct> {
        const updateData: Record<string, unknown> = { ...data };
        if (data.packagingUnit !== undefined) {
            updateData.packagingUnit = normalizePackagingUnit(data.packagingUnit);
        }
        if (data.pieceUnit !== undefined) {
            updateData.pieceUnit = normalizePieceUnit(data.pieceUnit);
        }
        // An empty category means "remove the category" rather than store an empty string.
        if (data.category === "") {
            delete updateData.category;
            updateData.$unset = { category: 1 };
        }

        const product = await this.productRepository.findByIdAndUpdate({ id, data: updateData });
        if (!product) {
            throw new NotFoundException("Product not found");
        }
        return product;
    }

    // Soft delete, as before. The barcode is released too, because the barcode index is
    // unique: otherwise a deleted product would block re-adding the same barcode forever.
    async delete(id: string): Promise<IProduct> {
        const product = await this.productRepository.findByIdAndUpdate({
            id,
            data: { isActive: false, $unset: { barcode: 1 } }
        });
        if (!product) {
            throw new NotFoundException("Product not found");
        }
        return product;
    }
}

export default new ProductService();
