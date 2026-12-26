import 'dotenv/config';
import mongoose from 'mongoose';
import app from './app.js';

const port = Number(process.env.PORT || 4000);
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error('JWT_SECRET must be set to a random value of at least 32 characters.');
  process.exit(1);
}
if (!process.env.MONGODB_URI) {
  console.error('MONGODB_URI is required. Copy Backend/.env.example and configure a database URI.');
  process.exit(1);
}

try {
  await mongoose.connect(process.env.MONGODB_URI, { autoIndex: process.env.NODE_ENV !== 'production' });
  app.listen(port, () => console.log(`Rashid Golo API listening on port ${port}`));
} catch (error) {
  console.error('Unable to connect to MongoDB:', error.message);
  process.exit(1);
}
