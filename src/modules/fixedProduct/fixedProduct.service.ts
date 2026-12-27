import { IFixedProduct } from "../../common/interfaces";
import { NotFoundException } from "../../common/exceptions";
import { FixedProductRepository } from "../../DB/repository/fixedProduct.repository";
import { CreateFixedProductDTO, ListFixedProductsQueryDTO, UpdateFixedProductDTO } from "./fixedProduct.dto";
import { IPagination } from "../product/product.entity";
import { QueryFilter } from "mongoose";
import { escapeRegex } from "../../common/utils";

class FixedProductService {
    private readonly fixedProductRepository: FixedProductRepository;
    constructor() {
        this.fixedProductRepository = new FixedProductRepository();
    }

    async create(data: CreateFixedProductDTO): Promise<IFixedProduct> {
        return await this.fixedProductRepository.createOne({ data });
    }

    async list(query: ListFixedProductsQueryDTO): Promise<{ data: IFixedProduct[], pagination: IPagination; }> {
        const { search, page = 1, limit = 20 } = query;

        const filter: QueryFilter<IFixedProduct> = { isActive: true };
        if (search) {
            filter.name = { $regex: escapeRegex(search.trim()), $options: "i" };
        }

        const [data, total] = await Promise.all([
            // Read-only listing; the FixedProduct schema has no virtuals, so lean skips
            // document hydration entirely.
            this.fixedProductRepository.find({ filter, options: { page, limit, sort: { name: 1 }, lean: true } }),
            this.fixedProductRepository.count({ filter }),
        ]);

        return {
            data,
            pagination: { page, limit, total, pages: Math.ceil(total / limit) },
        };
    }

    async getById(id: string): Promise<IFixedProduct> {
        const fixedProduct = await this.fixedProductRepository.findById({ id });
        if (!fixedProduct) {
            throw new NotFoundException("Fixed product not found");
        }
        return fixedProduct;
    }

    async update(id: string, data: UpdateFixedProductDTO): Promise<IFixedProduct> {
        const fixedProduct = await this.fixedProductRepository.findByIdAndUpdate({ id, data });
        if (!fixedProduct) {
            throw new NotFoundException("Fixed product not found");
        }
        return fixedProduct;
    }

    async delete(id: string): Promise<IFixedProduct> {
        const fixedProduct = await this.fixedProductRepository.findByIdAndUpdate({
            id,
            data: { isActive: false }
        });
        if (!fixedProduct) {
            throw new NotFoundException("Fixed product not found");
        }
        return fixedProduct;
    }
}

export default new FixedProductService();
