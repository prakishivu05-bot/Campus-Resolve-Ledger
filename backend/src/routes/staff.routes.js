import { Router } from 'express';
import * as staffController from '../controllers/staff.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizeRoles } from '../middleware/authorize.js';

const router = Router();

// Directory access requires authentication and privileged role
router.use(authenticate);

router.get(
  '/',
  authorizeRoles('Department Head', 'Administrator'),
  staffController.getStaffDirectory
);

export default router;
