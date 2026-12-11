import { describe, expect, it } from 'vitest';
import { presets, searchPresets } from '../src/core/presets';
import { presetIcon } from '../src/ui/icons';

describe('sports presets', () => {
  it('offers common sports facilities with matching SVG icons', () => {
    const sports = presets.filter((preset) => preset.category === 'Sports');
    expect(sports.length).toBeGreaterThanOrEqual(8);
    for (const preset of sports) {
      expect(presetIcon(preset)).toContain('<svg');
      expect(preset.geometry.length).toBeGreaterThan(0);
    }
  });

  it('finds sports facilities by sport name and preset tags', () => {
    expect(searchPresets('basketball').some((preset) => preset.id === 'leisure/pitch/basketball')).toBe(true);
    expect(searchPresets('swimming').some((preset) => preset.id === 'leisure/swimming_pool')).toBe(true);
  });
});
