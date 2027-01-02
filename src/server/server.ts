import { fileURLToPath } from 'node:url';
import { matchMaker, Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import express from 'express';
import { ROOM_NAME } from '../net/protocol.ts';
import { RaceRoom } from './room.ts';

/** The built game page. Missing during development, when Vite serves it instead. */
const PAGE = fileURLToPath(new URL('../../dist', import.meta.url));

/** Pages from elsewhere that may open rooms here, such as "https://gorurgari.games,https://www.gorurgari.games". Without any, everybody may. */
const GUESTS = (process.env.ALLOWED_ORIGINS ?? '').split(',').map((origin) => origin.trim()).filter(Boolean);

export function createServer(): Server {
  if (GUESTS.length) {
    matchMaker.controller.getCorsHeaders = (headers) => {
      const origin = headers.get('origin') ?? '';
      return { 'Access-Control-Allow-Origin': GUESTS.includes(origin) ? origin : GUESTS[0], Vary: 'Origin' };
    };
  }
  const server = new Server({
    transport: new WebSocketTransport(),
    greet: false,
    express: (app) => {
      app.disable('x-powered-by');
      // Whoever opens the page at Render is sent to where it lives now; the races stay here. Not for good, so it can be taken back.
      app.use((req, res, next) => (GUESTS.length && req.hostname?.endsWith('.onrender.com') ? res.redirect(302, GUESTS[0] + req.originalUrl) : next()));
      // Built files have a hash in their name, so browsers can keep them forever.
      app.use('/assets', express.static(`${PAGE}/assets`, { immutable: true, maxAge: '1y' }));
      app.use(express.static(PAGE));
    },
  });
  // Players with the same code end up in the same room.
  server.define(ROOM_NAME, RaceRoom).filterBy(['code' as never]);
  return server;
}
