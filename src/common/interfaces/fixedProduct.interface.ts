export interface IFixedProduct {
    // A fixed-price item prepared on the spot (coffee, tea, a protein shake, ...). No
    // stock/quantity, no barcode — it's always available and only name and price are edited.
    name: string;
    price: number;
    isActive: boolean;

    createdAt: Date;
    updatedAt: Date;
}
