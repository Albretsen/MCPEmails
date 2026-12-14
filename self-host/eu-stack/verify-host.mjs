// Run on the operator machine, never transfer cloud credentials to the server.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { isIPv4 } from 'node:net';

function verify(server, firewall, allowed, mtls = false) {
  const location = server.datacenter?.location ?? server.location;
  const net = server.public_net;
  assert.equal(server.name, 'eu-core-staging');
  assert.equal(server.status, 'running');
  assert.equal(location.country, 'DE');
  assert.ok(['fsn1', 'nbg1'].includes(location.name));
  assert.ok(isIPv4(net.ipv4.ip) && isIPv4(allowed));
  assert.ok(!net.ipv6?.ip && !net.floating_ips?.length && !server.private_net?.length);
  assert.equal(firewall.name, 'eu-core-staging-ssh');
  assert.equal(net.firewalls.length, 1);
  assert.equal(net.firewalls[0].id, firewall.id);
  assert.equal(net.firewalls[0].status, 'applied');
  const ports = mtls ? ['22', '443'] : ['22'];
  assert.deepEqual(firewall.rules.map(rule => rule.port).sort(), ports);
  for (const rule of firewall.rules) {
    assert.equal(rule.direction, 'in');
    assert.equal(rule.protocol, 'tcp');
    assert.deepEqual(rule.source_ips, [allowed + '/32']);
  }
  return net.ipv4.ip;
}
function read(resource, name) {
  const env = { ...process.env };
  delete env.HCLOUD_TOKEN;
  return JSON.parse(execFileSync('hcloud', [
    '--context', 'eu-staging', '--endpoint', 'https://api.hetzner.cloud/v1',
    resource, 'describe', name, '-o', 'json',
  ], { env }));
}
if (process.argv[2] === '--test') {
  const s = {
    name: 'eu-core-staging', status: 'running', location: { name: 'fsn1', country: 'DE' },
    public_net: { ipv4: { ip: '192.0.2.2' }, firewalls: [{ id: 77, status: 'applied' }] },
  };
  const fw = {
    id: 77, name: 'eu-core-staging-ssh',
    rules: [{ protocol: 'tcp', direction: 'in', port: '22', source_ips: ['192.0.2.1/32'] }],
  };
  assert.equal(verify(s, fw, '192.0.2.1'), '192.0.2.2');
  const https = { ...fw.rules[0], port: '443' };
  const withTls = rule => ({ ...fw, rules: [rule, ...fw.rules] });
  assert.equal(verify(s, withTls(https), '192.0.2.1', true), '192.0.2.2');
  assert.throws(() => verify(s, withTls(https), '192.0.2.1'));
  for (const bad of [{ port: '80' }, { protocol: 'udp' }, { source_ips: ['0.0.0.0/0'] },
    { source_ips: ['192.0.2.3/32'] }, { source_ips: ['192.0.2.1/32', '::/0'] }]) {
    assert.throws(() => verify(s, withTls({ ...https, ...bad }), '192.0.2.1', true));
  }
  for (const bad of [
    { status: 'starting' }, { name: 'other' }, { location: { country: 'FI' } },
    { public_net: { ...s.public_net, firewalls: [] } },
    { public_net: { ...s.public_net, ipv6: { ip: '2001:db8::' } } },
  ]) assert.throws(() => verify({ ...s, ...bad }, fw, '192.0.2.1'));
  assert.throws(() => verify(s, fw, '192.0.2.3'));
  assert.throws(() => verify(s, { ...fw, rules: [...fw.rules, ...fw.rules] }, '192.0.2.1'));
} else {
  assert.ok(isIPv4(process.argv[2]), 'Pass the approved operator IPv4 address');
  assert.ok(process.argv.length === 3 || (process.argv.length === 4 && process.argv[3] === '--mtls'));
  console.log(verify(read('server', 'eu-core-staging'), read('firewall', 'eu-core-staging-ssh'), process.argv[2], process.argv[3] === '--mtls'));
}
