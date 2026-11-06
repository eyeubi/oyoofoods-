import { z } from 'zod';

// Client-side validation gives fast feedback; the database re-validates everything
// through constraints and SECURITY DEFINER functions. Never rely on these alone.

// Normalize first: users often paste addresses with stray whitespace or capitals.
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('Enter a valid email address'));

/** E.164 phone format, e.g. +923001234567. */
export const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+[1-9]\d{7,14}$/, 'Enter the phone number in international format, e.g. +923001234567');

export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(72, 'Password must be at most 72 characters')
  .regex(/[A-Za-z]/, 'Password must contain a letter')
  .regex(/\d/, 'Password must contain a number');

export const fullNameSchema = z.string().trim().min(2, 'Enter your full name').max(100);

/** Roles a user may request at sign-up. 'admin' can never be self-assigned. */
export const signUpRoleSchema = z.enum(['customer', 'rider', 'merchant']);

export const signUpSchema = z.object({
  fullName: fullNameSchema,
  email: emailSchema,
  password: passwordSchema,
  phone: phoneSchema.optional(),
  role: signUpRoleSchema.default('customer'),
});
export type SignUpInput = z.infer<typeof signUpSchema>;

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password'),
});
export type SignInInput = z.infer<typeof signInSchema>;

export const resetPasswordSchema = z.object({ email: emailSchema });

export const profileUpdateSchema = z.object({
  fullName: fullNameSchema,
  phone: phoneSchema.nullable().optional(),
});
export type ProfileUpdateInput = z.infer<typeof profileUpdateSchema>;

export const latitudeSchema = z.number().min(-90).max(90);
export const longitudeSchema = z.number().min(-180).max(180);

export const addressSchema = z.object({
  label: z.string().trim().min(1).max(40),
  line1: z.string().trim().min(3).max(200),
  line2: z.string().trim().max(200).nullable().optional(),
  city: z.string().trim().min(2).max(100),
  latitude: latitudeSchema,
  longitude: longitudeSchema,
  instructions: z.string().trim().max(500).nullable().optional(),
  isDefault: z.boolean().default(false),
});
export type AddressInput = z.infer<typeof addressSchema>;

export const minorUnitsSchema = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);

export const cartItemSchema = z.object({
  productId: z.uuid(),
  variantId: z.uuid().nullable().optional(),
  addonIds: z.array(z.uuid()).max(20).default([]),
  quantity: z.number().int().min(1).max(50),
  notes: z.string().trim().max(300).nullable().optional(),
});
export type CartItemInput = z.infer<typeof cartItemSchema>;

/** Checkout request. Note: no prices or totals — the server computes them. */
export const placeOrderSchema = z.object({
  storeId: z.uuid(),
  addressId: z.uuid(),
  items: z.array(cartItemSchema).min(1).max(50),
  paymentMethod: z.enum(['cash', 'online']),
  promoCode: z.string().trim().toUpperCase().max(32).nullable().optional(),
  deliveryInstructions: z.string().trim().max(500).nullable().optional(),
  /** Client-generated UUID; repeating a request with the same key returns the same order. */
  idempotencyKey: z.uuid(),
});
export type PlaceOrderInput = z.infer<typeof placeOrderSchema>;

export const storeProfileSchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(1000).nullable().optional(),
  phone: phoneSchema.nullable().optional(),
  addressLine: z.string().trim().min(3).max(200),
  city: z.string().trim().min(2).max(100),
  latitude: latitudeSchema,
  longitude: longitudeSchema,
  prepTimeMinutes: z.number().int().min(1).max(180),
  minOrderAmount: minorUnitsSchema,
});
export type StoreProfileInput = z.infer<typeof storeProfileSchema>;

export const productSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1000).nullable().optional(),
  price: minorUnitsSchema,
  categoryId: z.uuid().nullable().optional(),
  isAvailable: z.boolean().default(true),
});
export type ProductInput = z.infer<typeof productSchema>;

/** Rider vehicle details. A plate is required for motor vehicles. */
export const riderVehicleSchema = z
  .object({
    vehicleType: z.enum(['motorbike', 'scooter', 'bicycle', 'car', 'on_foot'], {
      error: 'Choose your vehicle type',
    }),
    vehiclePlate: z
      .string()
      .trim()
      .toUpperCase()
      .max(20, 'Plate number is too long')
      .regex(/^[A-Z0-9 -]*$/, 'Use letters, numbers, spaces or dashes')
      .optional(),
  })
  .refine(
    (v) => !['motorbike', 'scooter', 'car'].includes(v.vehicleType) || Boolean(v.vehiclePlate),
    { message: 'Enter your plate number', path: ['vehiclePlate'] },
  );
export type RiderVehicleInput = z.infer<typeof riderVehicleSchema>;

/** Upload restrictions, mirrored by storage bucket configuration. */
export const UPLOAD_LIMITS = {
  image: { maxBytes: 5 * 1024 * 1024, mimeTypes: ['image/jpeg', 'image/png', 'image/webp'] },
  document: {
    maxBytes: 10 * 1024 * 1024,
    mimeTypes: ['image/jpeg', 'image/png', 'application/pdf'],
  },
} as const;

export function firstError(error: z.ZodError): string {
  return error.issues[0]?.message ?? 'Invalid input';
}

export { z };
