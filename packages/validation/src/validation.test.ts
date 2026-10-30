import { describe, expect, it } from 'vitest';
import {
  placeOrderSchema,
  passwordSchema,
  phoneSchema,
  riderVehicleSchema,
  signUpSchema,
} from './index';

describe('validation', () => {
  it('rejects admin as a self-selected sign-up role', () => {
    const r = signUpSchema.safeParse({
      fullName: 'Ada Admin',
      email: 'a@example.com',
      password: 'secret123',
      role: 'admin',
    });
    expect(r.success).toBe(false);
  });

  it('normalizes email and defaults role to customer', () => {
    const r = signUpSchema.parse({
      fullName: 'Ada',
      email: ' A@Example.COM ',
      password: 'secret123',
    });
    expect(r.email).toBe('a@example.com');
    expect(r.role).toBe('customer');
  });

  it('enforces password strength', () => {
    expect(passwordSchema.safeParse('short1').success).toBe(false);
    expect(passwordSchema.safeParse('lettersonly').success).toBe(false);
    expect(passwordSchema.safeParse('letters123').success).toBe(true);
  });

  it('requires E.164 phone numbers', () => {
    expect(phoneSchema.safeParse('+14155550123').success).toBe(true);
    expect(phoneSchema.safeParse('03001234567').success).toBe(false);
  });

  it('checkout input carries no client prices and rejects bad quantities', () => {
    const base = {
      storeId: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
      addressId: '7c9e6679-7425-40de-944b-e07fc1f90ae8',
      paymentMethod: 'cash',
      idempotencyKey: '7c9e6679-7425-40de-944b-e07fc1f90ae9',
      items: [{ productId: '7c9e6679-7425-40de-944b-e07fc1f90aea', quantity: 2, price: 1 }],
    };
    const ok = placeOrderSchema.parse(base);
    expect(ok.items[0]).not.toHaveProperty('price');
    expect(
      placeOrderSchema.safeParse({ ...base, items: [{ ...base.items[0], quantity: 0 }] }).success,
    ).toBe(false);
    expect(placeOrderSchema.safeParse({ ...base, items: [] }).success).toBe(false);
  });

  it('requires a plate for motor vehicles and normalizes it', () => {
    expect(riderVehicleSchema.safeParse({ vehicleType: 'motorbike' }).success).toBe(false);
    expect(riderVehicleSchema.safeParse({ vehicleType: 'bicycle' }).success).toBe(true);
    const r = riderVehicleSchema.safeParse({ vehicleType: 'car', vehiclePlate: ' lea-1234 ' });
    expect(r.success && r.data.vehiclePlate).toBe('LEA-1234');
    expect(riderVehicleSchema.safeParse({ vehicleType: 'jetpack' }).success).toBe(false);
  });
});
