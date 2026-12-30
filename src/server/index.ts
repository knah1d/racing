import { SERVER_PORT } from '../net/protocol.ts';
import { createServer } from './server.ts';

// Hosting services choose the port and expect the server to be reachable from outside.
const hosted = process.env.PORT;
const port = Number(hosted ?? SERVER_PORT);
const host = process.env.HOST ?? (hosted ? '0.0.0.0' : '127.0.0.1');
await createServer().listen(port, host);
console.log(`Race server listening on ${host}:${port}`);
