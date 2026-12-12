import {buildToneCurves} from './filterGrade';
import {FILTER_PRESETS, type FilterPreset} from './filterPresets';
import {CINEMA_LOG_PROFILES} from './logProfiles';
import type {CapturedMedia, MediaGradePayload} from '../native/CameraNative';

const neutral = buildToneCurves({});
const cache = new Map<string, ReturnType<typeof buildToneCurves>>();

/** Input options for post-grading: normal footage, or one of the app's LOG curves. */
export const GRADE_INPUTS: Array<{value: string; label: string}> = [
  {value: 'none', label: 'Standard'},
  ...CINEMA_LOG_PROFILES.map(p => ({value: p.id, label: p.name.replace('Cine Flat', 'Flat')})),
];

/** Builds the native payload: exactly the same curves the live camera uses for this look. */
export function gradePayload(item: CapturedMedia, look: FilterPreset, inputId: string): MediaGradePayload {
  let curves = cache.get(look.id);
  if (!curves) { curves = buildToneCurves(look.grade); cache.set(look.id, curves); }
  const profile = CINEMA_LOG_PROFILES.find(p => p.id === inputId);
  const label = profile ? (look.id === 'original' ? `${profile.name.replace(/[^A-Za-z0-9]/g, '')}709` : look.name) : look.name;
  return {
    uri: item.uri, isVideo: item.isVideo, name: item.name, label,
    look: curves, neutral, effect: look.nativeParams.filterEffect,
    ...(profile ? {inputLog: profile.nativeParams.logProfile} : {}),
  };
}

export const GRADE_LOOKS = FILTER_PRESETS;
