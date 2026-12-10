/**
 * Android / embedded entry point.
 *
 * Runs the exact same Hub API inside nodejs-mobile, using the inline VM spider
 * runner. The native Android UI talks to it over 127.0.0.1, so local mode and
 * NAS mode share one data model and one set of screens.
 */
import { serve } from '@hono/node-server';
import { createApp } from './app';
import { config, ensureDirs } from './env';
import { store } from './store';
import { seedBuiltinSources, seedDemoSource } from './services/sources';
import { startSourceAutoUpdater } from './services/updater';

process.env.AURORA_RUNTIME = 'inline';
process.env.AURORA_LOCAL_ONLY = '1';

process.on('uncaughtException', (error) => {
  console.error('[aurora-mobile] uncaughtException', error);
});
process.on('unhandledRejection', (error) => {
  console.error('[aurora-mobile] unhandledRejection', error);
});

ensureDirs();
if (config.seedDemo) seedDemoSource();
seedBuiltinSources();
startSourceAutoUpdater();
store.flush();

const app = createApp();
const port = Number(process.env.AURORA_PORT || process.env.PORT || 8899);

serve(
  {
    fetch: app.fetch,
    port,
    hostname: '127.0.0.1',
  },
  (info) => {
    console.log(`[aurora-mobile] ready http://127.0.0.1:${info.port} data=${config.dataDir}`);
  },
);
