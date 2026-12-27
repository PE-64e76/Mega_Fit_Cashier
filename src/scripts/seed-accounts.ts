// Creates the two operational accounts (one Admin, one User). Safe to run repeatedly: a role
// that already has an account is left exactly as it is, so no duplicates are ever created.
//
//   ADMIN_EMAIL=... ADMIN_PASSWORD=... ADMIN_NAME="First Last" \
//   USER_EMAIL=...  USER_PASSWORD=...  USER_NAME="First Last"  npm run seed:accounts
//
// Credentials come only from the environment (never from source code) and are never printed.
import { connect, disconnect } from "mongoose";
import { DB_URI } from "../config/config.service";
import { RoleEnum } from "../common/enum";
import { generalValidationFields } from "../common/validation";
import { generateHash } from "../common/utils/security";
import { UserRepository } from "../DB/repository/user.repository";
import { UserModel } from "../DB/model";

interface AccountSpec {
    role: RoleEnum;
    prefix: "ADMIN" | "USER";
}

function readSpec({ role, prefix }: AccountSpec) {
    const email = process.env[`${prefix}_EMAIL`]?.trim().toLowerCase();
    const password = process.env[`${prefix}_PASSWORD`];
    const name = (process.env[`${prefix}_NAME`] || (role === RoleEnum.Admin ? "Mega Admin" : "Mega Cashier")).trim();

    if (!email || !password) {
        throw new Error(`${prefix}_EMAIL and ${prefix}_PASSWORD must be set`);
    }
    const emailResult = generalValidationFields.email.safeParse(email);
    if (!emailResult.success) {
        throw new Error(`${prefix}_EMAIL is not a valid email address`);
    }
    const passwordResult = generalValidationFields.password.safeParse(password);
    if (!passwordResult.success) {
        throw new Error(`${prefix}_PASSWORD is too weak: ${passwordResult.error.issues[0]?.message}`);
    }
    const [firstName, ...rest] = name.split(/\s+/);
    const lastName = rest.join(" ") || firstName;
    return { email, password, firstName: firstName as string, lastName: lastName as string };
}

async function run(): Promise<void> {
    const specs: AccountSpec[] = [
        { role: RoleEnum.Admin, prefix: "ADMIN" },
        { role: RoleEnum.User, prefix: "USER" },
    ];
    const userRepository = new UserRepository();

    await connect(DB_URI as string, { serverSelectionTimeoutMS: 30000 });
    // Make sure the one-account-per-role index exists before anything is created.
    await UserModel.init();

    for (const spec of specs) {
        const existing = await userRepository.findOne({ filter: { role: spec.role }, projection: "email", options: { lean: true } });
        if (existing) {
            console.log(`[skip] ${spec.role} account already exists (${existing.email})`);
            continue;
        }

        const { email, password, firstName, lastName } = readSpec(spec);
        const emailTaken = await userRepository.findOne({ filter: { email }, projection: "email", options: { lean: true } });
        if (emailTaken) {
            throw new Error(`${email} already belongs to an account without a role (an old account). Remove it or use another email.`);
        }

        await userRepository.createOne({
            data: {
                firstName,
                lastName,
                email,
                password: await generateHash({ plaintext: password }),
                role: spec.role,
                // There is no sign-up / email-confirmation step, so the account starts confirmed.
                confirmEmail: new Date(),
            },
        });
        console.log(`[created] ${spec.role} account (${email})`);
    }
}

run()
    .then(() => disconnect())
    .catch(async (error: unknown) => {
        console.error(`Account initialization failed: ${error instanceof Error ? error.message : error}`);
        await disconnect();
        process.exitCode = 1;
    });
