import { COLORS } from './colors';

export const MAX_FONT_SCALE = 1.2;
export const MAX_TAB_FONT_SCALE = 1.1;

export const TYPOGRAPHY = {
  heroTitle: {
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.3,
    color: COLORS.white,
  },
  screenTitle: {
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: -0.2,
    color: COLORS.textPrimary,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.navy,
  },
  cardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  kpiValue: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.navy,
    fontVariant: ['tabular-nums'],
  },
  kpiLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  body: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.textPrimary,
  },
  bodySecondary: {
    fontSize: 13,
    fontWeight: '500',
    color: COLORS.textSecondary,
  },
  caption: {
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.textMuted,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.navy,
  },
  button: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.white,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
};
