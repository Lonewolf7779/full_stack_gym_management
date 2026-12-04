/**
 * API Service for IronForge Gym System
 */

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';

/**
 * Check backend health & MongoDB connectivity
 */
export const checkServerHealth = async () => {
  try {
    const response = await fetch(`${API_BASE_URL}/health`, {
      headers: {
        'Accept': 'application/json',
      },
    });

    if (!response.ok) {
      throw new Error(`HTTP error ${response.status}`);
    }

    const data = await response.json();
    return {
      online: true,
      data: data.data,
      message: data.message,
    };
  } catch (error) {
    console.warn('[API Service] Backend health check failed:', error.message);
    return {
      online: false,
      error: error.message,
    };
  }
};

let inFlightAuthCheck = null;

/**
 * Authentication API methods
 */
export const authApi = {
  register: async ({ name, email, password }) => {
    const response = await fetch(`${API_BASE_URL}/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify({ name, email, password }),
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Registration failed');
    }
    return data;
  },

  login: async ({ email, password }) => {
    const response = await fetch(`${API_BASE_URL}/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify({ email, password }),
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Invalid email or password');
    }
    return data;
  },

  logout: async () => {
    const response = await fetch(`${API_BASE_URL}/auth/logout`, {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
      },
      credentials: 'include',
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Logout failed');
    }
    return data;
  },

  getCurrentUser: async () => {
    if (inFlightAuthCheck) {
      return inFlightAuthCheck;
    }

    inFlightAuthCheck = (async () => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      try {
        const response = await fetch(`${API_BASE_URL}/auth/me`, {
          signal: controller.signal,
          method: 'GET',
          headers: {
            'Accept': 'application/json',
          },
          credentials: 'include',
        });

        if (!response.ok) {
          if (response.status === 401) {
            // Expected unauthenticated guest state
            return null;
          }
          const data = await response.json().catch(() => ({}));
          throw new Error(data.message || `Failed to fetch session (${response.status})`);
        }

        const data = await response.json();
        return data.data?.user || null;
      } catch (err) {
        if (err.message && err.message.includes('401')) {
          return null;
        }
        throw err;
      } finally {
        clearTimeout(timeout);
        inFlightAuthCheck = null;
      }
    })();

    return inFlightAuthCheck;
  },
};

/**
 * Members API methods
 */
