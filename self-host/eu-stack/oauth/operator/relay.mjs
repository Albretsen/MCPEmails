// SSH can forward only to the existing private test port. Forward TLS bytes
// without terminating TLS, only while the operator holds the SSH session.
import { createServer, connect } from 'node:net';
const server = createServer(client => {
  const worker = connect(19443, '127.0.0.1');
  const close = () => {
    client.destroy();
    worker.destroy();
  };
  for (const peer of [client, worker]) {
    peer.on('error', close);
    peer.on('close', close);
  }
  client.pipe(worker).pipe(client);
});
server.maxConnections = 8;
server.listen(18443, '127.0.0.1');
process.stdin.once('end', () => process.exit(0));
process.stdin.resume();
setTimeout(() => process.exit(1), 600000);
