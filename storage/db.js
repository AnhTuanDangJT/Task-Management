const mongoose = require('mongoose');

async function cleanupStaleIndexes() {
  try {
    const usersCollection = mongoose.connection.collection('users');
    const indexes = await usersCollection.indexes();

    for (const index of indexes) {
      if (index.key?.publicId) {
        await usersCollection.dropIndex(index.name);
        console.log(`Dropped stale users index: ${index.name}`);
      }
    }
  } catch (error) {
    if (error.code !== 27 && error.codeName !== 'IndexNotFound') {
      console.warn('Index cleanup warning:', error.message);
    }
  }
}

async function connectDB() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error('MONGODB_URI is not defined in environment variables');
  }

  try {
    await mongoose.connect(uri);
    await cleanupStaleIndexes();
    console.log('MongoDB connected');
  } catch (error) {
    console.error('MongoDB connection error:', error.message);
    process.exit(1);
  }
}

module.exports = connectDB;
