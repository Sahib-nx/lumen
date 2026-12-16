import { resolveBreakpoint } from '../useBreakpoint';

describe('resolveBreakpoint', () => {
  it('returns phone for widths below 600dp', () => {
    expect(resolveBreakpoint(390, 844)).toEqual({
      width: 390,
      height: 844,
      breakpoint: 'phone',
      isPhone: true,
      isTablet: false,
      isLandscape: false,
    });
  });

  it('returns tablet for widths >= 600dp in portrait and landscape', () => {
    expect(resolveBreakpoint(600, 960)).toMatchObject({
      breakpoint: 'tablet',
      isPhone: false,
      isTablet: true,
      isLandscape: false,
    });

    expect(resolveBreakpoint(1024, 768)).toMatchObject({
      breakpoint: 'tablet',
      isPhone: false,
      isTablet: true,
      isLandscape: true,
    });
  });
});
