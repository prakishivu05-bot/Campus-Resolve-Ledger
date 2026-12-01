import { CategoryService } from '../services/category.service.js';
import {
  categoryIdParamSchema,
  queryCategorySchema,
  createCategorySchema,
  updateCategorySchema,
  updateCategoryStatusSchema
} from '../utils/category-validation.js';
import { asyncHandler } from '../utils/async-handler.js';

export const listCategories = asyncHandler(async (req, res) => {
  const query = queryCategorySchema.parse(req.query);
  const categories = await CategoryService.listCategories(query, req.user);

  return res.status(200).json({
    success: true,
    message: 'Categories retrieved successfully.',
    data: { categories }
  });
});

export const createCategory = asyncHandler(async (req, res) => {
  const payload = createCategorySchema.parse(req.body);
  const category = await CategoryService.createCategory(payload, req.user, req.ip);

  return res.status(201).json({
    success: true,
    message: 'Category created successfully.',
    data: { category }
  });
});

export const updateCategory = asyncHandler(async (req, res) => {
  const { id } = categoryIdParamSchema.parse(req.params);
  const payload = updateCategorySchema.parse(req.body);
  const category = await CategoryService.updateCategory(id, payload, req.user, req.ip);

  return res.status(200).json({
    success: true,
    message: 'Category updated successfully.',
    data: { category }
  });
});

export const updateCategoryStatus = asyncHandler(async (req, res) => {
  const { id } = categoryIdParamSchema.parse(req.params);
  const { is_active } = updateCategoryStatusSchema.parse(req.body);
  const category = await CategoryService.updateCategoryStatus(id, is_active, req.user, req.ip);

  return res.status(200).json({
    success: true,
    message: `Category ${is_active ? 'activated' : 'deactivated'} successfully.`,
    data: { category }
  });
});
