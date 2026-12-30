import { fileURLToPath } from 'node:url';
import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import express from 'express';
import { ROOM_NAME } from '../net/protocol.ts';
import { RaceRoom } from './room.ts';

/** The built game page. Missing during development, when Vite serves it instead. */
const PAGE = fileURLToPath(new URL('../../dist', import.meta.url));

export function createServer(): Server {
  const server = new Server({
    transport: new WebSocketTransport(),
    greet: false,
    express: (app) => {
      app.disable('x-powered-by');
      // Built files have a hash in their name, so browsers can keep them forever.
      app.use('/assets', express.static(`${PAGE}/assets`, { immutable: true, maxAge: '1y' }));
      app.use(express.static(PAGE));
    },
  });
  // Players with the same code end up in the same room.
  server.define(ROOM_NAME, RaceRoom).filterBy(['code' as never]);
  return server;
}
