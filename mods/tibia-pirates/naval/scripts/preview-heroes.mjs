import { createShipWarsServer } from '../server.mjs';

const app = createShipWarsServer({ oceanSandbox: true });
const address = await app.listen(Number(process.env.SHIP_WARS_PORT ?? 0), '127.0.0.1');
console.log(`Five rigged pirates: http://127.0.0.1:${address.port}/web/hero-review.html`);
console.log('Local in-memory appearance review. No saved career or account changes.');
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => app.close().then(() => process.exit()));
