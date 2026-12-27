// One-off migration of data created by the old Pharmacy System into Mega Fit Cashier.
// Non-destructive for catalog data: Medicines/Services are COPIED into Products/FixedProducts
// and the old collections are left untouched. Sales are updated in place (field renames), so
// take a backup first. Safe to run again: already-migrated records are skipped.
//
//   npm run migrate:pharmacy            -> dry run, prints what would change
//   npm run migrate:pharmacy -- --apply -> performs the migration
import { connect, disconnect, connection } from "mongoose";
import { DB_URI } from "../config/config.service";

const apply = process.argv.includes("--apply");

type Doc = Record<string, any>;

async function copyCollection(from: string, to: string, transform: (doc: Doc) => Doc): Promise<void> {
    const db = connection.db!;
    const source = await db.listCollections({ name: from }).toArray();
    if (source.length === 0) {
        console.log(`[skip] ${from}: collection not found`);
        return;
    }
    const docs = await db.collection(from).find({}).toArray();
    let copied = 0;
    for (const doc of docs) {
        const exists = await db.collection(to).countDocuments({ _id: doc._id }, { limit: 1 });
        if (exists) {
            continue;
        }
        copied += 1;
        if (apply) {
            await db.collection(to).insertOne(transform(doc));
        }
    }
    console.log(`[${apply ? "copied" : "would copy"}] ${from} -> ${to}: ${copied} of ${docs.length} documents`);
}

const itemSourceMap: Record<string, string> = {
    Medicine: "Product",
    NeededMedicine: "Product",
    Service: "FixedProduct",
};

function migrateItem(item: Doc): Doc {
    const { medicineId, medicineName, stripsPerBox, itemSource, unit, ...rest } = item;
    const migrated: Doc = {
        ...rest,
        productId: medicineId,
        productName: medicineName,
        itemSource: itemSourceMap[itemSource] ?? "Product",
        unit: unit === "strip" ? "piece" : unit,
    };
    if (stripsPerBox !== undefined) {
        migrated.piecesPerBox = stripsPerBox;
    }
    return migrated;
}

async function migrateSales(): Promise<void> {
    const sales = connection.db!.collection("Sales");
    // Only sales that still use the old field names: this is what makes a re-run a no-op.
    const cursor = sales.find({ "items.medicineId": { $exists: true } });
    let count = 0;
    for await (const sale of cursor) {
        count += 1;
        if (apply) {
            await sales.updateOne({ _id: sale._id }, { $set: { items: (sale.items as Doc[]).map(migrateItem) } });
        }
    }
    console.log(`[${apply ? "migrated" : "would migrate"}] Sales: ${count} invoices`);
}

async function reportLegacyUsers(): Promise<void> {
    const count = await connection.db!.collection("Users").countDocuments({ role: { $exists: false } });
    if (count > 0) {
        console.log(`[note] ${count} old user account(s) have no role and cannot log in. Remove them, then run seed:accounts.`);
    }
}

async function run(): Promise<void> {
    await connect(DB_URI as string, { serverSelectionTimeoutMS: 30000 });
    console.log(apply ? "Applying migration..." : "Dry run (no changes). Re-run with --apply to migrate.");

    await copyCollection("Medicines", "Products", (doc) => {
        const { stripsPerBox, ...rest } = doc;
        return stripsPerBox === undefined ? rest : { ...rest, piecesPerBox: stripsPerBox };
    });
    await copyCollection("Services", "FixedProducts", (doc) => doc);
    await migrateSales();
    await reportLegacyUsers();
    console.log("NeededMedicines is not migrated (feature removed); the collection is left untouched.");
}

run()
    .then(() => disconnect())
    .catch(async (error: unknown) => {
        console.error(`Migration failed: ${error instanceof Error ? error.message : error}`);
        await disconnect();
        process.exitCode = 1;
    });
