import { RoleEnum } from "../enum";

export interface IUser {
    firstName: string;
    lastName: string;
    username?: string;

    email: string;
    password: string;
    // Exactly one Admin and one User account exist (see scripts/seed-accounts.ts). The role
    // is set once at initialization and is never accepted from any request body.
    role: RoleEnum;
    confirmEmail?: Date;
    changeCredentialsTime?: Date;

    createdAt: Date;
    updatedAt: Date;
}
