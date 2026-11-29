import { useEffect } from "react";
import { Stack } from "expo-router";
import { AuthProvider } from "../context/AuthContext";
import { LogBox } from "react-native";
import { BACKEND_URL } from "../services/api";
import "../services/locationTask";

LogBox.ignoreLogs([
  "expo-notifications: Android Push notifications",
  "`expo-notifications` functionality is not fully supported",
  "[expo-notifications]",
  "Must be on a physical device",
  "Failed to get push token"
]);

export default function RootLayout() {
  useEffect(() => {
    // Pre-warm cloud backend in background in case free-tier instance slept
    fetch(`${BACKEND_URL}/health`).catch(() => {});
  }, []);

  return (
    <AuthProvider>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="(child)" options={{ headerShown: false }} />
      </Stack>
    </AuthProvider>
  );
}
