import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { stockDelta, toLocalDayRange } from "./sale.service";

describe("report day boundaries (Africa/Cairo, daylight saving aware)", () => {
    it("uses UTC+2 in winter", () => {
        const { start, end } = toLocalDayRange("2026-12-06");
        assert.equal(start.toISOString(), "2026-12-05T22:00:00.000Z");
        assert.equal(end.toISOString(), "2026-12-06T21:59:59.999Z");
    });
    it("uses UTC+3 in summer, so a 00:30 sale belongs to its own local day", () => {
        const { start, end } = toLocalDayRange("2026-07-01");
        assert.equal(start.toISOString(), "2026-06-30T21:00:00.000Z");
        const justAfterMidnight = new Date("2026-06-30T21:30:00.000Z"); // 00:30 Cairo on July 1st
        assert.ok(justAfterMidnight >= start && justAfterMidnight <= end);
    });
});

describe("stock delta", () => {
    it("is expressed in pieces for split products", () => {
        assert.equal(stockDelta("box", 2, 24), 48);
        assert.equal(stockDelta("piece", 5, 24), 5);
        assert.equal(stockDelta("box", 2, undefined), 2);
    });
});
