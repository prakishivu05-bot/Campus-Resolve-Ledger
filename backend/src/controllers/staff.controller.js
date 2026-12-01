import { StaffService } from '../services/staff.service.js';
import { queryStaffSchema } from '../utils/staff-validation.js';
import { asyncHandler } from '../utils/async-handler.js';

/**
 * GET /api/staff
 * Retrieves directory of active staff members with role and department isolation.
 */
export const getStaffDirectory = asyncHandler(async (req, res) => {
  const validatedQuery = queryStaffSchema.parse(req.query);
  const staff = await StaffService.getStaffDirectory(validatedQuery, req.user);

  return res.status(200).json({
    status: 'success',
    message: 'Staff directory retrieved successfully.',
    data: {
      staff
    }
  });
});
