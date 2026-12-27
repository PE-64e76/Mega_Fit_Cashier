import { z } from "zod";
import { generalValidationFields } from "../../common/validation";

const accountId = z.strictObject({ id: generalValidationFields.id });

// Only basic profile fields. There is no role (or password) field, so neither can be changed here.
export const updateAccount = {
    params: accountId,
    body: z.strictObject({
        firstName: z.string().trim().min(2).max(25).optional(),
        lastName: z.string().trim().min(2).max(25).optional(),
        email: generalValidationFields.email.optional(),
    }).refine((body) => Object.keys(body).length > 0, { message: "Nothing to update" })
};

export const accountById = { params: accountId };
