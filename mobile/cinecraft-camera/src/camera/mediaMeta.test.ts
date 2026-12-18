jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
import AsyncStorage from '@react-native-async-storage/async-storage';
import {_resetMetaCache, captureMeta, logProfileFor, pruneMeta, rememberCapture, rememberLog} from './mediaMeta';

beforeEach(async () => { await AsyncStorage.clear(); _resetMetaCache(); });

describe('capture metadata', () => {
  it('keeps the LOG profile when the ratio and slate are added', async () => {
    await rememberLog('content://a', 'slog3');
    await rememberCapture('content://a', {ratio: 2.39, slate: {scene: '04', shot: '2', take: 3}});
    expect(await captureMeta('content://a')).toEqual({log: 'slog3', ratio: 2.39, slate: {scene: '04', shot: '2', take: 3}});
    expect(await logProfileFor('content://a')).toBe('slog3');
  });

  it('ignores empty fields and unknown items', async () => {
    await rememberCapture('content://b', {ratio: undefined});
    await rememberLog('content://b', null);
    expect(await captureMeta('content://b')).toEqual({});
    await rememberCapture(undefined, {ratio: 1});
    expect(await captureMeta('content://c')).toEqual({});
  });

  it('prunes deleted gallery items but keeps the app\'s own files', async () => {
    await rememberCapture('content://media/1', {ratio: 1});
    await rememberCapture('content://media/2', {ratio: 1});
    await rememberCapture('file:///data/movies/a.mp4', {ratio: 1});
    await pruneMeta(['content://media/2']);
    expect(await captureMeta('content://media/1')).toEqual({});
    expect((await captureMeta('content://media/2')).ratio).toBe(1);
    expect((await captureMeta('file:///data/movies/a.mp4')).ratio).toBe(1);
  });

  it('survives a restart', async () => {
    await rememberCapture('content://d', {ratio: 1});
    await new Promise<void>(r => setTimeout(() => r(), 0));
    _resetMetaCache();
    expect((await captureMeta('content://d')).ratio).toBe(1);
  });
});
