// Validation of operator-supplied inventory, not independent attestation.
// No DNS lookup or Cloud API calls unless explicitly running --germany.
import { execFileSync } from "node:child_process";
import { networkInterfaces } from "node:os";
import { resolve4, resolve6, resolveCname } from "node:dns/promises";
import { isIPv4 } from "node:net";
import { strict as assert } from "node:assert";

function validate(s, addresses, ipv4, ipv6, aliases) {
  const where = s.datacenter?.location ?? s.location;
  const ip = s.public_net?.ipv4?.ip;
  if (
    s.name !== "eu-core-staging" || s.status !== "running" ||
    where?.country !== "DE" ||
    !["fsn1", "nbg1"].includes(where.name) || !isIPv4(ip) ||
    !addresses.includes(ip) ||
    ipv4.length !== 1 || ipv4[0] !== ip || ipv6.length || aliases.length
  ) throw Error("Unverified German staging host or indirect DNS");
  return [where.name, ip];
}
if (process.argv[2] === "--test") {
  const ip = "192.0.2.1";
  const s = {
    name: "eu-core-staging",
    status: "running",
    location: { country: "DE", name: "fsn1" },
    public_net: { ipv4: { ip } },
  };
  const check = (
    over = {},
    addresses = [ip],
    a = [ip],
    aaaa = [],
    aliases = [],
  ) => validate({ ...s, ...over }, addresses, a, aaaa, aliases);
  assert.deepEqual(check(), ["fsn1", ip]);
  for (
    const args of [
      [{ name: "not-staging" }],
      [{ location: { country: "US", name: "iad1" } }],
      [{}, []],
      [{}, [ip], ["192.0.2.2"]],
      [{}, [ip], [ip], ["::1"]],
      [{}, [ip], [ip], [], ["proxy.example"]],
    ]
  ) assert.throws(() => check(...args));
} else if (process.argv[2] === "--germany") {
  const hostname = "eu-core-staging.mcpemails.com";
  const server = JSON.parse(
    execFileSync("hcloud", [
      "--endpoint",
      "https://api.hetzner.cloud/v1",
      "server",
      "describe",
      "eu-core-staging",
      "-o",
      "json",
    ], { stdio: ["ignore", "pipe", "ignore"] }),
  );
  const absent = (err) => {
    if (err.code === "ENODATA") return [];
    throw err;
  };
  const [a, aaaa, aliases] = await Promise.all([
    resolve4(hostname),
    resolve6(hostname).catch(absent),
    resolveCname(hostname).catch(absent),
  ]);
  const local = Object.values(networkInterfaces()).flat().filter((a) =>
    !a.internal
  ).map((a) => a.address);
  console.log(validate(server, local, a, aaaa, aliases).join(" "));
} else process.exitCode = 1;
