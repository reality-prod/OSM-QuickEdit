import { describe, expect, it } from 'vitest';
import { categories, matchPreset, presets, searchPresets } from '../src/core/presets';
import { createNode } from '../src/core/types';
import { presetIcon } from '../src/ui/icons';

describe('iD tagging schema adapter', () => {
  it('loads the full searchable preset catalogue from the vendored schema', () => {
    expect(presets.length).toBeGreaterThan(1500);
    expect(categories.length).toBeGreaterThan(10);
  });
  it('searches preset names, tags and schema terms', () => {
    expect(searchPresets('basketball').some((preset) => preset.tags.sport === 'basketball')).toBe(true);
    expect(searchPresets('football').some((preset) => preset.tags.sport === 'soccer')).toBe(true);
    expect(searchPresets('coffee').some((preset) => preset.id === 'amenity/cafe')).toBe(true);
  });
  it('matches the most specific exact tag set', () => {
    const element = createNode(-1, 0, 0, { leisure: 'pitch', sport: 'basketball' });
    expect(matchPreset(element)?.id).toBe('leisure/pitch/basketball');
  });
  it('resolves schema icons to SVG markup and preserves geometry', () => {
    const soccer = searchPresets('football').find((preset) => preset.tags.sport === 'soccer');
    expect(soccer).toBeDefined();
    expect(soccer!.geometry).toContain('area');
    expect(presetIcon(soccer!)).toContain('<svg');
  });
});
