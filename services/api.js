import axios from "axios";
import * as SecureStore from "expo-secure-store";

// Use public cloud URL if set via EXPO_PUBLIC_API_URL, else fallback to live Render backend
export const BACKEND_URL = (
  process.env.EXPO_PUBLIC_API_URL || "https://guardlink-8fvy.onrender.com"
).replace(/\/+$/, "");

export const API_URL = `${BACKEND_URL}/api`;
export const SOCKET_URL = BACKEND_URL;

const api = axios.create({ baseURL: API_URL });

api.interceptors.request.use(async (config) => {
  // Bypass localtunnel / ngrok warning pages if used
  config.headers["Bypass-Tunnel-Reminder"] = "true";
  config.headers["ngrok-skip-browser-warning"] = "true";

  const token = await SecureStore.getItemAsync("token");
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export const updateProfile = async (formData) => {
  const response = await api.put("/users/profile", formData, {
    headers: {
      "Content-Type": "multipart/form-data",
    },
  });
  return response.data;
};

export default api;
