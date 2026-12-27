import { ISetup, SetupModel } from "../model";
import { BaseRepository } from "./base.repository";

export class SetupRepository extends BaseRepository<ISetup> {
    constructor() {
        super(SetupModel);
    }
}
