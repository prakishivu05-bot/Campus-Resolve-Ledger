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
import { errorHandler } from './middleware/error-handler.js';
import { ApiError } from './utils/errors.js';

dotenv.config();

const app = express();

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

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.status(200).json({
    success: true,
    status: 'healthy',
    timestamp: new Date().toISOString()
  });
});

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

// Catch-all handler for unknown endpoints (404)
app.use((req, res, next) => {
  next(new ApiError(404, `Route not found: ${req.method} ${req.originalUrl}`));
});

// Centralized error handler
app.use(errorHandler);

export default app;
