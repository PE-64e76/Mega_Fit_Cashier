import { z } from "zod";
import { login, signup } from "./auth.validation";

export type LoginDTO = z.infer<typeof login.body>;
export type SignupDTO = z.infer<typeof signup.body>;
