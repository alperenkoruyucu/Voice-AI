import axios from 'axios';

export const API_BASE_URL = import.meta.env?.VITE_API_BASE_URL?.replace(/\/+$/, '') || '/api';

const api = axios.create({
  baseURL: API_BASE_URL,
});

export function logout() {
  localStorage.removeItem('token');
  window.location.replace('/login');
}

// Attach the auth token to every outgoing request
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

api.interceptors.response.use(
  response => response,
  error => {
    if (error.response?.status === 401) {
      // A late response from an older session must not clear a fresh login.
      const current = localStorage.getItem('token');
      const sent = error.config?.headers?.Authorization;
      if (!current || sent === `Bearer ${current}`) logout();
    }
    return Promise.reject(error);
  }
);

export default api;