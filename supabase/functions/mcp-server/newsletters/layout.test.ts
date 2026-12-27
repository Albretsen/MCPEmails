import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { PLATFORM_IDS, type PlatformId } from "./contract.ts";
import type { Look } from "./core.ts";
import { PLATFORM_INFO } from "./platforms/info.ts";
import { contrast, finishOwnHtml, htmlToText, normaliseColor, previewHtml, renderNewsletter } from "./layout.ts";
import { badLinks, findLinks, findPlaceholders, missingPictures, requiredParts } from "./checks.ts";

const look: Look = {
  businessName: "Harbour Lane Bakery",
  postalAddress: "12 Harbour Lane, 0123 Exampletown",
  reason: "You get this email because you signed up in our shop.",
  logoUrl: null,
  color: "#b4532a",
};

// The bakery text from the design mock (spec/mock/copy_ship.json).
const bakery = {
  subject: "A new rye loaf, and a class in February",
  previewText: "On the shelf from today. Twelve places in the class.",
  body: `Hi,

We have been working on a new rye loaf since October, and we have eaten a lot of test loaves. From today it is on the shelf. It is dark and a little sweet, and it keeps for five days.

## Learn to bake it yourself

On Saturday 13 February we hold a morning class in the bakery. There are twelve places. Flour and coffee are included, and you take your own loaf home.

[Book a place](https://harbourlane.example/class)

See you in the shop,
Maria`,
};

const render = (body: string, over: Partial<Look> = {}, platform: PlatformId = "mailchimp", language = "en") =>
  renderNewsletter({ platform, body, subject: "Subject", previewText: "", look: { ...look, ...over }, language });

/** What is between the content cell's start and the footer. */
const content = (html: string) => html.split("word-wrap:break-word;\">")[1].split("border-top:1px solid #d9d3ca;font-family")[0];

for (const platform of PLATFORM_IDS) {
  Deno.test(`golden: the bakery newsletter on ${platform}`, () => {
    const out = renderNewsletter({ platform, ...bakery, look, language: "en" });
    const tags = PLATFORM_INFO[platform].tags;
    assertEquals(out.buttons, 1);
    assertEquals(out.picturesToAdd, []);
    assertStringIncludes(out.html, `href="${tags.unsubscribe}"`);
    if (tags.view) assertStringIncludes(out.html, `href="${tags.view}"`);
    else assert(!out.html.includes("View in browser"));
    assertStringIncludes(out.html, "Harbour Lane Bakery, 12 Harbour Lane, 0123 Exampletown");
    // What we add carries its mark, so that it can be found again.
    assertStringIncludes(out.html, '<tr class="nl-footer nl-footer-full" data-nl="footer-full">');
    assertStringIncludes(out.html, '<div class="nl-preheader" data-nl="preheader" style="display:none;');
    assertStringIncludes(out.html, "You get this email because you signed up in our shop.");
    assertStringIncludes(out.html, '<html lang="en" dir="ltr"');
    assertStringIncludes(out.html, "Learn to bake it yourself</h2>");
    assertStringIncludes(out.html, "A new rye loaf, and a class in February</h1>");
    assertStringIncludes(out.html, "See you in the shop,<br>Maria");
    assertEquals(requiredParts(out.html, platform, look.postalAddress), { unsubscribeLink: true, postalAddress: true });
    assertEquals(findLinks(out.html, platform), [
      { label: "Book a place", url: "https://harbourlane.example/class", host: "harbourlane.example", button: true },
    ]);
    assertEquals(findPlaceholders(out.text), []);
    assertStringIncludes(out.text, `Unsubscribe: ${tags.unsubscribe}`);
    assertStringIncludes(out.text, "Book a place (https://harbourlane.example/class)");
    assert(!out.text.includes("On the shelf from today"), "the preheader is not part of the text");
    assert(new TextEncoder().encode(out.html).length < 12_000);
    for (const never of ["sent with", "mcpemails", "<script", "<style"]) assert(!out.html.toLowerCase().includes(never));
  });
}

Deno.test("headings: one h1, the subject when the text has none", () => {
  const out = content(render("# One\n\n# Two\n\n### Three").html);
  assertEquals(out.match(/<h1/g)?.length, 1);
  assertEquals(out.match(/<h2/g)?.length, 2);
  assert(!out.includes("Subject"));
});

