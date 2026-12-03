require('dotenv').config();
const app = require('./app');
const connectDB = require('./config/db');
const { worker: recoveryWorker } = require('./services/paymentRecoveryWorker');

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  // Connect to MongoDB
  await connectDB();

  // Start the bounded payment recovery worker only when explicitly opted in.
  // Fails safe without crashing the web server if gateway credentials are missing/placeholder,
  // unless RECOVERY_STRICT_STARTUP=true is set.
  if (process.env.ENABLE_PAYMENT_RECOVERY === 'true') {
    try {
      await recoveryWorker.start();
    } catch (err) {
      if (err?.code === 'GATEWAY_CONFIG_INVALID' && process.env.RECOVERY_STRICT_STARTUP !== 'true') {
        console.warn(
          '[paymentRecoveryWorker] Disabled at startup: valid Razorpay gateway credentials are not configured.'
        );
      } else {
        throw err;
      }
    }
  }

  const server = app.listen(PORT, () => {
    console.log(`===============================================`);
    console.log(`🚀 IronForge Gym Server running on port ${PORT}`);
    console.log(`📍 Environment: ${process.env.NODE_ENV || 'development'}`);
    console.log(`🔗 Health Check: http://localhost:${PORT}/api/health`);
    console.log(`===============================================`);
  });

  // Graceful shutdown
  const handleShutdown = async (signal) => {
    console.log(`\nReceived ${signal}. Shutting down gracefully...`);
    try {
      await recoveryWorker.stop();
    } catch (e) {
      // best effort; do not block shutdown
    }
    server.close(() => {
      console.log('HTTP server closed.');
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => handleShutdown('SIGTERM'));
  process.on('SIGINT', () => handleShutdown('SIGINT'));
};

startServer();
