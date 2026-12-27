import { describe, it } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";

// The config module reads these when it is first loaded, so set them before requiring the service.
process.env.USER_ACCESS_TOKEN_SECRET_KEY = "unit-test-access-secret-not-a-real-one";
process.env.USER_REFRESH_TOKEN_SECRET_KEY = "unit-test-refresh-secret-not-a-real-one";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { TokenService } = require("./token.service") as typeof import("./token.service");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { TokenTypeEnum } = require("../enum") as typeof import("../enum");

const sign = (secret: string, expiresIn: number) =>
    jwt.sign({ sub: "6b18b33219ac981301f822f6" }, secret, { audience: String(TokenTypeEnum.ACCESS), expiresIn });

describe("access token verification", () => {
    const service = new TokenService();
    const decode = (token: string) => service.decodeToken({ token, tokenType: TokenTypeEnum.ACCESS });

    it("an expired token is a 401 (so the app refreshes the session), not a 500", async () => {
        await assert.rejects(decode(sign(process.env.USER_ACCESS_TOKEN_SECRET_KEY as string, -10)), { statusCode: 401 });
    });
    it("a token signed with another secret is a 401", async () => {
        await assert.rejects(decode(sign("some-other-secret-entirely", 600)), { statusCode: 401 });
    });
});
