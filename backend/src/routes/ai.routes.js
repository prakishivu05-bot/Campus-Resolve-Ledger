import { Router } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { authenticate } from '../middleware/authenticate.js';
import { asyncHandler } from '../utils/async-handler.js';
import { loadAiConfig } from '../config/ai.config.js';
import { AiService } from '../services/ai/ai.service.js';
import { AiContextService } from '../services/ai/ai-context.service.js';
import { AiAnalysisService } from '../services/ai/ai-analysis.service.js';
import { AiEvidenceAnalysisService } from '../services/ai/ai-evidence.service.js';

export function createAiRouter({
  aiService = null,
  contextService = new AiContextService(),
  analysisService = null,
  evidenceService = null,
  aiConfig = loadAiConfig(),
  skipRateLimitInTest = true
} = {}) {
  const router = Router();
  const service = aiService || new AiService(aiConfig);
  const analyzer = analysisService || new AiAnalysisService({ config: aiConfig, contextService });
  const evidenceAnalyzer = evidenceService || new AiEvidenceAnalysisService({ config: aiConfig, contextService });

  const aiRateLimiter = rateLimit({
    windowMs: aiConfig.rateLimitWindowMs,
    max: aiConfig.rateLimitMax,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => (req.user?.id ? `user:${req.user.id}` : ipKeyGenerator(req.ip || '127.0.0.1')),
    skip: () => skipRateLimitInTest && process.env.NODE_ENV === 'test',
    handler: (req, res) => {
      res.status(429).json({
        success: false,
        message: 'Too many Resolve AI requests. Please wait before trying again.'
      });
    }
  });

  router.use(authenticate);

  router.get(
    '/status',
    asyncHandler(async (req, res) => {
      res.status(200).json({
        success: true,
        data: service.getStatus()
      });
    })
  );

  router.post(
    '/chat',
    aiRateLimiter,
    asyncHandler(async (req, res) => {
      const result = await service.chat(req.body, req.user, contextService);
      res.status(200).json({
        success: true,
        data: result
      });
    })
  );

  router.post(
    '/complaints/classify',
    aiRateLimiter,
    asyncHandler(async (req, res) => {
      const result = await analyzer.classifyDraft(req.body, req.user);
      res.status(200).json({
        success: true,
        data: result
      });
    })
  );

  router.post(
    '/complaints/:id/summarize',
    aiRateLimiter,
    asyncHandler(async (req, res) => {
      const result = await analyzer.summarizeComplaint(req.params.id, req.user);
      res.status(200).json({
        success: true,
        data: result
      });
    })
  );

  router.post(
    '/complaints/:id/analyze-evidence',
    aiRateLimiter,
    asyncHandler(async (req, res) => {
      const result = await evidenceAnalyzer.analyzeComplaintEvidence(req.params.id, req.body, req.user);
      res.status(200).json({
        success: true,
        data: result
      });
    })
  );

  router.post(
    '/complaints/:id/investigation-assist',
    aiRateLimiter,
    asyncHandler(async (req, res) => {
      const result = await analyzer.assistInvestigation(req.params.id, req.body, req.user);
      res.status(200).json({
        success: true,
        data: result
      });
    })
  );

  router.post(
    '/deadlines-intelligence',
    aiRateLimiter,
    asyncHandler(async (req, res) => {
      const result = await analyzer.analyzeDeadlinesAndEscalations(req.user);
      res.status(200).json({
        success: true,
        data: result
      });
    })
  );

  router.post(
    '/institutional-insights',
    aiRateLimiter,
    asyncHandler(async (req, res) => {
      const result = await analyzer.generateInstitutionalInsights(req.user);
      res.status(200).json({
        success: true,
        data: result
      });
    })
  );

  router.post(
    '/generate',
    aiRateLimiter,
    asyncHandler(async (req, res) => {
      const result = await service.generateAdvisory(req.body, req.user);
      res.status(200).json({
        success: true,
        data: result
      });
    })
  );

  return router;
}

export default createAiRouter();
