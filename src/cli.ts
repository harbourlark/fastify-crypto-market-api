#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { buildServer } from './server.js';

const require = createRequire(import.meta.url);
const pkg = require('../package.json') as { version: string };

export interface CliConfig {
  port: number;
  host: string;
  cors: boolean;
  help: boolean;
  version: boolean;
}

const HELP_TEXT = `fastify-crypto-market-api v${pkg.version}

Usage:
  fastify-crypto-market-api [options]

Options:
  --port <number>   Port to listen on (default: PORT env or 3000)
  --host <address>  Host interface to bind (default: HOST env or 127.0.0.1)
  --cors            Enable permissive CORS headers (GET, OPTIONS)
  -v, --version     Show package version
  -h, --help        Show this help message
`;

function parsePort(raw: string): number {
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 0 || num > 65535) {
    throw new Error(`Invalid port "${raw}". Expected an integer between 0 and 65535.`);
  }
  return num;
}

export function parseCliArgs(argv: readonly string[]): CliConfig {
  const config: CliConfig = {
    port: process.env.PORT !== undefined ? parsePort(process.env.PORT) : 3000,
    host: process.env.HOST ?? '127.0.0.1',
    cors: false,
    help: false,
    version: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      config.help = true;
    } else if (arg === '-v' || arg === '--version') {
      config.version = true;
    } else if (arg === '--cors') {
      config.cors = true;
    } else if (arg === '--port') {
      const next = argv[++i];
      if (!next) throw new Error('Missing value for --port');
      config.port = parsePort(next);
    } else if (arg.startsWith('--port=')) {
      config.port = parsePort(arg.slice('--port='.length));
    } else if (arg === '--host') {
      const next = argv[++i];
      if (!next) throw new Error('Missing value for --host');
      config.host = next;
    } else if (arg.startsWith('--host=')) {
      config.host = arg.slice('--host='.length);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return config;
}

export async function runCli(argv: readonly string[] = process.argv.slice(2)): Promise<void> {
  let config: CliConfig;
  try {
    config = parseCliArgs(argv);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Error: ${message}\n`);
    console.error(HELP_TEXT);
    process.exit(2);
  }

  if (config.help) {
    console.log(HELP_TEXT);
    return;
  }

  if (config.version) {
    console.log(pkg.version);
    return;
  }

  const app = await buildServer({ logger: true, cors: config.cors });

  const shutdown = async (): Promise<void> => {
    await app.close();
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown();
  });
  process.on('SIGTERM', () => {
    void shutdown();
  });

  const address = await app.listen({ port: config.port, host: config.host });
  console.log(`Fastify Crypto Market API listening on ${address}`);
  console.log(`Swagger UI: ${address}/docs`);
  console.log(`OpenAPI JSON: ${address}/openapi.json`);
  console.log(`Hyperliquid WS: ${address.replace(/^http/, 'ws')}/ws/hyperliquid/mids?coins=BTC,ETH,SOL,HYPE`);
}

function isDirectExecution(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isDirectExecution()) {
  runCli().catch((err: unknown) => {
    console.error(err);
    process.exit(1);
  });
}
