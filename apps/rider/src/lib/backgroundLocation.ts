import { Platform } from 'react-native';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { createOyooClient, updateRiderLocation, type OyooClient } from '@oyoo/api-client';
import { secureSessionStorage } from '@oyoo/ui';
import { publicEnv } from './env';

/**
 * Background location while a delivery is in progress, so customers keep seeing the rider when
 * the app is minimised or the screen is off. It runs only between accepting and finishing a
 * delivery (never while just "online"), shows a persistent Android notification, and stops as
 * soon as the delivery ends. Needs a development or store build: Expo Go and web do not run
 * background tasks.
 */
export const BACKGROUND_LOCATION_TASK = 'oyoo-rider-delivery-location';

let taskClient: OyooClient | null = null;

/** The task runs outside React, so it uses its own client over the same stored session. */
function client(): OyooClient | null {
  if (!publicEnv.ok) return null;
  taskClient ??= createOyooClient({
    url: publicEnv.env.supabaseUrl,
    anonKey: publicEnv.env.supabaseAnonKey,
    storage: secureSessionStorage,
  });
  return taskClient;
}

if (Platform.OS !== 'web') {
  TaskManager.defineTask<{ locations: Location.LocationObject[] }>(
    BACKGROUND_LOCATION_TASK,
    async ({ data, error }) => {
      if (error || !data?.locations?.length) return;
      const latest = data.locations[data.locations.length - 1]!;
      const c = client();
      if (!c) return;
      // Errors (e.g. the delivery just ended) are ignored; the next update or the app stops the task.
      await updateRiderLocation(c, {
        latitude: latest.coords.latitude,
        longitude: latest.coords.longitude,
        heading: latest.coords.heading,
        speed: latest.coords.speed,
        accuracy: latest.coords.accuracy,
      });
    },
  );
}

export type BackgroundStatus = 'unsupported' | 'denied' | 'running' | 'stopped';

/** Starts background updates; asks for "Allow all the time" only now, when it is needed. */
export async function startDeliveryTracking(intervalSeconds: number): Promise<BackgroundStatus> {
  if (Platform.OS === 'web' || !(await TaskManager.isAvailableAsync())) return 'unsupported';
  const fg = await Location.getForegroundPermissionsAsync();
  if (fg.status !== 'granted') return 'denied';
  let bg = await Location.getBackgroundPermissionsAsync();
  if (bg.status !== 'granted') bg = await Location.requestBackgroundPermissionsAsync();
  if (bg.status !== 'granted') return 'denied';
  if (await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK)) return 'running';
  await Location.startLocationUpdatesAsync(BACKGROUND_LOCATION_TASK, {
    accuracy: Location.Accuracy.High,
    timeInterval: intervalSeconds * 1000,
    distanceInterval: 25,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    activityType: Location.ActivityType.AutomotiveNavigation,
    foregroundService: {
      notificationTitle: 'Delivery in progress',
      notificationBody: 'Oyoo Rider is sharing your location with the customer until you deliver.',
      notificationColor: '#FF322E',
    },
  });
  return 'running';
}

export async function stopDeliveryTracking(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    if (await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK)) {
      await Location.stopLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
    }
  } catch {
    // Not running.
  }
}
