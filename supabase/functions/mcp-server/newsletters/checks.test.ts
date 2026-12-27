import { assert, assertEquals } from "jsr:@std/assert@1";
import { badLinks, dateProblems, findFacts, findLinks, findPlaceholders, missingPictures, requiredParts } from "./checks.ts";
import type { ReviewedLink } from "./views.ts";

Deno.test("placeholders, as written", () => {
  assertEquals(
    findPlaceholders("Only [price] for {{name}} on <date>, XX seats. TODO. Lorem ipsum at https://example.com/x {{first_name|there}} *|FNAME|*"),
    ["[price]", "{{name}}", "<date>", "XX", "TODO", "Lorem ipsum", "example.com", "{{first_name|there}}", "*|FNAME|*"],
  );
  assertEquals(findPlaceholders("{\u200c{name}}"), ["{{name}}"]);
  assertEquals(
    findPlaceholders("[Book](https://a.test) ![A loaf]() [![x](https://a.test/i.png)](https://a.test) <https://a.test> <me@a.test> <br> {{ unsubscribe }} *|UNSUB|* (kisses xx) the XXL size [sic] [1]"),
    [],
  );
});

const link = (url: string, label = "x"): ReviewedLink => ({ url, label, host: "", button: false });

Deno.test("links that are refused without asking anybody", () => {
  const bad = ["http://shop.test", "https://example.com/a", "https://www.example.org", "#", "https://user:pw@shop.test", "javascript:alert(1)", "www.shop.test", "/sale", "https://localhost", "mailto:", "mailto:you@example.com", "tel:"];
  assertEquals(badLinks(bad.map((u) => link(u))), bad.map((u) => u === "#" ? "[x](#)" : u));
  assertEquals(badLinks(["https://shop.test/a?b=1", "https://harbourlane.example", "mailto:a@shop.test?subject=Hi", "tel:+47 22 00 00 00"].map((u) => link(u))), []);
});

Deno.test("findLinks: in order, without the platform's footer links", () => {
  const html = '<a href="https://a.test/x">One <b>two</b></a><a href="https://b.test"><img alt="Cake"></a><a href="mailto:a@b.test">mail</a><a href="%7B%7B%20unsubscribe%20%7D%7D">u</a><a href="{{ mirror }}">v</a><a name="top">anchor</a>';
  assertEquals(findLinks(html, "brevo").map((l) => [l.label, l.host]), [["One two", "a.test"], ["Cake", "b.test"], ["mail", "a@b.test"]]);
  assertEquals(findLinks('<a href="{{ mirror }}">v</a>', "mailchimp").length, 1);
});

const facts = (text: string, language: string) => findFacts(text, language).map((f) => `${f.kind}:${f.text}`);

Deno.test("facts in five languages", () => {
  assertEquals(facts("Saturday 13 February at 7:30 pm, $20, 20% off, 12 places. See https://a.test/2027/01", "en"),
    ["date:Saturday 13 February", "time:7:30 pm", "price:$20", "percent:20%", "number:12 places"]);
  assertEquals(facts("Lørdag 13. februar kl. 09.00. Kr 249 eller 249 kr, 20 % rabatt.", "nb"),
    ["date:Lørdag 13. februar", "time:kl. 09.00", "price:Kr 249", "price:249 kr", "percent:20 %"]);
  assertEquals(facts("Am Samstag, den 13. Februar um 9 Uhr für 12,50 €. Bis 1.3.2027.", "de"),
    ["date:Samstag, den 13. Februar", "time:9 Uhr", "price:12,50 €", "date:1.3.2027"]);
  assertEquals(facts("Samedi 13 février à 9h30, €12.50", "fr"), ["date:Samedi 13 février", "time:9h30", "price:€12.50"]);
  assertEquals(facts("El sábado 13 de febrero a las 09:00, 1 249,50 € o February 3, 2027", "es"),
    ["date:sábado 13 de febrero", "time:09:00", "price:1 249,50 €", "date:February 3, 2027"]);
  assertEquals(facts("2027-02-13 and 14.02.2027", "ja"), ["date:2027-02-13", "date:14.02.2027"]);
  assertEquals(facts("New rye from 8 January. Only 12 places on 13 February. See you on Saturday 13 February.\nOpen at 7 on weekdays, 8 on Saturdays, for 30 g salt, 20 km up the road, 2 or 3. Since 2009 we bake.", "en"),
    ["date:8 January", "number:12 places", "date:Saturday 13 February", "number:7 on weekdays", "number:8 on Saturdays", "number:30 g", "number:20 km", "number:2", "number:3", "number:2009"]);
  assertEquals(facts("Friday 13 February or Saturday 13 February, 13 Feb.", "en"), ["date:Friday 13 February", "date:Saturday 13 February"]);
  assertEquals(facts("1. one\n2. two\nWe are 24/7 and you may 5 times", "en").filter((f) => f.startsWith("date")), []);
  assertEquals(findFacts(Array.from({ length: 40 }, (_, i) => `${i + 100} kr, ${i + 100} kr`).join(". "), "nb").length, 20);
});

