'use strict';

const net = require('node:net');
const createAedes = require('aedes');

function startBroker(options = {}) {
  const host = options.host || '127.0.0.1';
  const port = options.port ?? 1883;
  const silent = options.silent === true;

  const aedes = createAedes();
  const server = net.createServer(aedes.handle);
  let closePromise = null;

  function close() {
    if (closePromise) return closePromise;
    // Stop accepting connections and disconnect existing clients together.
    // Waiting for TCP close before closing Aedes deadlocks with active clients.
    closePromise = Promise.all([
      new Promise((resolve) => {
        try { server.close(() => resolve()); } catch { resolve(); }
      }),
      new Promise((resolve) => aedes.close(() => resolve())),
    ]).then(() => undefined);
    return closePromise;
  }

  return new Promise((resolve, reject) => {
    function onStartupError(error) {
      server.removeListener('listening', onListening);
      try {
        server.close();
      } catch (closeError) {
        // server was never listening
      }
      aedes.close(() => reject(error));
    }

    function onListening() {
      server.removeListener('error', onStartupError);

      const address = server.address();
      const actualPort = address && typeof address === 'object' ? address.port : port;

      if (!silent) {
        console.log(`[BROKER] Listening on mqtt://${host}:${actualPort}`);
      }

      server.on('error', (error) => {
        if (!silent) console.error('[BROKER] Error:', error.message);
      });

      aedes.on('clientError', (client, error) => {
        if (!silent) console.error('[BROKER] Client error:', error.message);
      });

      resolve({
        aedes,
        server,
        host,
        port: actualPort,
        url: `mqtt://${host}:${actualPort}`,
        close,
      });
    }

    server.once('listening', onListening);
    server.once('error', onStartupError);
    server.listen(port, host);
  });
}

if (require.main === module) {
  startBroker({ port: 1883 })
    .then((broker) => {
      const shutdown = () => {
        broker.close().then(() => process.exit(0));
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    })
    .catch((error) => {
      console.error('[BROKER] Failed to start:', error.message);
      process.exit(1);
    });
}

module.exports = { startBroker };
