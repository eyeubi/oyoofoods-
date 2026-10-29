import { readPublicEnv } from '@oyoo/config';

// Expo inlines EXPO_PUBLIC_* only when accessed as literal `process.env.NAME` expressions.
export const publicEnv = readPublicEnv({
  supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL,
  supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
  appEnv: process.env.EXPO_PUBLIC_APP_ENV,
  googleMapsApiKey: process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY,
});
