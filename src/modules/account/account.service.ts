import { RoleEnum } from "../../common/enum";
import { ConflictException, ForbiddenException, NotFoundException } from "../../common/exceptions";
import { RedisService, redisService } from "../../common/services";
import { UserRepository } from "../../DB/repository/user.repository";
import authService from "../auth/auth.service";

// Admin-only account management. Exactly one Admin and one User exist; nothing here can create
// an account, change a role, or touch the Admin account's existence.
class AccountService {
    private readonly userRepository = new UserRepository();
    private readonly redis: RedisService = redisService;

    async list() {
        const accounts = await this.userRepository.find({
            filter: { role: { $exists: true } },
            projection: "firstName lastName email role createdAt",
            options: { lean: true, sort: { role: 1 } },
        });
        return accounts;
    }

    private async getOrThrow(id: string) {
        const account = await this.userRepository.findById({ id, options: { lean: false } });
        if (!account || !account.role) {
            throw new NotFoundException("Account not found");
        }
        return account;
    }

    async update(id: string, changes: { firstName?: string; lastName?: string; email?: string; }) {
        const account = await this.getOrThrow(id);
        if (account.role !== RoleEnum.User) {
            throw new ForbiddenException("Only the User account can be edited here");
        }
        Object.assign(account, changes);
        await account.save(); // a duplicate email surfaces as 409 through the error middleware
        const { firstName, lastName, email, role, _id } = account;
        return { _id, firstName, lastName, email, role };
    }

    // Sends the secure, expiring, single-use code to the account's own email. The Admin never
    // sees the code or a password; the account owner finishes on the normal reset screen.
    async sendPasswordReset(id: string) {
        const account = await this.getOrThrow(id);
        await authService.sendResetCode(account.email);
    }

    // Removing the User account never reopens public registration (a permanent marker is kept),
    // and the Admin account can never be removed here.
    async remove(id: string) {
        const account = await this.getOrThrow(id);
        if (account.role === RoleEnum.Admin) {
            throw new ConflictException("The Admin account cannot be deleted");
        }
        await this.userRepository.findByIdAndDelete({ id });
        await this.redis.deleteKey(await this.redis.keys(this.redis.baseRevokeTokenKey(id)));
    }
}

export default new AccountService();
