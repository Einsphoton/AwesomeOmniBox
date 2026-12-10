import { serve } from '@hono/node-server';
import { createApp } from './app';
import { config, ensureDirs } from './env';
import { store } from './store';
import { seedBuiltinSources, seedDemoSource } from './services/sources';
import { startSourceAutoUpdater } from './services/updater';

ensureDirs();
if (config.seedDemo) seedDemoSource();
seedBuiltinSources();
startSourceAutoUpdater();
store.flush();

const app = createApp();

serve(
  {
    fetch: app.fetch,
    port: config.port,
    hostname: config.host,
  },
  (info) => {
    console.log('');
    console.log('  ✦  Aurora Hub');
    console.log(`     API   http://${config.host}:${info.port}/api/health`);
    console.log(`     Web   http://${config.host}:${info.port}/`);
    console.log(`     Data  ${config.dataDir}`);
    console.log(`     Mode  ${config.runtime}${config.localOnly ? ' · local' : ''}`);
    console.log('');
  },
);

const shutdown = () => {
  store.flush();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

export { app };
