import mongoose from 'mongoose';
import { config } from './env.js';

let listenersRegistered = false;
let isIntentionalDisconnect = false;
let reconnectTimer: NodeJS.Timeout | null = null;
let activeReconnectPromise: Promise<void> | null = null;

const scheduleReconnect = () => {
  if (isIntentionalDisconnect || config.nodeEnv === 'test' || reconnectTimer || activeReconnectPromise) {
    return;
  }
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (isIntentionalDisconnect || mongoose.connection.readyState === 1 || mongoose.connection.readyState === 2) {
      return;
    }
    console.warn('[MongoDB] Attempting controlled background reconnection...');
    activeReconnectPromise = mongoose
      .connect(config.mongodbUri, {
        autoIndex: true,
        maxPoolSize: 15,
        minPoolSize: 2,
        serverSelectionTimeoutMS: 10000,
        connectTimeoutMS: 10000,
        socketTimeoutMS: 45000,
        heartbeatFrequencyMS: 10000,
      })
      .then(() => {
        console.log('[MongoDB] Reconnected cleanly.');
      })
      .catch((err) => {
        console.error('[MongoDB] Reconnect attempt failed:', err?.message || err);
        scheduleReconnect();
      })
      .finally(() => {
        activeReconnectPromise = null;
      });
  }, 5000);
  reconnectTimer.unref();
};

const registerConnectionListeners = () => {
  if (listenersRegistered) return;
  listenersRegistered = true;

  mongoose.connection.on('error', (err) => {
    console.error('[MongoDB] Connection error event:', err?.message || err);
  });

  mongoose.connection.on('disconnected', () => {
    if (!isIntentionalDisconnect) {
      console.warn('[MongoDB] Connection lost unexpectedly.');
      scheduleReconnect();
    }
  });

  mongoose.connection.on('reconnected', () => {
    console.log('[MongoDB] Connection re-established.');
  });
};

export const connectDB = async (): Promise<typeof mongoose> => {
  isIntentionalDisconnect = false;
  registerConnectionListeners();
  try {
    const conn = await mongoose.connect(config.mongodbUri, {
      autoIndex: true,
      maxPoolSize: 15,
      minPoolSize: 2,
      serverSelectionTimeoutMS: 10000,
      connectTimeoutMS: 10000,
      socketTimeoutMS: 45000,
      heartbeatFrequencyMS: 10000,
    });
    console.log(`[MongoDB] Connected to database: ${conn.connection.name} at ${conn.connection.host}`);

    // Clean up legacy demo seed stories in background without blocking cold-start readiness
    void import('../models/Story.js')
      .then(({ Story }) =>
        Story.deleteMany({
          $or: [
            { id: { $in: ['story_varkala', 'story_munnar', 'story_1793971438921'] } },
            { slug: { $in: ['varkala-more-than-just-a-beach', 'munnar-a-weekend-escape', 'my-unforgettable-western-ghats-journey-8921'] } },
            { 'author.id': { $in: ['user_priya', 'user_arjun'] } },
          ],
        })
      )
      .catch(() => {
        // Non-fatal cleanup
      });

    return conn;
  } catch (error) {
    console.error('[MongoDB] Connection error:', error);
    throw error;
  }
};

export const disconnectDB = async (): Promise<void> => {
  isIntentionalDisconnect = true;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  try {
    await mongoose.disconnect();
    console.log('[MongoDB] Disconnected successfully');
  } catch (error) {
    console.error('[MongoDB] Error disconnecting:', error);
  }
};

