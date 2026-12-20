import { buildServer } from './server.js';

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';

async function main(): Promise<void> {
  const app = await buildServer({ logger: true });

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

  await app.listen({ port, host });
  console.log(`Fastify Crypto Market API listening on http://${host}:${port}`);
  console.log(`Swagger UI: http://${host}:${port}/docs`);
  console.log(`OpenAPI JSON: http://${host}:${port}/openapi.json`);
  console.log(`Hyperliquid WS: ws://${host}:${port}/ws/hyperliquid/mids?coins=BTC,ETH,SOL,HYPE`);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