export const membersApi = {
  getAll: async (params = {}) => {
    const query = new URLSearchParams();
    if (params.search) query.append('search', params.search);
    if (params.status) query.append('status', params.status);
    if (params.planId) query.append('planId', params.planId);
    if (params.trainerId) query.append('trainerId', params.trainerId);

    const response = await fetch(`${API_BASE_URL}/members?${query.toString()}`, {
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });

    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch members');
    return data.data?.members || [];
  },

  getById: async (id) => {
    const response = await fetch(`${API_BASE_URL}/members/${id}`, {
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch member');
    return data.data?.member;
  },

  getMyProfile: async () => {
    const response = await fetch(`${API_BASE_URL}/members/me/profile`, {
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch member profile');
    return data.data?.member;
  },

  create: async (memberData) => {
    const response = await fetch(`${API_BASE_URL}/members`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify(memberData),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to create member');
    return data.data?.member;
  },

  update: async (id, memberData) => {
    const response = await fetch(`${API_BASE_URL}/members/${id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify(memberData),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to update member');
    return data.data?.member;
  },

  delete: async (id) => {
    const response = await fetch(`${API_BASE_URL}/members/${id}`, {
      method: 'DELETE',
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to delete member');
    return data;
  },
};

/**
 * Trainers API methods
 */
export const trainersApi = {
  getAll: async (params = {}) => {
    const query = new URLSearchParams();
    if (params.search) query.append('search', params.search);
    if (params.status) query.append('status', params.status);

    const response = await fetch(`${API_BASE_URL}/trainers?${query.toString()}`, {
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch trainers');
    return data.data?.trainers || [];
  },

  getById: async (id) => {
    const response = await fetch(`${API_BASE_URL}/trainers/${id}`, {
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch trainer');
    return data.data?.trainer;
  },

  getMyProfile: async () => {
    const response = await fetch(`${API_BASE_URL}/trainers/me/profile`, {
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch trainer profile');
    return data.data?.trainer;
  },

  create: async (trainerData) => {
    const response = await fetch(`${API_BASE_URL}/trainers`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify(trainerData),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to create trainer');
    return data.data?.trainer;
  },

  update: async (id, trainerData) => {
    const response = await fetch(`${API_BASE_URL}/trainers/${id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify(trainerData),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to update trainer');
    return data.data?.trainer;
  },

  delete: async (id) => {
    const response = await fetch(`${API_BASE_URL}/trainers/${id}`, {
      method: 'DELETE',
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to delete trainer');
    return data;
  },
};

/**
 * Membership Plans API methods
 */
export const membershipPlansApi = {
  getAll: async (params = {}) => {
    const query = new URLSearchParams();
    if (params.activeOnly) query.append('activeOnly', 'true');

    const response = await fetch(`${API_BASE_URL}/membership-plans?${query.toString()}`, {
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch plans');
    return data.data?.plans || [];
  },

  getById: async (id) => {
    const response = await fetch(`${API_BASE_URL}/membership-plans/${id}`, {
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch plan');
    return data.data?.plan;
  },

  create: async (planData) => {
    const response = await fetch(`${API_BASE_URL}/membership-plans`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify(planData),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to create plan');
    return data.data?.plan;
  },

  update: async (id, planData) => {
    const response = await fetch(`${API_BASE_URL}/membership-plans/${id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify(planData),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to update plan');
    return data.data?.plan;
  },

  delete: async (id) => {
    const response = await fetch(`${API_BASE_URL}/membership-plans/${id}`, {
      method: 'DELETE',
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to delete plan');
    return data;
  },
};

/**
 * Dashboard Statistics API methods
 */
export const dashboardApi = {
  getAdminStats: async () => {
    const response = await fetch(`${API_BASE_URL}/dashboard/stats`, {
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch admin statistics');
    return data.data;
  },

  getTrainerData: async () => {
    const response = await fetch(`${API_BASE_URL}/dashboard/trainer`, {
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch trainer dashboard');
    return data.data;
  },

  getMemberData: async () => {
    const response = await fetch(`${API_BASE_URL}/dashboard/member`, {
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch member dashboard');
    return data.data;
  },
};

/**
 * Exercise Library API methods
 */
export const exercisesApi = {
  getAll: async (params = {}) => {
    const query = new URLSearchParams();
    if (params.search) query.append('search', params.search);
    if (params.category) query.append('category', params.category);
    if (params.muscleGroup) query.append('muscleGroup', params.muscleGroup);
    if (params.equipment) query.append('equipment', params.equipment);
    if (params.difficulty) query.append('difficulty', params.difficulty);
    if (params.status) query.append('status', params.status);

    const response = await fetch(`${API_BASE_URL}/exercises?${query.toString()}`, {
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch exercises');
    return data.data?.exercises || [];
  },

  getById: async (id) => {
    const response = await fetch(`${API_BASE_URL}/exercises/${id}`, {
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch exercise');
    return data.data?.exercise;
  },

  create: async (exerciseData) => {
    const response = await fetch(`${API_BASE_URL}/exercises`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify(exerciseData),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to create exercise');
    return data.data?.exercise;
  },

  update: async (id, exerciseData) => {
    const response = await fetch(`${API_BASE_URL}/exercises/${id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify(exerciseData),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to update exercise');
    return data.data?.exercise;
  },

  delete: async (id) => {
    const response = await fetch(`${API_BASE_URL}/exercises/${id}`, {
      method: 'DELETE',
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to delete exercise');
    return data;
  },
};

/**
 * Training Plans API methods
 */
export const trainingPlansApi = {
  getAll: async (params = {}) => {
    const query = new URLSearchParams();
    if (params.status) query.append('status', params.status);
    if (params.goal) query.append('goal', params.goal);
    if (params.memberId) query.append('memberId', params.memberId);
    if (params.search) query.append('search', params.search);

    const response = await fetch(`${API_BASE_URL}/training-plans?${query.toString()}`, {
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch training plans');
    return data.data?.plans || [];
  },

  getById: async (id) => {
    const response = await fetch(`${API_BASE_URL}/training-plans/${id}`, {
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch training plan');
    return data.data?.plan;
  },

  getByMemberId: async (memberId) => {
    const response = await fetch(`${API_BASE_URL}/training-plans/member/${memberId}`, {
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch member training plans');
    return data.data;
  },

  create: async (planData) => {
    const response = await fetch(`${API_BASE_URL}/training-plans`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify(planData),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to create training plan');
    return data.data?.plan;
  },

  update: async (id, planData) => {
    const response = await fetch(`${API_BASE_URL}/training-plans/${id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify(planData),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to update training plan');
    return data.data?.plan;
  },

  delete: async (id) => {
    const response = await fetch(`${API_BASE_URL}/training-plans/${id}`, {
      method: 'DELETE',
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to delete training plan');
    return data;
  },
};

/**
 * Trainer Exercise Assignments API methods (Admin assigning to Coach)
 */
export const trainerExerciseAssignmentsApi = {
  getAll: async (params = {}) => {
    const query = new URLSearchParams();
    if (params.trainerId) query.append('trainerId', params.trainerId);
    if (params.exerciseId) query.append('exerciseId', params.exerciseId);
    if (params.status) query.append('status', params.status);

    const response = await fetch(`${API_BASE_URL}/trainer-exercise-assignments?${query.toString()}`, {
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch trainer exercise assignments');
    return data.data?.assignments || [];
  },

  create: async ({ trainerId, exerciseId, notes }) => {
    const response = await fetch(`${API_BASE_URL}/trainer-exercise-assignments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify({ trainerId, exerciseId, notes }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to assign exercise to trainer');
    return data.data?.assignment;
  },

  delete: async (id) => {
    const response = await fetch(`${API_BASE_URL}/trainer-exercise-assignments/${id}`, {
      method: 'DELETE',
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to delete assignment');
    return data;
  },
};

/**
 * Member Exercise Assignments API methods (Coach assigning to Athlete)
 */
export const memberExerciseAssignmentsApi = {
  getAll: async (params = {}) => {
    const query = new URLSearchParams();
    if (params.memberId) query.append('memberId', params.memberId);
    if (params.exerciseId) query.append('exerciseId', params.exerciseId);
    if (params.status) query.append('status', params.status);

    const response = await fetch(`${API_BASE_URL}/member-exercise-assignments?${query.toString()}`, {
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch member exercise assignments');
    return data.data?.assignments || [];
  },

  getByMemberId: async (memberId) => {
    const response = await fetch(`${API_BASE_URL}/member-exercise-assignments/member/${memberId}`, {
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch member assigned exercises');
    return data.data?.assignments || [];
  },

  create: async (assignmentData) => {
    const response = await fetch(`${API_BASE_URL}/member-exercise-assignments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify(assignmentData),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to assign exercise to member');
    return data.data?.assignment;
  },

  delete: async (id) => {
    const response = await fetch(`${API_BASE_URL}/member-exercise-assignments/${id}`, {
      method: 'DELETE',
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to delete assignment');
    return data;
  },
};

/**
 * Users Management API methods (Admin only)
 */
export const usersApi = {
  updateStatus: async (id, status) => {
    const response = await fetch(`${API_BASE_URL}/users/${id}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify({ status }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to update user status');
    return data;
  },

  resetPassword: async (id, password) => {
    const response = await fetch(`${API_BASE_URL}/users/${id}/password`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify({ password }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to reset password');
    return data;
  },
};

/**
 * Attendance & Check-In Management API methods
 */
export const attendanceApi = {
  checkIn: async () => {
    const response = await fetch(`${API_BASE_URL}/attendance/check-in`, {
      method: 'POST',
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Check-in failed');
    return data;
  },

  checkOut: async () => {
    const response = await fetch(`${API_BASE_URL}/attendance/check-out`, {
      method: 'PATCH',
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Check-out failed');
    return data;
  },

  getTodayStatus: async () => {
    const response = await fetch(`${API_BASE_URL}/attendance/me/today`, {
      method: 'GET',
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch today attendance status');
    return data.data;
  },

  getMyAttendance: async () => {
    const response = await fetch(`${API_BASE_URL}/attendance/me`, {
      method: 'GET',
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch personal attendance history');
    return data.data;
  },

  getTrainerAttendance: async (params = {}) => {
    const query = new URLSearchParams();
    if (params.memberId) query.append('memberId', params.memberId);
    if (params.status) query.append('status', params.status);
    if (params.startDate) query.append('startDate', params.startDate);
    if (params.endDate) query.append('endDate', params.endDate);
    if (params.search) query.append('search', params.search);

    const queryString = query.toString() ? `?${query.toString()}` : '';
    const response = await fetch(`${API_BASE_URL}/attendance/trainer${queryString}`, {
      method: 'GET',
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch trainer roster attendance');
    return data.data;
  },

  getAll: async (params = {}) => {
    const query = new URLSearchParams();
    if (params.memberId) query.append('memberId', params.memberId);
    if (params.trainerId) query.append('trainerId', params.trainerId);
    if (params.status) query.append('status', params.status);
    if (params.date) query.append('date', params.date);
    if (params.startDate) query.append('startDate', params.startDate);
    if (params.endDate) query.append('endDate', params.endDate);
    if (params.search) query.append('search', params.search);

    const queryString = query.toString() ? `?${query.toString()}` : '';
    const response = await fetch(`${API_BASE_URL}/attendance${queryString}`, {
      method: 'GET',
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch attendance records');
    return data.data;
  },

  getStats: async () => {
    const response = await fetch(`${API_BASE_URL}/attendance/stats`, {
      method: 'GET',
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch attendance statistics');
    return data.data?.stats;
  },

  getById: async (id) => {
    const response = await fetch(`${API_BASE_URL}/attendance/${id}`, {
      method: 'GET',
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch attendance record');
    return data.data?.record;
  },

  create: async (recordData) => {
    const response = await fetch(`${API_BASE_URL}/attendance`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify(recordData),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to create attendance record');
    return data.data?.attendance;
  },

  update: async (id, updateData) => {
    const response = await fetch(`${API_BASE_URL}/attendance/${id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify(updateData),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to update attendance record');
    return data.data?.attendance;
  },

  delete: async (id) => {
    const response = await fetch(`${API_BASE_URL}/attendance/${id}`, {
      method: 'DELETE',
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to delete attendance record');
    return data;
  },
};

/**
 * Payments & Membership Billing API methods
 */
export const paymentsApi = {
  getConfig: async () => {
    const response = await fetch(`${API_BASE_URL}/payments/config`, {
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch payment config');
    return data.data;
  },

  createOrder: async ({ planId, memberId, preferredMethod }) => {
    const response = await fetch(`${API_BASE_URL}/payments/create-order`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify({ planId, memberId, preferredMethod }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to create payment order');
    return data.data;
  },

  verifyPayment: async ({ razorpay_order_id, razorpay_payment_id, razorpay_signature }) => {
    const response = await fetch(`${API_BASE_URL}/payments/verify-payment`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify({
        razorpay_order_id,
        razorpay_payment_id,
        razorpay_signature,
      }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Payment signature verification failed');
    return data.data;
  },

  getOrderStatus: async (orderId) => {
    const response = await fetch(`${API_BASE_URL}/payments/order/${encodeURIComponent(orderId)}/status`, {
      method: 'GET',
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to check payment status');
    return data.data;
  },

  cancelOrder: async (orderId) => {
    const response = await fetch(`${API_BASE_URL}/payments/order/${encodeURIComponent(orderId)}/cancel`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify({}),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to cancel pending order');
    return data.data;
  },

  authorizeDemoOrder: async ({ orderId, instrument }) => {
    const response = await fetch(`${API_BASE_URL}/payments/demo-authorize`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify({ orderId, instrument }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to authorize demonstration order');
    return data.data;
  },

  getMyPayments: async (params = {}) => {
    const query = new URLSearchParams();
    if (params.page) query.append('page', params.page);
    if (params.limit) query.append('limit', params.limit);

    const queryString = query.toString() ? `?${query.toString()}` : '';
    const response = await fetch(`${API_BASE_URL}/payments/my-payments${queryString}`, {
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch payment history');
    return data.data;
  },

  getAll: async (params = {}) => {
    const query = new URLSearchParams();
    if (params.page) query.append('page', params.page);
    if (params.limit) query.append('limit', params.limit);
    if (params.status) query.append('status', params.status);
    if (params.fulfillmentStatus) query.append('fulfillmentStatus', params.fulfillmentStatus);
    if (params.paymentMethod) query.append('paymentMethod', params.paymentMethod);
    if (params.memberId) query.append('memberId', params.memberId);
    if (params.planId) query.append('planId', params.planId);
    if (params.startDate) query.append('startDate', params.startDate);
    if (params.endDate) query.append('endDate', params.endDate);
    if (params.search) query.append('search', params.search);

    const queryString = query.toString() ? `?${query.toString()}` : '';
    const response = await fetch(`${API_BASE_URL}/payments/all${queryString}`, {
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch payments');
    return data.data;
  },

  getStats: async () => {
    const response = await fetch(`${API_BASE_URL}/payments/stats`, {
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch payment stats');
    return data.data?.stats;
  },

  getById: async (id) => {
    const response = await fetch(`${API_BASE_URL}/payments/${id}`, {
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch payment record');
    return data.data?.payment;
  },

  recordManual: async (paymentData) => {
    const response = await fetch(`${API_BASE_URL}/payments/manual`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify(paymentData),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to record manual payment');
    return data.data?.payment;
  },

  updateNotes: async (id, notes) => {
    const response = await fetch(`${API_BASE_URL}/payments/${id}/notes`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify({ notes }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to update payment notes');
    return data.data?.payment;
  },
};

/**
 * Phase 9: Fitness Progress API Service
 */
export const progressApi = {
  create: async (progressData) => {
    const response = await fetch(`${API_BASE_URL}/progress`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify(progressData),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to create progress record');
    return data.data?.progress;
  },

  getMyProgress: async () => {
    const response = await fetch(`${API_BASE_URL}/progress/me`, {
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch personal progress');
    return data.data;
  },

  getMemberProgress: async (memberId) => {
    const response = await fetch(`${API_BASE_URL}/progress/member/${memberId}`, {
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch member progress');
    return data.data;
  },

  getAll: async (params = {}) => {
    const query = new URLSearchParams();
    if (params.page) query.append('page', params.page);
    if (params.limit) query.append('limit', params.limit);
    if (params.memberId) query.append('memberId', params.memberId);
    if (params.search) query.append('search', params.search);
    if (params.startDate) query.append('startDate', params.startDate);
    if (params.endDate) query.append('endDate', params.endDate);

    const queryString = query.toString() ? `?${query.toString()}` : '';
    const response = await fetch(`${API_BASE_URL}/progress${queryString}`, {
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch progress logs');
    return data.data;
  },

  getById: async (id) => {
    const response = await fetch(`${API_BASE_URL}/progress/${id}`, {
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch progress record');
    return data.data?.progress;
  },

  update: async (id, progressData) => {
    const response = await fetch(`${API_BASE_URL}/progress/${id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify(progressData),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to update progress record');
    return data.data?.progress;
  },

  delete: async (id) => {
    const response = await fetch(`${API_BASE_URL}/progress/${id}`, {
      method: 'DELETE',
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to delete progress record');
    return data;
  },
};

/**
 * Phase 10: In-App Notifications API Service
 */
export const notificationsApi = {
  getAll: async (params = {}) => {
    const query = new URLSearchParams();
    if (params.page) query.append('page', params.page);
    if (params.limit) query.append('limit', params.limit);
    if (params.isRead !== undefined) query.append('isRead', params.isRead);

    const queryString = query.toString() ? `?${query.toString()}` : '';
    const response = await fetch(`${API_BASE_URL}/notifications${queryString}`, {
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch notifications');
    return data.data;
  },

  getUnreadCount: async () => {
    const response = await fetch(`${API_BASE_URL}/notifications/unread-count`, {
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch unread notification count');
    return data.data?.count || 0;
  },

  markAsRead: async (id) => {
    const response = await fetch(`${API_BASE_URL}/notifications/${id}/read`, {
      method: 'PATCH',
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to mark notification as read');
    return data.data?.notification;
  },

  markAllAsRead: async () => {
    const response = await fetch(`${API_BASE_URL}/notifications/read-all`, {
      method: 'PATCH',
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to mark all notifications as read');
    return data.data;
  },

  delete: async (id) => {
    const response = await fetch(`${API_BASE_URL}/notifications/${id}`, {
      method: 'DELETE',
      headers: { 'Accept': 'application/json' },
      credentials: 'include',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to delete notification');
    return data;
  },
};





