import { Router } from 'express';
import * as userController from '../controllers/user.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizeRoles } from '../middleware/authorize.js';

const router = Router();

router.use(authenticate, authorizeRoles('Administrator'));

router.get('/', userController.listUsers);
router.get('/:id', userController.getUserById);
router.patch('/:id', userController.updateUser);
router.patch('/:id/status', userController.updateUserStatus);
router.patch('/:id/department', userController.assignStaffDepartment);

export default router;
