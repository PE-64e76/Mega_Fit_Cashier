import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { emailSubject, emailTemplate } from "./template.email";

describe("email templates", () => {
    const html = emailTemplate({ code: 123456, title: "Forgot_Password" });

    it("use Mega Fit branding in black and yellow", () => {
        assert.match(html, /Mega Fit/);
        assert.match(html, /#fef005/i);
        assert.match(html, /#000000/);
        assert.match(emailSubject("Forgot_Password"), /Mega Fit Cashier/);
    });
    it("are bilingual and show the code", () => {
        assert.match(html, /Password reset/);
        assert.match(html, /إعادة تعيين كلمة المرور/);
        assert.match(html, /123456/);
        assert.match(html, /dir="rtl"/);
    });
    it("have no pharmacy, test or development wording", () => {
        const all = html + emailSubject("Forgot_Password") + emailSubject("Two_Steps_Verification");
        assert.doesNotMatch(all, /pharm|صيدل|medicine|دواء|lorem|placeholder|example\.com|\btest\b|ForgotPassword/i);
    });
    it("are responsive (fluid width, viewport meta)", () => {
        assert.match(html, /name="viewport"/);
        assert.match(html, /max-width:560px/);
    });
    it("do not contain made-up contact details", () => {
        assert.doesNotMatch(html, /https?:\/\//);
        assert.doesNotMatch(html, /@[a-z0-9-]+\.[a-z]{2,}/i);
    });
});
