// User-typed search text goes into $regex queries; escape it so it is matched literally
// (no regex injection, no catastrophic-backtracking patterns).
export function escapeRegex(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
