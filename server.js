require('dotenv').config();

const mongoose = require('mongoose');
const app = require('./src/app');
const connectDB = require('./src/config/db');
const ensureInitialAdmin = require('./src/config/bootstrapAdmin');

const PORT = Number(process.env.PORT) || 5000;

const start = async () => {
  try {
    await connectDB();
    await ensureInitialAdmin();
    const server = app.listen(PORT, () => {
      console.log(`[server] StockFlow POS running at http://localhost:${PORT}`);
    });

    const shutdown = (signal) => {
      console.log(`\n[server] ${signal} received. Shutting down...`);
      server.close(async () => {
        await mongoose.disconnect().catch(() => {});
        process.exit(0);
      });
      setTimeout(() => process.exit(1), 5000).unref();
    };

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
  } catch (error) {
    console.error('[server] failed to start:', error.message);
    console.error('Check that MongoDB is running and MONGODB_URI in .env is correct.');
    process.exit(1);
  }
};

process.on('unhandledRejection', (reason) => {
  console.error('[unhandled rejection]', reason);
});

start();
