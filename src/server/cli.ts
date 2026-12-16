#!/usr/bin/env node
import path from 'node:path';
import open from 'open';
import { createServer } from './server.js';

const webDir = path.join(import.meta.dirname, '../web');
const port = Number(process.env.PORT) || 3210;
const url = `http://127.0.0.1:${port}`;

createServer(webDir).listen(port, '127.0.0.1', () => {
  console.log(`agentground running at ${url}`);
  open(url).catch(() => {});
});
