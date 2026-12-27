// Password-recovery code behaviour against a real Redis and MongoDB: codes expire, are single-use
// and are burned after too many wrong guesses. Runs only when MONGO_REPLICA_URI and REDIS_URI are set.
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { connect, connection, Model } from "mongoose";
import { EmailEnum } from "../../common/enum";
import authService from "./auth.service";
import { redisService } from "../../common/services";
import { generateHash, compareHash } from "../../common/utils/security";
import { UserModel } from "../../DB/model";

const Users = UserModel as Model<any>;
const otpKey = () => redisService.otpKey({ email: EMAIL, subject: EmailEnum.ForgotPassword });
const skip = !process.env.MONGO_REPLICA_URI || !process.env.REDIS_URI;
const EMAIL = "recovery-test@example.com";
const OLD = "Old#Password123";
const NEW = "New#Password456";

const plant = async (otp: string, ttl = 120) =>
    redisService.set({ key: otpKey(), value: await generateHash({ plaintext: otp }), ttl });
const currentHash = async () => (await Users.findOne({ email: EMAIL }).select("+password").lean())!.password as string;

describe("password recovery codes (real Redis + MongoDB)", { skip }, () => {
    before(async () => {
        const uri = process.env.MONGO_REPLICA_URI as string;
        assert.ok(new URL(uri).pathname.slice(1).includes("test"), "database name must contain 'test'");
        await connect(uri);
        await redisService.connect();
        await Users.deleteMany({ email: EMAIL });
        await Users.create({ firstName: "Recovery", lastName: "Test", email: EMAIL, role: "admin", password: await generateHash({ plaintext: OLD }) });
    });
    after(async () => {
        await Users.deleteMany({ email: EMAIL });
        await redisService.deleteKey(await redisService.keys(otpKey()));
        await connection.close();
        process.exit(0); // the Redis client keeps the event loop alive
    });

    it("a correct code resets the password and can be used only once", async () => {
        await plant("123456");
        await authService.resetForgotPasswordCode({ email: EMAIL, otp: "123456", password: NEW });
        assert.ok(await compareHash({ plaintext: NEW, cipherText: await currentHash() }));
        await assert.rejects(authService.resetForgotPasswordCode({ email: EMAIL, otp: "123456", password: OLD }), /Expired OTP/);
        assert.ok(await compareHash({ plaintext: NEW, cipherText: await currentHash() }), "password must not change on reuse");
    });

    it("an expired code is rejected", async () => {
        await plant("654321", 1);
        await new Promise((r) => setTimeout(r, 1500));
        await assert.rejects(authService.resetForgotPasswordCode({ email: EMAIL, otp: "654321", password: OLD }), /Expired OTP/);
    });

    it("a wrong code is rejected without changing the password", async () => {
        await plant("111111");
        await assert.rejects(authService.resetForgotPasswordCode({ email: EMAIL, otp: "222222", password: OLD }), /Invalid OTP/);
        assert.ok(await compareHash({ plaintext: NEW, cipherText: await currentHash() }));
    });

    it("five wrong guesses burn the code, so even the right code no longer works", async () => {
        await redisService.deleteKey(await redisService.keys(otpKey()));
        await plant("333333");
        for (let i = 0; i < 5; i++) {
            await assert.rejects(authService.verifyForgotPasswordCode(EMAIL, "000000"), /Invalid OTP/);
        }
        await assert.rejects(authService.resetForgotPasswordCode({ email: EMAIL, otp: "333333", password: OLD }), /Expired OTP/);
    });

    it("the stored code is a hash, never the plain code", async () => {
        await plant("444444");
        const stored = await redisService.get(otpKey());
        assert.ok(stored && !String(stored).includes("444444"));
    });
});
