import { UserService } from '../services/user.service.js';
import {
  userIdParamSchema,
  queryUsersSchema,
  updateUserSchema,
  updateUserStatusSchema,
  assignStaffDepartmentSchema
} from '../utils/user-validation.js';
import { asyncHandler } from '../utils/async-handler.js';

export const listUsers = asyncHandler(async (req, res) => {
  const query = queryUsersSchema.parse(req.query);
  const result = await UserService.listUsers(query);

  return res.status(200).json({
    success: true,
    message: 'Users retrieved successfully.',
    data: result
  });
});

export const getUserById = asyncHandler(async (req, res) => {
  const { id } = userIdParamSchema.parse(req.params);
  const user = await UserService.getUserById(id);

  return res.status(200).json({
    success: true,
    message: 'User retrieved successfully.',
    data: { user }
  });
});

export const updateUser = asyncHandler(async (req, res) => {
  const { id } = userIdParamSchema.parse(req.params);
  const payload = updateUserSchema.parse(req.body);
  const user = await UserService.updateUser(id, payload, req.user, req.ip);

  return res.status(200).json({
    success: true,
    message: 'User updated successfully.',
    data: { user }
  });
});

export const updateUserStatus = asyncHandler(async (req, res) => {
  const { id } = userIdParamSchema.parse(req.params);
  const { is_active } = updateUserStatusSchema.parse(req.body);
  const user = await UserService.updateUserStatus(id, is_active, req.user, req.ip);

  return res.status(200).json({
    success: true,
    message: `User account ${is_active ? 'activated' : 'deactivated'} successfully.`,
    data: { user }
  });
});

export const assignStaffDepartment = asyncHandler(async (req, res) => {
  const { id } = userIdParamSchema.parse(req.params);
  const { department_id } = assignStaffDepartmentSchema.parse(req.body);
  const user = await UserService.assignStaffDepartment(id, department_id, req.user, req.ip);

  return res.status(200).json({
    success: true,
    message: 'Staff department assigned successfully.',
    data: { user }
  });
});

export const listPendingApprovals = asyncHandler(async (req, res) => {
  const users = await UserService.listPendingApprovals();
  return res.status(200).json({
    success: true,
    data: { users }
  });
});

export const approveAccount = asyncHandler(async (req, res) => {
  const { id } = userIdParamSchema.parse(req.params);
  const user = await UserService.reviewPrivilegedAccount(id, 'approved', req.body?.remarks, req.user, req.ip);
  return res.status(200).json({
    success: true,
    message: 'Privileged account approved.',
    data: { user }
  });
});

export const rejectAccount = asyncHandler(async (req, res) => {
  const { id } = userIdParamSchema.parse(req.params);
  const user = await UserService.reviewPrivilegedAccount(id, 'rejected', req.body?.remarks, req.user, req.ip);
  return res.status(200).json({
    success: true,
    message: 'Privileged account rejected.',
    data: { user }
  });
});