const now = new Date("2026-12-26T12:00:00Z");
const problems = (text: string, language = "en", sendAt: string | null = null) =>
  dateProblems(text, language, { now, sendAt: sendAt ? new Date(sendAt) : null, timeZone: "Europe/Oslo" })
    .map((p) => `${p.code}:${p.detail}`);

Deno.test("weekday and date", () => {
  assertEquals(problems("Friday 9 January"), ["weekday_mismatch:Friday 9 January"]);
  assertEquals(problems("Saturday 9 January, Saturday, February 13th and Saturday 13 February 2027"), []);
  assertEquals(problems("fredag 9. januar", "nb"), ["weekday_mismatch:fredag 9. januar"]);
  assertEquals(problems("vendredi 9 janvier", "fr"), ["weekday_mismatch:vendredi 9 janvier"]);
  assertEquals(problems("viernes 9 de enero", "es"), ["weekday_mismatch:viernes 9 de enero"]);
  assertEquals(problems("Freitag, 9.1.", "de"), ["weekday_mismatch:Freitag, 9.1."]);
});

Deno.test("dates that are over when it goes out", () => {
  assertEquals(problems("Open 30 December and 2 January", "en", "2027-01-01T08:00:00Z"), ["date_passed:30 December"]);
  assertEquals(problems("Sale until 1 March 2026"), ["date_passed:1 March 2026"]);
  assertEquals(problems("Thanks for Saturday 19 December"), ["date_passed:Saturday 19 December"]);
  assertEquals(problems("Today 26 December, then 3 October"), []);
  assertEquals(problems("29 February, 31 April, 03/04/2026, version 3.2."), []);
});

Deno.test("required parts and missing pictures on a platform's copy", () => {
  assertEquals(requiredParts('<a href="%2A%7CUNSUB%7C%2A">u</a> *|LIST:ADDRESSLINE|*', "mailchimp", ""), { unsubscribeLink: true, postalAddress: true });
  assertEquals(requiredParts('<a href="{$unsubscribe}">u</a> Main St 1', "mailerlite", "Main St 1"), { unsubscribeLink: true, postalAddress: true });
  assertEquals(requiredParts('<a href="{$unsubscribe}">u</a> Main St 12', "brevo", "Main St 1"), { unsubscribeLink: false, postalAddress: false });
  assertEquals(missingPictures('<div class="x nl-picture-slot"><p>A <b>dog</b></p></div><img src="" alt="cat"><img src="https://a.test/i.png">'), ["A dog", "cat"]);
});

Deno.test("checks finish quickly on nasty input", () => {
  for (const s of ["[", "{{", "<a", "1 ", "1.", "kr ", "Friday ", "13 ", "example.", "a@", "http://", "*|", "a."]) {
    const text = s.repeat(Math.ceil(40_000 / s.length)).slice(0, 40_000);
    const started = performance.now();
    findPlaceholders(text);
    findFacts(text, "en");
    dateProblems(text, "nb", { now, sendAt: null, timeZone: "Europe/Oslo" });
    findLinks(text, "brevo");
    requiredParts(text, "brevo", "x");
    missingPictures(text);
    const took = performance.now() - started;
    assert(took < 200, `${took.toFixed(0)} ms for ${JSON.stringify(s)}`);
  }
});

Deno.test("required parts that Outlook never shows do not count", () => {
  const parts = `<p>12 Harbour Lane, 0123 Exampletown</p><a href="{{ unsubscribe }}">Stop</a>`;
  const check = (html: string) => requiredParts(html, "brevo", "12 Harbour Lane, 0123 Exampletown");
  const none = { unsubscribeLink: false, postalAddress: false };
  const both = { unsubscribeLink: true, postalAddress: true };
  for (const open of ["<!--[if !mso]><!-->", "<!--[if !mso]><!-- -->", "<!--[IF !MSO 9]><!-->"]) {
    assertEquals(check(`${open}${parts}<!--<![endif]-->`), none, open);
    assertEquals(check(`${open}x<!--<![endif]-->${parts}`), both, open);
  }
  assertEquals(check(`<!--[if mso]><table><![endif]-->${parts}`), both);
});
