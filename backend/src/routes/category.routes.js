import { Router } from 'express';
import * as categoryController from '../controllers/category.controller.js';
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

router.get('/', requireAdminIfInactiveRequested, categoryController.listCategories);

router.use(authenticate, authorizeRoles('Administrator'));

router.post('/', categoryController.createCategory);
router.patch('/:id', categoryController.updateCategory);
router.patch('/:id/status', categoryController.updateCategoryStatus);

export default router;
