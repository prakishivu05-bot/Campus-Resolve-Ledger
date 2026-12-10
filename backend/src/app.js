import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import dotenv from 'dotenv';
import authRoutes from './routes/auth.routes.js';
import complaintRoutes from './routes/complaint.routes.js';
import commitmentRoutes from './routes/commitment.routes.js';
import extensionRoutes from './routes/extension.routes.js';
import resolutionRoutes from './routes/resolution.routes.js';
import notificationRoutes from './routes/notification.routes.js';
import staffRoutes from './routes/staff.routes.js';
import userRoutes from './routes/user.routes.js';
import departmentRoutes from './routes/department.routes.js';
import categoryRoutes from './routes/category.routes.js';
import analyticsRoutes from './routes/analytics.routes.js';
import escalationRoutes from './routes/escalation.routes.js';
import aiRoutes from './routes/ai.routes.js';
import lifecycleV2Routes from './routes/lifecycle-v2.routes.js';
import auditRoutes from './routes/audit.routes.js';
import healthRoutes from './routes/health.routes.js';
import phase2Routes from './routes/phase2.routes.js';
import { errorHandler } from './middleware/error-handler.js';
import { ApiError } from './utils/errors.js';

dotenv.config();

const app = express();

// Trust single immediate reverse proxy hop (e.g. Render) when in production or explicitly configured
const trustProxyEnv = process.env.TRUST_PROXY;
if (trustProxyEnv !== undefined && trustProxyEnv !== '') {
  const parsedHops = Number(trustProxyEnv);
  app.set('trust proxy', Number.isInteger(parsedHops) && parsedHops >= 0 ? parsedHops : 1);
} else if (process.env.NODE_ENV === 'production') {
  app.set('trust proxy', 1);
}

// Security HTTP headers
app.use(helmet());

// CORS configuration
const allowedClientUrl = process.env.CLIENT_URL || 'http://localhost:5173';
app.use(
  cors({
    origin: allowedClientUrl,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
  })
);

// Body parsers
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// Health check endpoints
app.get('/api/health', (req, res) => {
  res.status(200).json({
    success: true,
    status: 'healthy',
    timestamp: new Date().toISOString()
  });
});
app.use('/api/health', healthRoutes);

// Mount authentication, complaint, commitment, and extension routes
app.use('/api/auth', authRoutes);
app.use('/api/complaints', complaintRoutes);
app.use('/api/commitments', commitmentRoutes);
app.use('/api/extensions', extensionRoutes);
app.use('/api/resolutions', resolutionRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/staff', staffRoutes);
app.use('/api/users', userRoutes);
app.use('/api/departments', departmentRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/escalations', escalationRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/lifecycle', lifecycleV2Routes);
app.use('/api/audit-logs', auditRoutes);
app.use('/api/phase2', phase2Routes);

// Catch-all handler for unknown endpoints (404)
app.use((req, res, next) => {
  next(new ApiError(404, `Route not found: ${req.method} ${req.originalUrl}`));
});

// Centralized error handler
app.use(errorHandler);

export default app;
