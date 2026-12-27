import { z } from "zod";
import { generalValidationFields } from "../../common/validation";

export const login = {
    body: z.strictObject({
        email: generalValidationFields.email,
        password: generalValidationFields.password,
    })
};

export const requestForgotPasswordCode = {
    body: z.strictObject({
        email: generalValidationFields.email
    })
};

export const verifyForgotPasswordCode = {
    body: z.strictObject({
        email: generalValidationFields.email,
        otp: generalValidationFields.otp
    })
};

export const resetForgotPasswordCode = {
    body: z.strictObject({
        email: generalValidationFields.email,
        otp: generalValidationFields.otp,
        password: generalValidationFields.password
    })
};

// Initial setup only. There is deliberately no role field: the server decides the role, and
// strictObject rejects any attempt to send one.
export const signup = {
    body: z.strictObject({
        firstName: z.string({ error: "First name is required" }).trim().min(2).max(25),
        lastName: z.string({ error: "Last name is required" }).trim().min(2).max(25),
        email: generalValidationFields.email,
        password: generalValidationFields.password,
        confirmPassword: z.string({ error: "Password confirmation is required" }),
    }).refine((data) => data.password === data.confirmPassword, {
        message: "Passwords do not match",
        path: ["confirmPassword"],
    })
};
