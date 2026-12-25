import mongoose from 'mongoose';

const connectDB = async () => {
  if (!process.env.MONGO_URI) {
    console.error(
      '\nMONGO_URI is not set. edtech-backend/.env is missing or incomplete.' +
        '\nCopy .env.example to .env, fill in your values, and restart.\n'
    );
    process.exit(1);
  }

  try {
    const conn = await mongoose.connect(process.env.MONGO_URI, {
      serverSelectionTimeoutMS: 5000, // Fast 5s timeout for server selection
      socketTimeoutMS: 10000,
      // Opening a socket to Atlas costs ~3-4s (SRV lookup + TLS + auth), and the driver
      // opens one lazily per concurrent operation. Paid inside a request, that alone can
      // blow the frontend's 8s API_TIMEOUT. Keeping a floor of warm sockets moves the
      // handshake off the request path: the pool re-establishes them in the background.
      minPoolSize: 5,
      maxPoolSize: 20,
      maxIdleTimeMS: 0, // never retire an idle socket, or the cost comes back after a quiet spell
    });
    console.log(`MongoDB Connected: ${conn.connection.host}`);
  } catch (error) {
    console.error(`Error connecting to MongoDB: ${error.message}`);
    // Don't exit process in dev, allow server to run with fallback handling
  }
};

export default connectDB;
