import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import mongoSanitize from 'express-mongo-sanitize';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import apiRouter from './routes/api.js';
import resendWebhookRouter from './routes/resendWebhook.js';

const app = express();

const origins = (process.env.FRONTEND_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim()).filter(Boolean);
const allowedOrigins = new Set([...origins, 'https://rashidgolo.co.ke', 'https://www.rashidgolo.co.ke', 'https://rashidgolo-frontend.rashidgolo44.workers.dev', 'http://localhost:5173', 'http://localhost:5175']);

app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'https://res.cloudinary.com', 'https://*.google.com'],
      frameSrc: ["'self'", 'https://www.google.com'],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"]
    }
  }
}));

app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin)) return callback(null, true);
    const error = new Error('Origin is not allowed by CORS.'); error.status = 403; callback(error);
  },
  credentials: true,
  methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'X-Analytics-Session']
}));

app.use('/api/v1/webhooks/resend', express.raw({ type: 'application/json', limit: '2mb' }), resendWebhookRouter);
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use(mongoSanitize());
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

app.get('/health', (_req, res) => res.json({
  status: 'ok',
  service: 'rashid-golo-api',
  timestamp: new Date().toISOString()
}));

app.use('/api/v1/customer', rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false, message: {message:'Too many account requests. Please try again later.'} }));

app.use('/api/v1/auth/login', rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { message: 'Too many login attempts. Try again later.' }
}));

app.use('/api/v1/auth/forgot-password', rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 4,
  standardHeaders: 'draft-7',
  legacyHeaders: false
}));

app.use('/api/v1/auth/accept-invitation', rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false
}));

app.use('/api/v1/auth/reset-password', rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 8,
  standardHeaders: 'draft-7',
  legacyHeaders: false
}));

app.use('/api/v1/enquiries', rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { message: 'Too many enquiries. Please try again later.' }
}));

app.use('/api/v1/orders/quote', rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 6,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { message: 'Too many quote requests. Please try again later.' }
}));

app.use('/api/v1/bookings', rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: 'draft-7',
  legacyHeaders: false
}));

app.use('/api/v1/analytics/events', rateLimit({
  windowMs: 60 * 1000,
  limit: 90,
  standardHeaders: 'draft-7',
  legacyHeaders: false
}));

app.use('/api/v1', apiRouter);

app.use((error, _req, res, _next) => {
  if (error?.code === 11000) {
    return res.status(409).json({
      message: 'A record with that unique value already exists.'
    });
  }

  if (error?.name === 'ValidationError') {
    return res.status(400).json({ message: error.message });
  }

  const status = error.status || 500;

  if (status >= 500) console.error(error);

  return res.status(status).json({
    message: status >= 500
      ? 'An unexpected server error occurred.'
      : error.message
  });
});

app.use((_req, res) => {
  res.status(404).json({ message: 'API route not found.' });
});

export default app;
