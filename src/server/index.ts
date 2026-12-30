import { SERVER_PORT } from '../net/protocol.ts';
import { createServer } from './server.ts';

const host = process.env.HOST ?? '127.0.0.1';
await createServer().listen(SERVER_PORT, host);
console.log(`Race server listening on ${host}:${SERVER_PORT}`);
