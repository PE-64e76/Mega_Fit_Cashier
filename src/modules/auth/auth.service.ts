import { EmailEnum, RoleEnum } from "../../common/enum";
import { ConflictException, ForbiddenException, NotFoundException } from "../../common/exceptions";
import { RedisService, redisService, TokenService } from "../../common/services";
import { createOtp } from "../../common/utils";
import { emailSubject, emailTemplate, sendEmail } from "../../common/utils/email";
import { compareHash, generateHash } from "../../common/utils/security";
import { UserRepository } from "../../DB/repository/user.repository";
import { SetupRepository } from "../../DB/repository/setup.repository";
import { INITIAL_SETUP_ID } from "../../DB/model";
import { LoginDTO, SignupDTO } from "./auth.dto";

const MAX_OTP_GUESSES = 5;

class AuthenticationService {
    private userRepository: UserRepository;
    private setupRepository: SetupRepository;
    private redis: RedisService;
    private readonly tokenService: TokenService;
    constructor() {
        this.userRepository = new UserRepository();
        this.setupRepository = new SetupRepository();
        this.redis = redisService;
        this.tokenService = new TokenService();
    }

    private async sendEmailOtp({ title, subject, email }: { title: string, subject: EmailEnum, email: string; }) {
        const blockOtpTTL = await this.redis.ttl(this.redis.blockOtpKey({ email, subject }));
        if (blockOtpTTL > 0) {
            throw new ConflictException(`Sorry we cannot request new otp while the current otp is blocked ${blockOtpTTL}`);
        }
        const currentOtpTTL = await this.redis.ttl(this.redis.otpKey({ email, subject }));
        if (currentOtpTTL > 0) {
            throw new ConflictException(`Sorry we cannot request new otp while the current one is still valid please again after ${currentOtpTTL} seconds`);
        }
        if (await this.redis.get(this.redis.maxTrialOtpKey({ email, subject })) >= 3) {
            await this.redis.set({
                key: this.redis.blockOtpKey({ email, subject }),
                value: 1,
                ttl: 7 * 60
            });
            throw new ConflictException(`Sorry we cannot request new otp while the current otp is blocked ${7 * 60} `);
        }
        const code = createOtp();
        await this.redis.set({
            key: this.redis.otpKey({ email, subject }),
            value: await generateHash({ plaintext: `${code}` }),
            ttl: 120
        });
        await sendEmail({
            to: email,
            subject: emailSubject(title),
            html: emailTemplate({ code, title })
        });
        if (!await this.redis.get(this.redis.maxTrialOtpKey({ email, subject }))) {
            await this.redis.set({
                key: this.redis.maxTrialOtpKey({ email, subject }),
                value: 1,
                ttl: 6 * 60
            });
        } else {
            await this.redis.incr(this.redis.maxTrialOtpKey({ email, subject }));
        }
    };


    // ---- One-time initial setup -------------------------------------------------------------
    // Registration is open only until BOTH accounts exist. The first account becomes the Admin
    // and the second the User; the role is never taken from the request. Once both exist a
    // permanent marker is stored, so deleting an account later does not reopen registration.

    private async markSetupComplete(): Promise<void> {
        await this.setupRepository.updateOne({
            filter: { _id: INITIAL_SETUP_ID },
            data: { $setOnInsert: { completedAt: new Date() } },
            options: { upsert: true },
        });
    }

    public async isRegistrationOpen(): Promise<boolean> {
        if (await this.setupRepository.findById({ id: INITIAL_SETUP_ID, options: { lean: true } })) {
            return false;
        }
        // Accounts created by `npm run seed:accounts` (or before this check existed).
        if (await this.userRepository.count({ filter: { role: { $in: [RoleEnum.Admin, RoleEnum.User] } } }) >= 2) {
            await this.markSetupComplete();
            return false;
        }
        return true;
    }

