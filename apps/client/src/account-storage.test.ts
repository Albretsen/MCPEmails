import { expect, it } from "vitest";
import { accountStorageKey } from "./account-storage";

it("keeps hosted and direct account state separate during cutover and rollback", () => {
  const keys = ["mc-auth", "mc-identity", "mc-auth-return", "mc-refused", "mc-query-cache", "mc-query-cache-index"];
  expect(keys.map(key => accountStorageKey(key, false))).toEqual(keys);
  const direct = keys.map(key => accountStorageKey(key, true));
  expect(new Set([...keys, ...direct]).size).toBe(keys.length * 2);
  expect(direct[0]).toBe("mc-auth-eu-direct");
});
