import { model, models, Schema } from "mongoose";

// One permanent marker document: once it exists, public registration is closed for good, even
// if an account is deleted later. Its _id is fixed so it can only ever exist once.
export interface ISetup {
    _id: string;
    completedAt: Date;
}

const setupSchema = new Schema<ISetup>({
    _id: { type: String, required: true },
    completedAt: { type: Date, required: true },
}, { collection: "Setup", versionKey: false });

export const SetupModel = models.Setup || model<ISetup>("Setup", setupSchema);
export const INITIAL_SETUP_ID = "initial-setup";
