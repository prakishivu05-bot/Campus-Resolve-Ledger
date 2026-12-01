import { DepartmentService } from '../services/department.service.js';
import {
  departmentIdParamSchema,
  queryDepartmentSchema,
  createDepartmentSchema,
  updateDepartmentSchema,
  updateDepartmentStatusSchema
} from '../utils/department-validation.js';
import { asyncHandler } from '../utils/async-handler.js';

export const listDepartments = asyncHandler(async (req, res) => {
  const query = queryDepartmentSchema.parse(req.query);
  const departments = await DepartmentService.listDepartments(query, req.user);

  return res.status(200).json({
    success: true,
    message: 'Departments retrieved successfully.',
    data: { departments }
  });
});

export const getDepartmentById = asyncHandler(async (req, res) => {
  const { id } = departmentIdParamSchema.parse(req.params);
  const department = await DepartmentService.getDepartmentById(id, req.user);

  return res.status(200).json({
    success: true,
    message: 'Department retrieved successfully.',
    data: { department }
  });
});

export const createDepartment = asyncHandler(async (req, res) => {
  const payload = createDepartmentSchema.parse(req.body);
  const department = await DepartmentService.createDepartment(payload, req.user, req.ip);

  return res.status(201).json({
    success: true,
    message: 'Department created successfully.',
    data: { department }
  });
});

export const updateDepartment = asyncHandler(async (req, res) => {
  const { id } = departmentIdParamSchema.parse(req.params);
  const payload = updateDepartmentSchema.parse(req.body);
  const department = await DepartmentService.updateDepartment(id, payload, req.user, req.ip);

  return res.status(200).json({
    success: true,
    message: 'Department updated successfully.',
    data: { department }
  });
});

export const updateDepartmentStatus = asyncHandler(async (req, res) => {
  const { id } = departmentIdParamSchema.parse(req.params);
  const { is_active } = updateDepartmentStatusSchema.parse(req.body);
  const department = await DepartmentService.updateDepartmentStatus(id, is_active, req.user, req.ip);

  return res.status(200).json({
    success: true,
    message: `Department ${is_active ? 'activated' : 'deactivated'} successfully.`,
    data: { department }
  });
});
