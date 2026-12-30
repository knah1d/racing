import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { ROOM_NAME } from '../net/protocol.ts';
import { RaceRoom } from './room.ts';

export function createServer(): Server {
  const server = new Server({ transport: new WebSocketTransport(), greet: false });
  // Players with the same code end up in the same room.
  server.define(ROOM_NAME, RaceRoom).filterBy(['code' as never]);
  return server;
}
