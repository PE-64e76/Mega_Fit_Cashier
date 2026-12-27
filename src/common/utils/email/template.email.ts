import { APPLICATION_NAME, APP_LOGO_URL } from "../../../config/config.service";

const displayName = APPLICATION_NAME || "Mega Fit Cashier";

// Wording per email type, in English and Arabic. The code is valid for 2 minutes (see OTP ttl in
// auth.service). Only add real business details here; nothing is invented.
const content: Record<string, { subject: string; en: { title: string; text: string; }; ar: { title: string; text: string; }; }> = {
  Forgot_Password: {
    subject: `${displayName} — Password reset | إعادة تعيين كلمة المرور`,
    en: { title: "Password reset", text: "Use the code below to reset your password." },
    ar: { title: "إعادة تعيين كلمة المرور", text: "استخدم الرمز التالي لإعادة تعيين كلمة المرور الخاصة بك." },
  },
  Two_Steps_Verification: {
    subject: `${displayName} — Verification code | رمز التحقق`,
    en: { title: "Verification code", text: "Use the code below to verify your sign-in." },
    ar: { title: "رمز التحقق", text: "استخدم الرمز التالي لتأكيد تسجيل الدخول." },
  },
};

const fallback = content.Forgot_Password!;
const pick = (title: string) => content[title] ?? fallback;

export const emailSubject = (title: string): string => pick(title).subject;

const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Bilingual (English + Arabic) code email in the Mega Fit black / yellow / white branding.
 * Table layout with inline CSS and a fluid width so it renders in common email clients and on phones.
 */
export const emailTemplate = ({ code, title }: { code: number; title: string; }) => {
  const text = pick(title);
  const name = escapeHtml(displayName);
  const brand = APP_LOGO_URL
    ? `<img src="${escapeHtml(APP_LOGO_URL)}" alt="${name}" width="180" style="display:block; margin:0 auto; max-width:180px; height:auto; border:0;" />`
    : `<div style="font-size:28px; line-height:1.3; color:#fef005; font-weight:800; letter-spacing:1px;">${name}</div>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${name}</title>
</head>
<body style="margin:0; padding:0; background-color:#f4f4f4; font-family:Arial, Helvetica, Tahoma, sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f4; padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px; background-color:#ffffff; border:1px solid #e5e5e5; border-radius:16px; overflow:hidden;">

          <tr>
            <td style="padding:26px 24px; background-color:#000000; border-bottom:4px solid #fef005; text-align:center;">
              ${brand}
            </td>
          </tr>

          <tr>
            <td style="padding:28px 24px 8px; text-align:center;">
              <div style="font-size:18px; font-weight:800; color:#000000;">${text.en.title}</div>
              <p style="margin:8px 0 0; font-size:15px; line-height:1.7; color:#404040;">${text.en.text}</p>
              <div dir="rtl" style="margin-top:18px; font-size:18px; font-weight:800; color:#000000;">${text.ar.title}</div>
              <p dir="rtl" style="margin:8px 0 0; font-size:15px; line-height:1.9; color:#404040;">${text.ar.text}</p>
            </td>
          </tr>

          <tr>
            <td align="center" style="padding:18px 24px;">
              <div style="display:inline-block; background-color:#000000; border-radius:12px; padding:16px 24px;">
                <span dir="ltr" style="display:block; font-size:32px; letter-spacing:10px; font-weight:800; color:#fef005; font-family:Arial, Helvetica, sans-serif;">${code}</span>
              </div>
            </td>
          </tr>

          <tr>
            <td style="padding:0 24px 26px; text-align:center;">
              <p style="margin:0; font-size:12px; line-height:1.7; color:#737373;">
                This code is valid for 2 minutes and can be used once. If you did not request it, you can safely ignore this email.
              </p>
              <p dir="rtl" style="margin:6px 0 0; font-size:12px; line-height:1.9; color:#737373;">
                هذا الرمز صالح لمدة دقيقتين ويُستخدم مرة واحدة فقط. إذا لم تطلبه، يمكنك تجاهل هذه الرسالة.
              </p>
            </td>
          </tr>

          <tr>
            <td style="padding:16px 24px 22px; background-color:#fafafa; border-top:1px solid #ececec; text-align:center;">
              <p style="margin:0; font-size:12px; line-height:1.7; color:#737373;">
                <strong style="color:#000000;">${name}</strong> · Mega Fit Gym<br />
                Automated message — please do not reply. · رسالة تلقائية، يرجى عدم الرد.
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
};
