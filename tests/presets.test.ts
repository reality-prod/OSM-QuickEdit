import { describe, expect, it } from 'vitest';
import { applyPreset, categories, discardedTags, deprecatedTagMappings, matchPreset, presetDefaults, presets, searchPresets } from '../src/core/presets';
import { createNode } from '../src/core/types';
import { presetIcon } from '../src/ui/icons';

describe('iD tagging schema adapter', () => {
  it('loads the translated searchable catalogue and schema metadata', () => {
    expect(presets.length).toBeGreaterThan(1500);
    expect(categories.length).toBeGreaterThan(10);
    expect(presetDefaults.point).toContain('amenity/cafe');
    expect(Object.keys(deprecatedTagMappings).length).toBeGreaterThan(100);
    expect(Object.keys(discardedTags).length).toBeGreaterThan(10);
  });

  it('searches preset names, tags and translated terms', () => {
    expect(searchPresets('basketball').some((preset) => preset.tags.sport === 'basketball')).toBe(true);
    expect(searchPresets('football').some((preset) => preset.tags.sport === 'soccer')).toBe(true);
    expect(searchPresets('coffee').some((preset) => preset.id === 'amenity/cafe')).toBe(true);
  });

  it('matches the most specific exact tag set using the tag index', () => {
    const element = createNode(-1, 0, 0, { leisure: 'pitch', sport: 'basketball' });
    expect(matchPreset(element)?.id).toBe('leisure/pitch/basketball');
  });

  it('matches wildcard schema presets without writing wildcard tag values', () => {
    const specific = matchPreset(createNode(-2, 0, 0, { shop: 'books' }));
    expect(specific?.id).toBe('shop/books');
    const fallback = matchPreset(createNode(-3, 0, 0, { shop: 'unlisted_value' }));
    expect(fallback?.id).toBe('shop');
    expect(applyPreset({}, fallback!).shop).toBeUndefined();
  });

  it('resolves copied iD SVG assets and retains field metadata', () => {
    const soccer = searchPresets('football').find((preset) => preset.tags.sport === 'soccer');
    expect(soccer).toBeDefined();
    expect(soccer!.geometry).toContain('area');
    expect(soccer!.fields.some((field) => field.key === 'name')).toBe(true);
    expect(presetIcon(soccer!)).toContain('<svg');
  });
});
