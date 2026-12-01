import { Router } from 'express';
import * as departmentController from '../controllers/department.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizeRoles } from '../middleware/authorize.js';

const router = Router();

const requireAdminIfInactiveRequested = (req, res, next) => {
  if (req.query?.include_inactive === 'true') {
    return authenticate(req, res, (err) => {
      if (err) return next(err);
      return authorizeRoles('Administrator')(req, res, next);
    });
  }
  return next();
};

router.get('/', requireAdminIfInactiveRequested, departmentController.listDepartments);

router.use(authenticate);

router.get(
  '/:id',
  authorizeRoles('Administrator', 'Department Head'),
  departmentController.getDepartmentById
);

router.post('/', authorizeRoles('Administrator'), departmentController.createDepartment);
router.patch('/:id', authorizeRoles('Administrator'), departmentController.updateDepartment);
router.patch('/:id/status', authorizeRoles('Administrator'), departmentController.updateDepartmentStatus);

export default router;
