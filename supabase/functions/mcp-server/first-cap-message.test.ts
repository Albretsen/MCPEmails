import { firstCapMessage } from "./first-cap-message.ts";
import { personalPrice } from "./plan-price.ts";

const origin = "https://staging.example.com";
const periodEnd = "2026-12-31T19:00:00-05:00";
const link = `${origin}/u/${"A".repeat(43)}`;

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

Deno.test("first cap identifies the blocked action, exact UTC reset, and safe resumption", () => {
  for (const [tool, outcome] of [
    ["email_search", "Your email search didn't run."],
    ["draft_send", "Your draft wasn't sent."],
    ["email_delete_batch", "No emails were deleted."],
    ["schedule_cancel", "The scheduled send wasn't canceled."],
    ["automation_disable", "The automation wasn't disabled."],
  ]) {
    const text = firstCapMessage(tool, 150, 150, periodEnd, origin, null, false);
    assert(text.startsWith(outcome), text);
    assert(text.includes("150 of 150") && text.includes("2027-01-01 00:00 UTC"), text);
    assert(text.includes("Retrying before then won't help"), text);
    assert(text.includes("ask again after the reset or once Personal is active"), text);
    assert(text.includes("won't retry automatically"), text);
    assert(text.includes(`${origin}/dashboard/usage`) && text.includes(`${origin}/pricing?from=usage_cap`), text);
    assert(!/checkout|tell the user|please upgrade|click|suggest|recommend/i.test(text), text);
  }
});

Deno.test("unknown tool names are never echoed, including inherited object keys", () => {
  for (const tool of ["unexpected input", "constructor", "__proto__"]) {
    const text = firstCapMessage(tool, 12, 12, periodEnd, origin, null, false);
    assert(text.startsWith("This email action didn't run.") && !text.includes(tool), text);
    assert(text.includes("12 of 12") && !text.includes("150"), text);
  }
});

Deno.test("monthly checkout uses only the minted link and its remaining lifetime", () => {
  for (const minutes of [1, 7]) {
    const text = firstCapMessage("email_list", 150, 150, periodEnd, origin, { url: link, minutes }, false);
    assert(text.includes(`Monthly checkout opens at ${link} for the next ${minutes === 1 ? "1 minute" : "7 minutes"}.`), text);
    assert(text.includes("signs nobody in") && text.split(link).length === 2, text);
    assert(text.includes(`${origin}/pricing`) && !text.includes("from=usage_cap"), text);
  }
});

Deno.test("first cap honors local checkout currency and the annual savings assignment independently", () => {
  for (const checkout of [null, { url: link, minutes: 15 }]) {
    for (const annual of [true, false]) {
      const price = personalPrice("BRL");
      const text = firstCapMessage("email_search", 150, 150, periodEnd, origin, checkout, annual, price);
      assert(text.includes(price.monthly) && !text.includes("$9 per month"), text);
      assert(text.includes(price.yearly) === annual && text.includes(price.saving) === annual, text);
      assert(text.includes("Monthly checkout") === Boolean(checkout), text);
      assert(text.includes("from=usage_cap") === !checkout, text);
    }
  }
});
