import { assertEquals } from "jsr:@std/assert@1";
import { deadLinks } from "./links.ts";
import type { ReviewedLink } from "./views.ts";

const link = (url: string): ReviewedLink => ({ url, label: "x", host: "", button: false });

Deno.test("only 404, 410 and no such host are dead; each link is asked once", async () => {
  const asked: string[] = [];
  const answers: Record<string, number | [number, string] | Error> = {
    "HEAD https://ok.test/": 200,
    "HEAD https://gone.test/": 410,
    "GET https://gone.test/": 410,
    "HEAD https://nohead.test/": 405,
    "GET https://nohead.test/": 200,
    "HEAD https://missing.test/": 404,
    "GET https://missing.test/": 404,
    "HEAD https://broken.test/": 500,
    "GET https://broken.test/": 503,
    "HEAD https://nodns.test/": new TypeError("error sending request: dns error: failed to lookup address information"),
    "HEAD https://slow.test/": new DOMException("timed out", "TimeoutError"),
    "GET https://slow.test/": new DOMException("timed out", "TimeoutError"),
    "HEAD https://moved.test/": [301, "https://internal.test/"],
    "GET https://moved.test/": [301, "https://internal.test/"],
  };
  const fake = ((url: string, init: RequestInit) => {
    const key = `${init.method} ${url}`;
    asked.push(key);
    const answer = answers[key];
    if (answer === undefined) throw new Error(`asked ${key}`);
    if (answer instanceof Error) return Promise.reject(answer);
    const [status, location] = Array.isArray(answer) ? answer : [answer, null];
    return Promise.resolve(new Response(null, { status, headers: location ? { location } : {} }));
  }) as typeof fetch;
  const links = ["https://ok.test/", "https://ok.test/", "https://gone.test/", "https://nohead.test/", "https://missing.test/", "https://broken.test/", "https://nodns.test/", "https://slow.test/", "https://moved.test/", "https://private.test/", "mailto:a@b.test", "https://ok.test:8443/", "#"];
  const dead = await deadLinks(links.map(link), {
    fetch: fake,
    hostAllowed: (host) => Promise.resolve(!["private.test", "internal.test"].includes(host)),
  });
  assertEquals(dead, ["https://gone.test/", "https://missing.test/", "https://nodns.test/"]);
  assertEquals(asked.filter((a) => a === "HEAD https://ok.test/").length, 1);
});
