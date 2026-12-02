import { describe, expect, it } from 'vitest';
import { waNumber } from '../src/lib/whatsapp';

describe('waNumber', () => {
  it('adds India’s code to a mobile number written any usual way', () => {
    for (const p of ['9876543210', '98765 43210', '+91 98765 43210', '091-98765-43210', '09876543210', '919876543210']) expect(waNumber(p)).toBe('919876543210');
  });
  it('gives nothing for what cannot be a mobile number', () => {
    for (const p of ['', null, undefined, '12345', '0123456789', '1234567890', '98765432101234']) expect(waNumber(p)).toBeNull();
  });
});
