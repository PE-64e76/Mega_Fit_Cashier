import { IProduct } from "../../common/interfaces";
import { BaseRepository } from "./base.repository";
import { ProductModel } from "../model";

export class ProductRepository extends BaseRepository<IProduct> {

    constructor() {
        super(ProductModel);
    }
}
