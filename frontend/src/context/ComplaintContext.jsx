import { useCallback, useEffect, useState } from 'react';
import { ComplaintContext } from './complaintContext.js';
import { useAuth } from './useAuth.js';
import { api, getToken } from '../utils/api.js';
import { resolveCategoryId } from '../utils/complaint-categories.js';
import { normalizeComplaint } from '../utils/complaint-normalizer.js';
import { normalizeNotification } from '../utils/notification-normalizer.js';

export { normalizeComplaint, normalizeNotification };

export function ComplaintProvider({ children }) {
  const { user } = useAuth();
  const [complaints, setComplaints] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [pagination, setPagination] = useState({ page: 1, limit: 50, total: 0, totalPages: 1 });

  // NOTIFICATION STATE
  const [notifications, setNotifications] = useState([]);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
  const [loadingNotifications, setLoadingNotifications] = useState(false);
  const [categories, setCategories] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(false);
  const [categoriesError, setCategoriesError] = useState(null);
  const [categoriesLoaded, setCategoriesLoaded] = useState(false);
  const [notificationPagination, setNotificationPagination] = useState({
    total: 0,
    page: 1,
    limit: 20,
    totalPages: 1,
    hasNextPage: false,
    hasPrevPage: false
  });

  const fetchCategories = useCallback(async () => {
    setCategoriesLoading(true);
    setCategoriesError(null);
    try {
      const response = await api.get('/categories');
      const list = Array.isArray(response?.data?.categories) ? response.data.categories : [];
      setCategories(list);
      setCategoriesLoaded(true);
      return list;
    } catch (err) {
      const msg = err?.message || 'Failed to load complaint categories from server.';
      setCategoriesError(msg);
      setCategories([]);
      setCategoriesLoaded(false);
      throw err;
    } finally {
      setCategoriesLoading(false);
    }
  }, []);

  /**
   * Fetches complaints from the backend scoped to the authenticated session.
   */
  const fetchComplaints = useCallback(async (filters = {}) => {
    const token = getToken();
    if (!token) {
      setComplaints([]);
      setLoading(false);
      return [];
    }

    setLoading(true);
    setError(null);

    try {
      const params = new URLSearchParams();
      params.set('limit', String(filters.limit || 50));
      if (filters.page) params.set('page', String(filters.page));
      if (filters.status) params.set('status', String(filters.status));
      if (filters.category_id) params.set('category_id', String(filters.category_id));
      if (filters.search) params.set('search', String(filters.search));

      const endpoint = `/complaints?${params.toString()}`;
      const response = await api.get(endpoint);

      const rawList = Array.isArray(response?.data) ? response.data : [];
      const normalizedList = rawList.map(normalizeComplaint);

      setComplaints(normalizedList);
      if (response?.pagination) {
        setPagination(response.pagination);
      }
      return normalizedList;
    } catch (err) {
      const msg = err.message || 'Failed to load complaints from backend server.';
      setError(msg);
      if (err.status === 401) {
        setComplaints([]);
      }
      throw err;
    } finally {
      setLoading(false);
    }
  }, []);

  /**
   * Fetches unread notification count for the authenticated user.
   */
  const fetchUnreadNotificationCount = useCallback(async () => {
    const token = getToken();
    if (!token) {
      setUnreadNotificationCount(0);
      return 0;
    }
    try {
      const response = await api.get('/notifications/unread-count');
      const count = Number(response?.data?.unread_count || 0);
      setUnreadNotificationCount(count);
      return count;
    } catch {
      return 0;
    }
  }, []);

  /**
   * Fetches paginated notifications for the authenticated user.
   */
  const fetchNotifications = useCallback(async (filters = {}) => {
    const token = getToken();
    if (!token) {
      setNotifications([]);
      setLoadingNotifications(false);
      return { notifications: [], pagination: {} };
    }

    setLoadingNotifications(true);
    try {
      const params = new URLSearchParams();
      if (filters.page) params.set('page', String(filters.page));
      if (filters.limit) params.set('limit', String(filters.limit || 20));
      if (filters.unread_only !== undefined) params.set('unread_only', String(filters.unread_only));

      const queryStr = params.toString();
      const endpoint = queryStr ? `/notifications?${queryStr}` : '/notifications';
      const response = await api.get(endpoint);

      const rawList = Array.isArray(response?.data?.notifications)
        ? response.data.notifications
        : (Array.isArray(response?.data) ? response.data : []);

      const normalized = rawList.map(normalizeNotification);
      setNotifications(normalized);

      if (response?.data?.pagination) {
        setNotificationPagination(response.data.pagination);
      }

      fetchUnreadNotificationCount().catch(() => {});

      return {
        notifications: normalized,
        pagination: response?.data?.pagination || {}
      };
    } catch (err) {
      if (err.status === 401) {
        setNotifications([]);
        setUnreadNotificationCount(0);
      }
      throw err;
    } finally {
      setLoadingNotifications(false);
    }
  }, [fetchUnreadNotificationCount]);

  /**
   * Marks a single notification as read.
   */
  const markNotificationAsRead = async (notificationId) => {
    const numId = Number(notificationId);
    if (!numId || isNaN(numId)) {
      throw new Error('Valid notification ID is required.');
    }
    const response = await api.patch(`/notifications/${numId}/read`);
    setNotifications((prev) =>
      prev.map((n) => (n.id === numId ? { ...n, is_read: true, read: true } : n))
    );
    setUnreadNotificationCount((prev) => Math.max(0, prev - 1));
    return response?.data?.notification || response?.data;
  };

  /**
   * Marks all unread notifications for the authenticated user as read.
   */
  const markAllNotificationsAsRead = async () => {
    const response = await api.patch('/notifications/mark-all-read');
    setNotifications((prev) =>
      prev.map((n) => ({ ...n, is_read: true, read: true }))
    );
    setUnreadNotificationCount(0);
    return response?.data;
  };

  // Fetch real complaints and notifications whenever authenticated user session changes
  useEffect(() => {
    if (user) {
      fetchComplaints().catch(() => {});
      fetchUnreadNotificationCount().catch(() => {});
    } else {
      setComplaints([]);
      setNotifications([]);
      setUnreadNotificationCount(0);
      setCommitmentsByComplaint({});
      setResolutionsByComplaint({});
      setLoading(false);
      setError(null);
    }
  }, [user, fetchComplaints, fetchUnreadNotificationCount]);

  /**
   * Submits a genuine complaint to the backend and synchronizes state.
   * @param {object} issueData Form submission values
   * @returns {Promise<object>} Created normalized complaint
   */
  const addComplaint = async (issueData) => {
    setError(null);

    const categoryId = resolveCategoryId(issueData.category_id || issueData.category);

    const rawPriority = String(issueData.priority || 'Medium').toLowerCase();
    let severity = 'medium';
    if (rawPriority === 'low') severity = 'low';
    else if (rawPriority === 'high') severity = 'high';
    else if (rawPriority === 'critical') severity = 'critical';

    const isConfidential = Boolean(issueData.isConfidential ?? issueData.is_confidential);
    const payload = {
      title: (issueData.title || '').trim(),
      description: (issueData.description || '').trim(),
      category_id: Number(categoryId),
      location: (issueData.location || '').trim(),
      severity,
      is_confidential: isConfidential,
      ...(issueData.department_id ? { department_id: Number(issueData.department_id) } : {})
    };

    if (payload.title.length < 5) {
      throw new Error('Complaint title must be at least 5 characters.');
    }
    if (payload.description.length < 10) {
      throw new Error('Detailed description must be at least 10 characters.');
    }
    if (payload.location.length < 2) {
      throw new Error('Location must be at least 2 characters.');
    }

    const files = Array.isArray(issueData.files) ? issueData.files : [];
    let body = payload;
    if (files.length > 0 && typeof FormData !== 'undefined') {
      const fd = new FormData();
      fd.append('title', payload.title);
      fd.append('description', payload.description);
      fd.append('category_id', String(payload.category_id));
      fd.append('location', payload.location);
      fd.append('severity', payload.severity);
      fd.append('is_confidential', String(isConfidential));
      if (payload.department_id) {
        fd.append('department_id', String(payload.department_id));
      }
      files.forEach((file) => {
        fd.append('evidence', file);
      });
      body = fd;
    }

    const response = await api.post('/complaints', body);
    const createdRaw = response?.data?.complaint || response?.data;
    const normalized = normalizeComplaint(createdRaw);

    // Refresh complaint list from backend to update all dashboards
    await fetchComplaints();
    fetchUnreadNotificationCount().catch(() => {});

    return normalized;
  };

  /**
   * Assigns or reassigns a complaint to a staff member.
   * Scoped to Administrator and Department Head roles.
   * @param {number|string|object} complaintIdentifier Complaint ID or record
   * @param {object} assignData { assigned_to, department_id?, assignment_notes? }
   * @returns {Promise<object>}
   */
  const [commitmentsByComplaint, setCommitmentsByComplaint] = useState({});
  const [resolutionsByComplaint, setResolutionsByComplaint] = useState({});

  /**
   * Resolves a numeric complaint ID from an ID, code, or complaint object.
   */
  const resolveComplaintNumericId = (complaintIdentifier) => {
    let numericId = null;
    let codeOrId = null;

    if (typeof complaintIdentifier === 'object' && complaintIdentifier !== null) {
      numericId = complaintIdentifier.numericId || (typeof complaintIdentifier.id === 'number' ? complaintIdentifier.id : null);
      codeOrId = complaintIdentifier.complaint_code || complaintIdentifier.id;
    } else {
      codeOrId = complaintIdentifier;
      if (typeof complaintIdentifier === 'number') {
        numericId = complaintIdentifier;
      }
    }

    if (!numericId && codeOrId) {
      const found = complaints.find(
        (c) => c.id === codeOrId || c.complaint_code === codeOrId || c.numericId === Number(codeOrId)
      );
      if (found && found.numericId) {
        numericId = found.numericId;
      } else {
        const match = String(codeOrId).match(/^CLR-(\d+)$/i);
        if (match) {
          numericId = parseInt(match[1], 10);
        } else {
          const parsed = parseInt(codeOrId, 10);
          if (!isNaN(parsed) && parsed > 0) {
            numericId = parsed;
          }
        }
      }
    }

    if (!numericId || isNaN(numericId) || numericId <= 0) {
      throw new Error('Invalid complaint ID parameter. Must be a positive integer.');
    }

    return numericId;
  };

  /**
   * Assigns a complaint to a staff member.
   */
  const assignComplaint = async (complaintIdentifier, assignData) => {
    setError(null);

    const numericId = resolveComplaintNumericId(complaintIdentifier);

    const targetStaffId = Number(assignData?.assigned_to);
    if (isNaN(targetStaffId) || targetStaffId <= 0) {
      throw new Error('Please select a valid staff member for assignment.');
    }

    const payload = {
      assigned_to: targetStaffId
    };
    if (assignData.department_id) {
      payload.department_id = Number(assignData.department_id);
    }
    if (assignData.assignment_notes && String(assignData.assignment_notes).trim()) {
      payload.assignment_notes = String(assignData.assignment_notes).trim();
    }

    const response = await api.post(`/complaints/${numericId}/assign`, payload);

    // Immediately synchronize role-scoped complaints across all components
    await fetchComplaints();
    fetchUnreadNotificationCount().catch(() => {});

    return response.data;
  };

  /**
   * Fetches active staff directory with role and department boundary enforcement.
   */
  const fetchStaffDirectory = async (departmentId = null) => {
    const params = departmentId ? { department_id: departmentId } : {};
    const response = await api.get('/staff', params);
    return response?.data?.staff || response?.staff || [];
  };

  /**
   * Fetches formal commitments for a specific complaint.
   */
  const fetchCommitmentsForComplaint = async (complaintIdentifier) => {
    const numericId = resolveComplaintNumericId(complaintIdentifier);
    const response = await api.get(`/complaints/${numericId}/commitments`);
    const list = Array.isArray(response?.data) ? response.data : (response?.data?.commitments || []);
    setCommitmentsByComplaint((prev) => ({
      ...prev,
      [numericId]: list
    }));
    return list;
  };

  /**
   * Creates a formal commitment for a complaint.
   */
  const createCommitment = async (complaintIdentifier, commitmentData) => {
    const numericId = resolveComplaintNumericId(complaintIdentifier);
    const response = await api.post(`/complaints/${numericId}/commitments`, commitmentData);
    await fetchCommitmentsForComplaint(numericId);
    return response?.data?.commitment || response?.data;
  };

  /**
   * Updates commitment status (e.g. fulfilled).
   */
  const updateCommitmentStatus = async (commitmentId, statusData) => {
    const response = await api.patch(`/commitments/${commitmentId}/status`, statusData);
    return response?.data;
  };

  /**
   * Submits a deadline extension request for a commitment (Staff only).
   */
  const requestDeadlineExtension = async (commitmentId, extensionData) => {
    const numericCommitmentId = Number(commitmentId);
    if (isNaN(numericCommitmentId) || numericCommitmentId <= 0) {
      throw new Error('Invalid commitment ID parameter. Must be a positive integer.');
    }
    const response = await api.post(`/commitments/${numericCommitmentId}/extensions`, extensionData);
    return response?.data?.extension || response?.data;
  };

  /**
   * Fetches extension history for a specific commitment.
   */
  const fetchCommitmentExtensions = async (commitmentId) => {
    const numericCommitmentId = Number(commitmentId);
    if (isNaN(numericCommitmentId) || numericCommitmentId <= 0) {
      throw new Error('Invalid commitment ID parameter. Must be a positive integer.');
    }
    const response = await api.get(`/commitments/${numericCommitmentId}/extensions`);
    return response?.data?.extensions || [];
  };

  /**
   * Retrieves extension review queue (HOD and Admin only).
   */
  const fetchExtensionQueue = async (filters = {}) => {
    const params = new URLSearchParams();
    if (filters.status) params.set('status', String(filters.status));
    if (filters.approval_status) params.set('approval_status', String(filters.approval_status));
    if (filters.page) params.set('page', String(filters.page));
    if (filters.limit) params.set('limit', String(filters.limit));
    if (filters.commitment_id) params.set('commitment_id', String(filters.commitment_id));

    const query = params.toString();
    const endpoint = query ? `/extensions?${query}` : '/extensions';
    const response = await api.get(endpoint);
    return {
      extensions: Array.isArray(response?.data) ? response.data : [],
      pagination: response?.pagination || { total: 0, page: 1, limit: 20, totalPages: 1 }
    };
  };

  /**
   * Approves a pending deadline extension request (HOD and Admin only).
   */
  const approveDeadlineExtension = async (extensionId, approvalData = {}) => {
    const numericExtensionId = Number(extensionId);
    if (isNaN(numericExtensionId) || numericExtensionId <= 0) {
      throw new Error('Invalid extension ID parameter. Must be a positive integer.');
    }
    const response = await api.post(`/extensions/${numericExtensionId}/approve`, approvalData);
    return response?.data?.extension || response?.data;
  };

  /**
   * Rejects a pending deadline extension request (HOD and Admin only).
   */
  const rejectDeadlineExtension = async (extensionId, rejectionData = {}) => {
    const numericExtensionId = Number(extensionId);
    if (isNaN(numericExtensionId) || numericExtensionId <= 0) {
      throw new Error('Invalid extension ID parameter. Must be a positive integer.');
    }
    const response = await api.post(`/extensions/${numericExtensionId}/reject`, rejectionData);
    return response?.data?.extension || response?.data;
  };

  /**
   * Submits a resolution with evidence for a complaint (Staff only).
   * @param {number|string|object} complaintIdentifier
   * @param {FormData|object} resolutionData
   * @param {Array<File>} [evidenceFiles]
   */
  const submitResolution = async (complaintIdentifier, resolutionData, evidenceFiles = []) => {
    const numericId = resolveComplaintNumericId(complaintIdentifier);

    let body = resolutionData;
    if (!(typeof FormData !== 'undefined' && resolutionData instanceof FormData)) {
      const fd = new FormData();
      if (resolutionData?.resolution_description) {
        fd.append('resolution_description', resolutionData.resolution_description);
      }
      if (resolutionData?.commitment_id) {
        fd.append('commitment_id', String(resolutionData.commitment_id));
      }
      const filesToAdd = Array.isArray(evidenceFiles) && evidenceFiles.length > 0
        ? evidenceFiles
        : (Array.isArray(resolutionData?.files) ? resolutionData.files : (resolutionData?.file ? [resolutionData.file] : []));

      filesToAdd.forEach((file) => {
        fd.append('evidence', file);
      });
      body = fd;
    }

    const response = await api.post(`/complaints/${numericId}/resolutions`, body);
    await fetchComplaints();
    await fetchResolutionsForComplaint(numericId);
    fetchUnreadNotificationCount().catch(() => {});
    return response?.data?.resolution || response?.data;
  };

  /**
   * Fetches resolution history and attachments for a specific complaint.
   * @param {number|string|object} complaintIdentifier
   */
  const fetchResolutionsForComplaint = async (complaintIdentifier) => {
    const numericId = resolveComplaintNumericId(complaintIdentifier);
    const response = await api.get(`/complaints/${numericId}/resolutions`);
    const list = Array.isArray(response?.data?.resolutions)
      ? response.data.resolutions
      : (Array.isArray(response?.data) ? response.data : []);

    setResolutionsByComplaint((prev) => ({
      ...prev,
      [numericId]: list
    }));
    return list;
  };

  /**
   * Downloads an evidence attachment securely as a Blob.
   * @param {number|string} resolutionId
   * @param {number|string} attachmentId
   */
  const downloadEvidenceAttachment = async (resolutionId, attachmentId) => {
    const resId = Number(resolutionId);
    const attId = Number(attachmentId);
    if (!resId || !attId) {
      throw new Error('Valid resolutionId and attachmentId are required.');
    }
    return await api.getBlob(`/resolutions/${resId}/attachments/${attId}`);
  };

  /**
   * Submits student verification (acceptance or dispute) for a submitted resolution.
   * @param {number|string} resolutionId
   * @param {object} verificationData { decision: 'accepted'|'disputed', remarks? }
   */
  const verifyResolution = async (resolutionId, verificationData) => {
    const resId = Number(resolutionId);
    if (!resId) {
      throw new Error('Valid resolution ID is required.');
    }
    const response = await api.post(`/resolutions/${resId}/verify`, verificationData);
    await fetchComplaints();
    fetchUnreadNotificationCount().catch(() => {});
    return response?.data?.verification || response?.data;
  };

  /**
   * Updates an existing complaint in local state.
   */
  const updateComplaint = (complaintId, updates) => {
    setComplaints((previous) =>
      previous.map((complaint) =>
        complaint.id === complaintId || complaint.numericId === complaintId
          ? { ...complaint, ...updates }
          : complaint
      )
    );
  };

  useEffect(() => {
    if (!user?.id || typeof document === 'undefined') return undefined;
    const intervalId = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchComplaints().catch(() => {});
        fetchUnreadNotificationCount().catch(() => {});
      }
    }, 30000);
    return () => clearInterval(intervalId);
  }, [user?.id, fetchComplaints, fetchUnreadNotificationCount]);

  return (
    <ComplaintContext.Provider
      value={{
        complaints,
        setComplaints,
        loading,
        error,
        pagination,
        fetchComplaints,
        addComplaint,
        assignComplaint,
        fetchStaffDirectory,
        fetchCommitmentsForComplaint,
        createCommitment,
        updateCommitmentStatus,
        commitmentsByComplaint,
        requestDeadlineExtension,
        fetchCommitmentExtensions,
        fetchExtensionQueue,
        approveDeadlineExtension,
        rejectDeadlineExtension,
        submitResolution,
        fetchResolutionsForComplaint,
        downloadEvidenceAttachment,
        verifyResolution,
        resolutionsByComplaint,
        updateComplaint,
        categories,
        categoriesLoading,
        categoriesError,
        categoriesLoaded,
        fetchCategories,
        notifications,
        unreadNotificationCount,
        loadingNotifications,
        notificationPagination,
        fetchNotifications,
        fetchUnreadNotificationCount,
        markNotificationAsRead,
        markAllNotificationsAsRead
      }}
    >
      {children}
    </ComplaintContext.Provider>
  );
}
