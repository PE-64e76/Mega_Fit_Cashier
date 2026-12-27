import { z } from "zod";

export const generalValidationFields = {
    email: z.email({ error: "Invalid email address" }),
    password: z.string({ error: "Password is required" })
        .regex(/^(?=.*[a-z]){1,}(?=.*[A-Z]){1,}(?=.*\W){1,}[\w\W\d].{8,25}$/,
            { message: "Password must be 8 characters or more and contain at least one A-Z letter and 1-9 and a special character" }),
    otp: z.string().regex(new RegExp(/^\d{6}$/)),
    // Money: never negative, at most 2 decimals (reject 10.005 instead of silently rounding it).
    money: z.number({ error: "Amount is required" }).min(0)
        .multipleOf(0.01, { error: "Amount can have at most 2 decimal places" }),
    // Stock counts: whole units or whole pieces only (reject 10.5 instead of silently rounding it).
    stockQuantity: z.number({ error: "Quantity is required" }).int({ error: "Quantity must be a whole number" }).min(0),
    id: z.string({ error: "Id is required" }).regex(/^[0-9a-fA-F]{24}$/, { message: "Invalid id format" }),

};
