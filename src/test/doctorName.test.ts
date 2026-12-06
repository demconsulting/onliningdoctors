import { describe, it, expect } from 'vitest';
import { substituteDoctorName } from '../../supabase/functions/_shared/doctorDisplayName';
import { formatDoctorName, normalizeDoctorName } from '@/lib/doctorName';
describe('doctor titles are separate and displayed once', () => {
  it.each(['Dr', 'Dr.', 'dr', 'Prof', 'Prof.', 'Assoc. Prof', 'Assoc. Prof.'])(
    'moves leading %s into title', prefix => {
      const title = prefix.toLowerCase().startsWith('assoc') ? 'Assoc. Prof.' : prefix.toLowerCase().startsWith('prof') ? 'Prof.' : 'Dr.';
      expect(normalizeDoctorName('Dr.', `${prefix} Jane Smith`)).toEqual({ title, full_name: 'Jane Smith' });
      expect(formatDoctorName('Dr.', `${prefix} Jane Smith`)).toBe(`${title} Jane Smith`);
    });
  it('removes duplicate prefixes and preserves initials', () => {
    expect(formatDoctorName('Dr.', ' Dr. Dr PK Mabula ')).toBe('Dr. PK Mabula');
    expect(normalizeDoctorName('Dr.', 'Dr Rufus Thoka')).toEqual({ title: 'Dr.', full_name: 'Rufus Thoka' });
  });
  it('keeps a separately selected title and does not strip ordinary names', () => {
    expect(formatDoctorName('Prof.', 'Jane Smith')).toBe('Prof. Jane Smith');
    expect(normalizeDoctorName('Dr.', 'Drake Professor')).toEqual({ title: 'Dr.', full_name: 'Drake Professor' });
  });
  it('uses a single default title and handles missing names', () => {
    expect(formatDoctorName(null, 'Jane Smith')).toBe('Dr. Jane Smith');
    expect(formatDoctorName('Dr.', null)).toBe('Doctor');
    expect(formatDoctorName(null, 'Doctor')).toBe('Doctor');
  });
});

it('uses the chosen title instead of a template prefix', () => {
  expect(substituteDoctorName('Hi Dr {{doctor_name}}', formatDoctorName('Prof.', 'Jane Smith'))).toBe('Hi Prof. Jane Smith');
  expect(substituteDoctorName('Hi {{doctor_name}}', formatDoctorName('Dr.', 'Dr PK Mabula'))).toBe('Hi Dr. PK Mabula');
});