    public async signup({ firstName, lastName, email, password }: SignupDTO): Promise<{ role: RoleEnum; }> {
        if (!await this.isRegistrationOpen()) {
            throw new ForbiddenException("Registration is closed");
        }
        const hashed = await generateHash({ plaintext: password });

        // Try Admin first, then User. The unique index on `role` makes this safe under
        // simultaneous requests: only one insert can ever win each role, so there can never be
        // two Admins or a wrong role. A request that loses both is rejected.
        for (const role of [RoleEnum.Admin, RoleEnum.User]) {
            try {
                await this.userRepository.createOne({ data: { firstName, lastName, email, password: hashed, role } });
            } catch (error) {
                const duplicate = error as { code?: number; keyPattern?: Record<string, unknown>; };
                if (duplicate.code !== 11000) {
                    throw error;
                }
                if (duplicate.keyPattern && "email" in duplicate.keyPattern && !("role" in duplicate.keyPattern)) {
                    throw new ConflictException("This email is already registered");
                }
                continue; // that role is taken
            }
            if (role === RoleEnum.User) {
                await this.markSetupComplete();
            }
            return { role };
        }
        await this.markSetupComplete();
        throw new ForbiddenException("Registration is closed");
    }

    public async login(inputs: LoginDTO): Promise<{
        access_token: string;
        refresh_token: string;
    }> {
        const { email, password } = inputs;
        const user = await this.userRepository.findOne({
            filter: { email, role: { $exists: true } },
            projection: "+password",
            options: {
                lean: false
            }
        });
        if (!user) {
            throw new NotFoundException("Invalid login data");
        }
        if (!await compareHash({ plaintext: password, cipherText: user.password })) {
            throw new NotFoundException("Invalid login data");
        }

        return this.tokenService.createLoginCredentials(user);
    }

    // Forgot-password
    // Public entry point: answers the same way whether or not the email belongs to an account
    // (or a code was already sent), so it can't be used to find out which emails are registered.
    requestForgotPasswordCode = async (email: string) => {
        try {
            await this.sendResetCode(email);
        } catch (error) {
            if (!(error instanceof NotFoundException) && !(error instanceof ConflictException)) {
                throw error;
            }
        }
    };

    // Used directly by the Admin's "reset password" action, which may show the cooldown message.
    sendResetCode = async (email: string) => {
        const account = await this.userRepository.findOne({
            filter: {
                email,
                role: { $exists: true }
            }
        });
        if (!account) {
            throw new NotFoundException("Invalid Account");
        }
        await this.sendEmailOtp({ title: "Forgot_Password", subject: EmailEnum.ForgotPassword, email });
        return;
    };


    verifyForgotPasswordCode = async (email: string, otp: string) => {
        const hashOtp = await this.redis.get(this.redis.otpKey({ email, subject: EmailEnum.ForgotPassword }));
        if (!hashOtp) {
            throw new NotFoundException(`Expired OTP`);
        }
        if (!await compareHash({ plaintext: otp, cipherText: hashOtp })) {
            // Too many wrong guesses burn the code, so a 6-digit code can't be brute-forced.
            const guessesKey = `${this.redis.otpKey({ email, subject: EmailEnum.ForgotPassword })}::Guesses`;
            const guesses = (await this.redis.incr(guessesKey)) ?? 1;
            if (guesses === 1) {
                await this.redis.expire({ key: guessesKey, ttl: 120 });
            }
            if (guesses >= MAX_OTP_GUESSES) {
                await this.redis.deleteKey([this.redis.otpKey({ email, subject: EmailEnum.ForgotPassword }), guessesKey]);
            }
            throw new ConflictException(`Invalid OTP`);
        }
        return;
    };

    resetForgotPasswordCode = async ({ email, otp, password }: { email: string; otp: string; password: string; }) => {
        await this.verifyForgotPasswordCode(email, otp);
        const account = await this.userRepository.findOne({
            filter: {
                email,
                role: { $exists: true }
            },
            options: {
                lean: false
            }
        });
        if (!account) {
            throw new NotFoundException("Invalid account");
        }
        account.password = await generateHash({ plaintext: password });
        account.changeCredentialsTime = new Date();
        await account.save();

        // `keys` matches by prefix, so this also removes the ::Guesses counter. The code is single-use.
        const [otpKeys, tokenKeys] = await Promise.all([
            this.redis.keys(this.redis.otpKey({ email, subject: EmailEnum.ForgotPassword })),
            this.redis.keys(this.redis.baseRevokeTokenKey(account._id)),
        ]);
        await this.redis.deleteKey([...otpKeys, ...tokenKeys]);

        return;
    };
};

export default new AuthenticationService();
