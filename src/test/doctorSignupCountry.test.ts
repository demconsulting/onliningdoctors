import { describe, expect, it } from 'vitest';
import { DEFAULT_DOCTOR_COUNTRY, DOCTOR_COUNTRIES } from '@/data/locations';
describe('HPCSA doctor signup countries', () => {
  it('defaults to South Africa and only offers South Africa', () => {
    expect(DEFAULT_DOCTOR_COUNTRY).toBe('South Africa');
    expect(DOCTOR_COUNTRIES).toEqual(['South Africa']);
  });
});
