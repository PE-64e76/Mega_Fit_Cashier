import { IFixedProduct } from "../../common/interfaces";
import { BaseRepository } from "./base.repository";
import { FixedProductModel } from "../model";

export class FixedProductRepository extends BaseRepository<IFixedProduct> {

    constructor() {
        super(FixedProductModel);
    }
}
