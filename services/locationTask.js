import * as TaskManager from "expo-task-manager";
import * as Location from "expo-location";
import * as SecureStore from "expo-secure-store";
import api from "./api";

export const BACKGROUND_LOCATION_TASK = "GUARDIANLINK_BACKGROUND_LOCATION";

if (!TaskManager.isTaskDefined(BACKGROUND_LOCATION_TASK)) {
  TaskManager.defineTask(BACKGROUND_LOCATION_TASK, async ({ data, error }) => {
    if (error) {
      console.log("Background location task error:", error.message);
      return;
    }

    const locations = data?.locations;
    if (!locations || locations.length === 0) return;

    try {
      const token = await SecureStore.getItemAsync("token");
      const rawUser = await SecureStore.getItemAsync("user");
      if (!token || !rawUser) return;

      const parsedUser = JSON.parse(rawUser);
      if (parsedUser?.role !== "child") return;

      const latest = locations[locations.length - 1];
      if (!latest?.coords) return;

      await api.post("/location", {
        latitude: latest.coords.latitude,
        longitude: latest.coords.longitude,
        speed: latest.coords.speed || 0,
      });
    } catch (err) {
      console.log("Background location upload skipped:", err.message);
    }
  });
}

export async function startBackgroundLocation() {
  try {
    const { status: bgStatus } = await Location.requestBackgroundPermissionsAsync();
    if (bgStatus !== "granted") {
      return false;
    }

    const alreadyStarted = await Location.hasStartedLocationUpdatesAsync(
      BACKGROUND_LOCATION_TASK
    );
    if (alreadyStarted) return true;

    await Location.startLocationUpdatesAsync(BACKGROUND_LOCATION_TASK, {
      accuracy: Location.Accuracy.Balanced,
      timeInterval: 10000,
      distanceInterval: 10,
      pausesUpdatesAutomatically: false,
      foregroundService: {
        notificationTitle: "Smart Calc",
        notificationBody: "Background sync active",
        notificationColor: "#3366FF",
      },
    });
    return true;
  } catch (err) {
    console.log("Background location unavailable in current environment:", err.message);
    return false;
  }
}

export async function stopBackgroundLocation() {
  try {
    const isStarted = await Location.hasStartedLocationUpdatesAsync(
      BACKGROUND_LOCATION_TASK
    );
    if (isStarted) {
      await Location.stopLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
    }
  } catch (err) {
    console.log("Stop background location skipped:", err.message);
  }
}
