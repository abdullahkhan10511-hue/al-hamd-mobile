import type { Customer } from '@/types/admin';

export type SanitizedCustomer = Omit<Customer, 'passwordHash' | 'passwordSalt'>;

/**
 * Strips sensitive password fields before returning customer objects to callers.
 */
export function sanitizeCustomer(customer: Customer): SanitizedCustomer {
  const { passwordHash: _passwordHash, passwordSalt: _passwordSalt, ...safe } = customer;
  return safe;
}

