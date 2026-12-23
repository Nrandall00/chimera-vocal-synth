import { test } from "node:test";
import { strictEqual as eq } from "node:assert";
import { profileRows } from "../src/companion/profileImport.ts";

test("existing records and repeated text are skipped", () => {
  const rows = profileRows("Nathan likes music!\r\nNathan likes jazz.\n\nNathan likes Jazz",
    [{content: "Nathan likes music."}]);
  eq(rows.length, 3);
  eq(rows.map(r => r.reason).join("|"), "Duplicate||Duplicate");
});
test("invalid and opt-out entries are blocked", () => {
  eq(profileRows("Nathan likes chess?\nNathan likes chess but do not remember it.\nhello", [])
    .every(r => !!r.reason), true);
});
