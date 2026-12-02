const mongoose = require('mongoose');
const { ensureDnsForUri } = require('./dns');

const connectDB = async () => {
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/stockflow_pos';

  await ensureDnsForUri(uri);

  mongoose.set('strictQuery', true);

  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10000,
  });

  console.log(`[database] connected to ${mongoose.connection.host}/${mongoose.connection.name}`);

  mongoose.connection.on('disconnected', () => {
    console.warn('[database] disconnected');
  });

  mongoose.connection.on('error', (error) => {
    console.error('[database] connection error:', error.message);
  });
};

module.exports = connectDB;