Deno.test("buttons: a link alone, several in a row, never in a sentence, list or box", () => {
  const out = render("[One](https://a.test)\n[Two](https://b.test)\n\n**[Three](https://c.test)**\n\nRead [this](https://d.test) now.\n\n- [four](https://e.test)\n\n> [five](https://f.test)");
  assertEquals(out.buttons, 3);
});

Deno.test("pictures, linked pictures and slots", () => {
  const out = render("![A loaf](https://img.test/a.jpg)\n\n[![B](https://img.test/b.png)](https://shop.test)\n\n![What it shows]()\n\n![Second one]\n\n![Plain http](http://img.test/c.jpg)");
  assertStringIncludes(out.html, 'src="https://img.test/a.jpg" width="552" alt="A loaf"');
  assertStringIncludes(out.html, '<a href="https://shop.test"><img');
  assertEquals(out.picturesToAdd, ["What it shows", "Second one", "Plain http"]);
  assertEquals(missingPictures(out.html), out.picturesToAdd);
  // A platform that drops data attributes keeps the class, and the other way round.
  assertEquals(missingPictures(out.html.replace(/ data-(nl|alt)="[^"]*"/g, "")), out.picturesToAdd);
  assertEquals(missingPictures(out.html.replace(/ class="nl-picture-slot"/g, "")), out.picturesToAdd);
});

Deno.test("raw HTML is text, and platform template code cannot run", () => {
  const body = "<script>alert(1)</script>\n\nUse *|FNAME|* or {{ name }} or {% if %} or [[data:x]] or {$name} or {{first_name|there}} <img src=x onerror=y>\n\n[x {{a}}](https://a.test/{{b}})";
  for (const platform of PLATFORM_IDS) {
    const out = renderNewsletter({ platform, body, subject: "{{ subject }} *|X|*", previewText: "[[x]] {$y}", look: { ...look, businessName: "{% x %}", reason: "" }, language: "en" });
    const tags = PLATFORM_INFO[platform].tags;
    let rest = out.html + out.text;
    for (const tag of [tags.unsubscribe, tags.view]) if (tag) rest = rest.split(tag).join("");
    assert(!/\*\||\|\*|\{\{|\{%|\[\[|\{\$/.test(rest), `${platform}: ${rest.match(/.{20}(\*\||\|\*|\{\{|\{%|\[\[|\{\$).{20}/)?.[0]}`);
    assert(!out.html.includes("<script") && !out.html.includes("<img src=x"));
    assertStringIncludes(out.html, "&lt;script&gt;");
    assertStringIncludes(out.html.replaceAll("\u200c", ""), "{{ name }}");
  }
});

Deno.test("only https, mailto and tel become working links; a script never does", () => {
  const out = render("[a](javascript:alert(1)) [b](data:text/html,x) [c](mailto:a@b.test) [d](tel:+4722000000) [e](https://x.test/a_(b)) [f](https://x.test/\"onmouseover=\"z)");
  assert(!/javascript:|data:text/.test(out.html));
  assertStringIncludes(out.html, 'href="mailto:a@b.test"');
  assertStringIncludes(out.html, 'href="tel:+4722000000"');
  assertStringIncludes(out.html, 'href="https://x.test/a_(b)"');
  assert(!out.html.includes('"onmouseover'));
});

Deno.test("emphasis, escapes and bare addresses", () => {
  const out = content(render("**bold** and *italic* and ***both*** and snake_case_name \\*not\\* 2 * 3 see https://x.test/a.").html);
  assertStringIncludes(out, "<strong>bold</strong> and <em>italic</em> and ");
  assertStringIncludes(out, "both");
  assertStringIncludes(out, "snake_case_name *not* 2 * 3 see <a href=\"https://x.test/a\"");
});

Deno.test("lists, box and line", () => {
  const out = content(render("Intro:\n- one\n- two\n\n1. first\n\n> **Hours**\n>\n> Open 8 to 14.\n\n---\n\nThe class is on\n13. February.").html);
  assertEquals(out.match(/<li /g)?.length, 3);
  assertStringIncludes(out, "<ol ");
  assertStringIncludes(out, "border-left:4px solid #b4532a");
  assertStringIncludes(out, "<hr ");
  assertStringIncludes(out, "The class is on<br>13. February.");
});

Deno.test("footer words follow the language, right-to-left is mirrored", () => {
  assertStringIncludes(render("Hei", { reason: "" }, "brevo", "nn-NO").html, "Meld deg av");
  assertStringIncludes(render("Hallo", { reason: "" }, "brevo", "de-AT").html, "Abmelden");
  assertStringIncludes(render("x", {}, "brevo", "zh-TW").html, "取消訂閱");
  assertStringIncludes(render("x", {}, "brevo", "xx").html, "Unsubscribe");
  assertStringIncludes(render("x", { reason: "" }, "brevo", "en").html, "news from Harbour Lane Bakery.");
  const he = render("- א\n\n> ב", {}, "mailjet", "he").html;
  assertStringIncludes(he, '<html lang="he" dir="rtl"');
  assertStringIncludes(he, "padding-right:24px");
  assertStringIncludes(he, "border-right:4px solid");
  assertStringIncludes(he, "text-align:right");
  assertStringIncludes(render("x", {}, "brevo", '"><script>').html, '<html lang="en"');
});

Deno.test("logo or name, and colours that stay readable", () => {
  assertStringIncludes(render("x", { logoUrl: "https://img.test/logo.png" }).html, 'src="https://img.test/logo.png" width="200" alt="Harbour Lane Bakery"');
  assertStringIncludes(render("x").html, "font-weight:bold;text-align:center;\">Harbour Lane Bakery</td>");
  const yellow = render("[Go](https://a.test)", { color: "#ffd400" }).html;
  assertStringIncludes(yellow, "color:#000001");
  assertStringIncludes(yellow, "border:2px solid #");
  const link = /color:(#[0-9a-f]{6});text-decoration:underline;">see/.exec(render("Now [see](https://a.test).", { color: "#f7c6d0" }).html)![1];
  assert(contrast(link, "#ffffff") >= 4.5);
  assertEquals(normaliseColor("#B4532A"), "#b4532a");
  for (const bad of ["red", "#fff", "#12345g", null, 3, "#b4532a;x:y"]) assertEquals(normaliseColor(bad), null);
});

const own = `<!DOCTYPE html><html><head><title>Old</title><link rel="stylesheet" href="https://evil.test/x.css">
<meta http-equiv="refresh" content="0;url=https://evil.test"><style>.a{color:red} @media (max-width:600px){.a{width:100%}}</style>
<style>@import url(https://evil.test/y.css);</style></head>
<body bgcolor="#eeeeee" onload="x()"><script>alert(1)</script><form action="https://evil.test"><input name="p"><button>Go</button>
<table width="600" cellpadding="0" style="border-collapse:collapse;background:url(https://evil.test/z.png)"><tr><td class="a" style="padding:10px;color:#333;position:fixed" onclick="x()">
<h1>Sale</h1><a href="javascript:alert(1)">bad</a> <a href=" https://shop.test/sale ">Shop</a><iframe src="https://evil.test"></iframe>
<img src="https://img.test/p.png" width="1" onerror=alert(1)><img src="data:image/png;base64,AAAA" alt="A cake"><svg><a href="https://evil.test">s</a></svg>
<!--[if mso]><a href="https://evil.test">o</a><![endif]--></td></tr></table></form></body></html>`;

Deno.test("own HTML keeps its look and loses what can act; only missing parts are added", () => {
  const out = finishOwnHtml({ platform: "brevo", html: own, subject: "S", previewText: "Peek", look, language: "en" });
  assert(!/<script|<form|<input|<button|<iframe|<svg|onload|onclick|onerror|javascript:|evil\.test|position:|<link|http-equiv/i.test(out.html), out.html);
  assertStringIncludes(out.html, "<style>.a{color:red} @media (max-width:600px){.a{width:100%}}</style>");
  assertStringIncludes(out.html, 'style="padding: 10px; color: #333"');
  assertStringIncludes(out.html, 'bgcolor="#eeeeee"');
  assertStringIncludes(out.html, 'href="https://shop.test/sale"');
  assertStringIncludes(out.html, 'href="{{ unsubscribe }}"');
  assertStringIncludes(out.html, "12 Harbour Lane, 0123 Exampletown");
  assert(!out.html.includes("because you signed up"));
  assertEquals(out.picturesToAdd, ["A cake"]);
  assertEquals(requiredParts(out.html, "brevo", look.postalAddress), { unsubscribeLink: true, postalAddress: true });
});

Deno.test("own HTML that has everything gets nothing added, hidden parts do not count", () => {
  const full = `<p>Hi</p><p>12 Harbour Lane,<br>0123 Exampletown</p><a href="*|UNSUB|*">Stop</a>`;
  const out = finishOwnHtml({ platform: "mailchimp", html: full, subject: "S", previewText: "", look, language: "en" });
  assertEquals(out.html.match(/\*\|UNSUB\|\*/g)?.length, 1);
  assertEquals(out.html.match(/Harbour Lane/g)?.length, 1);
  const hidden = `<div style="display:none">${full}</div><!-- ${full} -->`;
  const fixed = finishOwnHtml({ platform: "mailchimp", html: hidden, subject: "S", previewText: "", look, language: "en" });
  assertEquals(fixed.html.match(/\*\|UNSUB\|\*/g)?.length, 2);
  assertEquals(requiredParts(fixed.html, "mailchimp", look.postalAddress), { unsubscribeLink: true, postalAddress: true });
});

Deno.test("a comment only Outlook reads may hold layout, never words", () => {
  const sent = (piece: string) =>
    finishOwnHtml({ platform: "brevo", html: `<p>Hi</p>${piece}<p>Bye</p>`, subject: "S", previewText: "", look, language: "en" }).html;
  const kept = [
    '<!--[if mso]><table role="presentation" cellpadding="0" width="600" align="center"><tr><td style="padding:0;border:none;"><![endif]-->',
    "<!--[if mso]></td></tr></table><![endif]-->",
    "<!--[if (gte mso 9)|(IE)]>\n  <TABLE><TR><TD>\n<![endif]-->",
    "<!--[IF MSO]><br/><center><div></div></center><![ENDIF]-->",
  ];
  for (const piece of kept) assertStringIncludes(sent(piece), piece);
  const removed = [
    "<!--[if mso]>any words<![endif]-->",
    "<!--[if mso]><table><tr><td><![endif] any words-->",
    "<!--[if mso]><table></table>any words<![endif]-->",
    "<!--[if mso]>any&#32;words<![endif]-->",
    "<!--[if mso]>&nbsp;<![endif]-->",
    "<!--[if mso]>\nany words\n<![endif]-->",
    "<!--[if any words]>x<![endif]-->",
    '<!--[if mso]><v:roundrect href="https://evil.test">any words</v:roundrect><![endif]-->',
    "<!--[if mso]><v:rect></v:rect><![endif]-->",
    '<!--[if mso]><td title="any words"><![endif]-->',
    '<!--[if mso]><td class="<b>any words</b>"><![endif]-->',
    '<!--[if mso]><td background="https://evil.test/a.png"><![endif]-->',
    '<!--[if mso]><td style="background:URL (https://evil.test/a.png)"><![endif]-->',
    '<!--[if mso]><td style="background:&#117;rl(https://evil.test/a.png)"><![endif]-->',
    '<!--[if mso]><div style="display: none"><![endif]-->',
    "<!--[if mso]><!-- any words --><![endif]-->",
    "<!--[if mso]><table><![endif]--!> any words <![endif]-->",
    "<!-->[if mso]><table><![endif]-->",
    "<!--[if mso]><tdx><![endif]-->",
    "<!--[if !mso]>any words<![endif]-->",
  ];
  for (const piece of removed) {
    const html = sent(piece);
    const inside = html.slice(html.indexOf("<p>Hi</p>"), html.indexOf("<p>Bye</p>"));
    assert(!/<!--|evil|roundrect/.test(inside), `${piece} -> ${inside}`);
  }
  // A comment that never ends takes the rest with it.
  assert(!sent("<!--[if mso]><table> any words").includes("any words"));
});

Deno.test("the everything-but-Outlook markers stay in pairs and what is between is cleaned", () => {
  const sent = (html: string) => finishOwnHtml({ platform: "brevo", html, subject: "S", previewText: "", look, language: "en" }).html;
  const [open, close] = ["<!--[if !mso]><!-->", "<!--<![endif]-->"];
  const out = sent(`${open}<p onclick="x()">Web</p><script>x</script><!--[if mso]>words<![endif]-->${close}`);
  assertStringIncludes(out, `${open}<p>Web</p>${close}`);
  for (const lone of [`${open}<p>Web</p>`, `<p>Web</p>${close}`, `${open}<p>Web</p><svg>${close}</svg>`]) {
    assert(!/\[if|endif/.test(sent(lone).split("<body")[1]), lone);
  }
});

Deno.test("HTML sent back gets one footer, with the address of today", () => {
  const input = { platform: "brevo" as const, subject: "S", previewText: "", language: "en" };
  const first = finishOwnHtml({ ...input, html: "<p>Hi</p>", look });
  assertStringIncludes(first.html, 'data-nl="footer"');
  const fromBody = (html: string) => html.slice(html.indexOf("<p>Hi</p>"));
  assertEquals(fromBody(finishOwnHtml({ ...input, html: first.html, look }).html), fromBody(first.html));
  const moved = { ...look, postalAddress: "1 New Street, 0456 Exampletown" };
  const count = (html: string, s: string) => html.split(s).length - 1;
  for (const html of [first.html, first.html.replace(' data-nl="footer"', ""), first.html.replace(' class="nl-footer"', "")]) {
    const again = finishOwnHtml({ ...input, html: html.replace("<p>Hi</p>", "<p>Hello</p>"), look: moved }).html;
    assertEquals([count(again, "Harbour Lane,"), count(again, "New Street"), count(again, "{{ unsubscribe }}")], [0, 1, 1]);
    assertStringIncludes(again, "<p>Hello</p>");
  }
  // Both marks gone: the old footer cannot be told apart, so there are two addresses, never none.
  const bare = first.html.replace(' data-nl="footer"', "").replace(' class="nl-footer"', "");
  const two = finishOwnHtml({ ...input, html: bare, look: moved }).html;
  assertEquals([count(two, "12 Harbour Lane"), count(two, "New Street")], [1, 1]);
  // The preview shows what is there, footer included.
  assertStringIncludes(previewHtml(first.html, "brevo"), "12 Harbour Lane");
});

Deno.test("the footer mark removes the marked table and nothing more", () => {
  const sent = (html: string) => finishOwnHtml({ platform: "brevo", html, subject: "S", previewText: "", look, language: "en" }).html;
  const mark = '<table data-nl="footer">';
  assertStringIncludes(sent(`<p>A</p>${mark}<tr><td><table></table>old</td></tr></table><p>B</p>`), "<p>A</p><p>B</p>");
  // Never closed, closed by a parent, or not a table: it stays, with all that follows.
  for (const html of [`${mark}<tr><td>kept`, `<div>${mark}<tr><td>kept</div>`, '<div data-nl="footer">kept</div>']) {
    assertStringIncludes(sent(`${html}<p>B</p>`), "kept");
  }
});

Deno.test("HTML sent back gets the preview line of today, or none", () => {
  const input = { platform: "brevo" as const, subject: "S", look, language: "en" };
  const first = finishOwnHtml({ ...input, html: "<p>Hi</p>", previewText: "Old peek" }).html;
  assertStringIncludes(first, 'class="nl-preheader" data-nl="preheader"');
  for (const html of [first, first.replace(' data-nl="preheader"', ""), first.replace(' class="nl-preheader"', "")]) {
    const changed = finishOwnHtml({ ...input, html, previewText: "New peek" }).html;
    assertEquals([changed.includes("Old peek"), changed.split("New peek").length - 1], [false, 1]);
    assert(!finishOwnHtml({ ...input, html, previewText: "" }).html.includes("Old peek"));
  }
  // Only a marked element closed by its own tag goes.
  const unclosed = '<div data-nl="preheader">kept<p>B</p>';
  assertStringIncludes(finishOwnHtml({ ...input, html: unclosed, previewText: "" }).html, "kept");
});

Deno.test("the Markdown layout sent back as own HTML gets one full footer, with the address of today", () => {
  const made = renderNewsletter({ platform: "mailchimp", ...bakery, look, language: "en" });
  const moved = { ...look, postalAddress: "1 New Street, 0456 Exampletown" };
  const back = (html: string) =>
    finishOwnHtml({ platform: "mailchimp", html, subject: "S", previewText: bakery.previewText, look: moved, language: "en" });
  const count = (html: string, s: string) => html.split(s).length - 1;
  let html = made.html;
  // Twice over: the footer put back is as full as the one taken out.
  for (let round = 0; round < 2; round++) {
    html = back(html).html;
    assertEquals(
      ["12 Harbour Lane,", "New Street", "*|UNSUB|*", "*|ARCHIVE|*", "because you signed up", "Twelve places in the class."]
        .map((s) => count(html, s)),
      [0, 1, 1, 1, 1, 1],
    );
  }
});

Deno.test("what only other mail apps than Outlook show does not count as there", () => {
  const only = `<p>Hi</p><!--[if !mso]><!--><p>12 Harbour Lane, 0123 Exampletown</p><a href="{{ unsubscribe }}">Stop</a><!--<![endif]-->`;
  const out = finishOwnHtml({ platform: "brevo", html: only, subject: "S", previewText: "", look, language: "en" });
  assertEquals(out.html.split("{{ unsubscribe }}").length - 1, 2);
  assertStringIncludes(out.html, 'data-nl="footer"');
  // Everybody else still reads it, so the text has it.
  assertEquals(out.text.split("12 Harbour Lane,").length - 1, 2);
});

Deno.test("htmlToText", () => {
  const text = htmlToText('<head><style>x{}</style></head><div style="display:none">peek</div><h1>Title</h1><p>A<br>B <a href="https://a.test">link</a></p><ul><li>one</li></ul><p><a href="{{ unsubscribe }}">Unsubscribe</a> | <a href="{{ mirror }}">View</a></p>*|REWARDS|*');
  assertEquals(text, "Title\n\nA\nB link (https://a.test)\n\n- one");
});

Deno.test("previewHtml opens nothing and reads tags as words", () => {
  const { html } = renderNewsletter({ platform: "mailchimp", ...bakery, look, language: "en" });
  const out = previewHtml(html + '<p onclick="a()">*|LIST:ADDRESSLINE|*</p><form><input></form><meta http-equiv="refresh" content="0"><script>x</script>', "mailchimp");
  assert(!/ href=|onclick|<form|<input|<script|http-equiv="refresh"|<!--|\*\|LIST/i.test(out), out);
  assertStringIncludes(out, 'data-href="https://harbourlane.example/class"');
  assertStringIncludes(out, "(postal address)");
});

Deno.test("hostile input finishes quickly", () => {
  const nasty = ["[", "*", "_a ", "**a ", "[a](", "![", "> ", "<", "<a ", '<a href="', "<!--", "((", "- x\n", "{{", "https://", "`", "\\", "]("]
    .map((s) => s.repeat(Math.ceil(40_000 / s.length)).slice(0, 40_000));
  nasty.push("[".repeat(20_000) + "]".repeat(20_000), "[".repeat(5) + "a](u)".repeat(8000), "1 ".repeat(20_000));
  for (const body of nasty) {
    for (const run of [
      () => render(body),
      () => finishOwnHtml({ platform: "brevo", html: body, subject: "S", previewText: "p", look, language: "en" }),
      () => previewHtml(body, "brevo"),
    ]) {
      const started = performance.now();
      run();
      const took = performance.now() - started;
      assert(took < 200, `${took.toFixed(0)} ms for ${JSON.stringify(body.slice(0, 20))}`);
    }
  }
});

Deno.test("only Mailchimp readback accepts the exact generated footer and recipient label", () => {
  const footer = '<a href="mailto:*|EMAIL|*">*|EMAIL|*</a><a href="*|ABOUT_LIST|*">why</a><a href="*|UPDATE_PROFILE|*">profile</a>';
  const read = { readback: true };
  assertEquals(findLinks(footer, "mailchimp", read), []);
  assertEquals(findPlaceholders(htmlToText(footer, "mailchimp")), []);
  assertEquals(findLinks(footer, "brevo", read).length, 3);
  assertEquals(findLinks(footer, "mailchimp").length, 3);
  assertEquals(findPlaceholders(htmlToText(footer)), ["*|EMAIL|*"]);
  const changed = '<a href="*|UPDATE_PROFILE|*/extra">profile</a><a href="mailto:*|EMAIL|*">[price]</a>';
  assertEquals(badLinks(findLinks(changed, "mailchimp", read)), ["*|UPDATE_PROFILE|*/extra"]);
  assertEquals(findPlaceholders(htmlToText(footer + changed, "mailchimp")), ["[price]"]);
  assertEquals(requiredParts(footer, "mailchimp", "").unsubscribeLink, false);
});
