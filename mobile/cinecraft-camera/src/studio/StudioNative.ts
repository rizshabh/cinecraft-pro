import React from 'react';
import {NativeModules, requireNativeComponent, type StyleProp, type ViewStyle} from 'react-native';
import type {CapturedMedia} from '../native/CameraNative';

/** Extra export choices. codec: video only. format / keepHdr (Ultra HDR): photos. keepHdr: 10-bit HDR video. */
export interface ExportOptions {codec?: 'auto' | 'h264' | 'hevc'; keepHdr?: boolean; format?: 'jpeg' | 'png'; /** video only: save this frame as a photo */ frameMs?: number;
  /** video only: custom bitrate in Mbit/s (0 / absent = match the source) */ bitrateMbps?: number;
  /** give the saved file the source's capture date, so it sits next to the original in the gallery */ keepDate?: boolean}
export interface MediaProbe {hdr: boolean; transfer: string; codec: string; bitDepth: number}
/** A preview to render: a LUT (merged into the base grade) or a complete grade. */
export type ThumbVariant = {key: string; lut?: string | null; lut2?: string; grade?: string};
export interface LibraryLut {id: string; name: string; size: number; source: string; created: number}

interface StudioModule {
  /** Android only: the Concat editor built into the app. */
  fullEditorAvailable?(): Promise<boolean>;
  openFullEditor?(): Promise<boolean>;
  lutList(): Promise<LibraryLut[]>;
  lutImport(uri: string, name: string | null): Promise<LibraryLut>;
  lutDelete(id: string): Promise<boolean>;
  lutRename(id: string, name: string): Promise<boolean>;
  saveGradeAsLut(grade: string, name: string): Promise<LibraryLut>;
  exportCube(grade: string, name: string, size: number): Promise<string>;
  thumbs(uri: string, isVideo: boolean, baseGrade: string, variants: ThumbVariant[]): Promise<Record<string, string>>;
  sampleImage(): Promise<string>;
  hdrPreview(p: {uri: string; isVideo: boolean; frameMs: number; grade: string}): Promise<{uri: string; hdr: boolean; note?: string}>;
  exportMedia(p: {uri: string; isVideo: boolean; name: string; label: string; grade: string; bitrateScale: number} & ExportOptions): Promise<CapturedMedia & {note?: string}>;
  probeMedia(uri: string, isVideo: boolean): Promise<MediaProbe>;
  cancelExport(): Promise<boolean>;
  maskImageImport(uri: string): Promise<{id: string; w: number; h: number; uri: string}>;
  stabilize(uri: string): Promise<string>;
  trackMask(uri: string, x: number, y: number, rx: number, ry: number, startMs: number): Promise<number[]>;
  autoUpright(uri: string, isVideo: boolean, frameMs: number): Promise<number>;
  cancelAnalysis(): Promise<boolean>;
  exportTimeline(project: string, name: string): Promise<CapturedMedia>;
  voiceStart(): Promise<boolean>;
  voiceStop(): Promise<string>;
  backupExport(appJson: string): Promise<string>;
  backupImport(uri: string): Promise<{app: string; lutIds: string}>;
}

const M = NativeModules.CineStudio as StudioModule | undefined;
const need = (): StudioModule => {
  if (!M) throw new Error('LUT Studio is not available in this build.');
  return M;
};

export const Studio = {
  fullEditorAvailable: async (): Promise<boolean> => (await M?.fullEditorAvailable?.()) ?? false,
  openFullEditor: async (): Promise<void> => {
    const open = need().openFullEditor;
    if (!open) throw new Error('The full editor is not available in this build.');
    await open();
  },
  lutList: () => need().lutList(),
  lutImport: (uri: string, name: string | null) => need().lutImport(uri, name),
  lutDelete: (id: string) => need().lutDelete(id),
  lutRename: (id: string, name: string) => need().lutRename(id, name),
  saveGradeAsLut: (grade: string, name: string) => need().saveGradeAsLut(grade, name),
  exportCube: (grade: string, name: string, size: 33 | 65 = 33) => need().exportCube(grade, name, size),
  thumbs: (uri: string, isVideo: boolean, base: string, variants: ThumbVariant[]) =>
    need().thumbs(uri, isVideo, base, variants),
  sampleImage: () => need().sampleImage(),
  hdrPreview: (p: {uri: string; isVideo: boolean; frameMs: number; grade: string}) => need().hdrPreview(p),
  exportMedia: (p: {uri: string; isVideo: boolean; name: string; label: string; grade: string; bitrateScale: number} & ExportOptions) => need().exportMedia(p),
  probeMedia: (uri: string, isVideo: boolean) => need().probeMedia(uri, isVideo),
  cancelExport: () => need().cancelExport(),
  maskImageImport: (uri: string) => need().maskImageImport(uri),
  stabilize: (uri: string) => need().stabilize(uri),
  trackMask: (uri: string, x: number, y: number, rx: number, ry: number, startMs: number) => need().trackMask(uri, x, y, rx, ry, startMs),
  autoUpright: (uri: string, isVideo: boolean, frameMs: number) => need().autoUpright(uri, isVideo, frameMs),
  cancelAnalysis: () => need().cancelAnalysis(),
  exportTimeline: (project: object, name: string) => need().exportTimeline(JSON.stringify(project), name),
  voiceStart: () => need().voiceStart(),
  voiceStop: () => need().voiceStop(),
  backupExport: (app: object) => need().backupExport(JSON.stringify(app)),
  backupImport: (uri: string) => need().backupImport(uri),
};

type ViewProps = {
  style?: StyleProp<ViewStyle>;
  source: {uri: string; isVideo: boolean} | null;
  grade: string;
  split: number;
  showOriginal: boolean;
  playing: boolean;
  muted?: boolean;
  seek?: {ms: number; n: number} | null;
  scopes?: boolean;
  /** hist | wave | parade | vector */
  scopeMode?: string;
  /** 0 normal, 1 false colour, 2 zebras */
  viewMode?: number;
  zebra?: number;
};
const NativeStudioView = requireNativeComponent<ViewProps>('CineStudioView');
export const StudioPreview = React.memo((p: ViewProps) => React.createElement(NativeStudioView, p));

/** Shows an Ultra HDR JPEG in real HDR (Android 14+, HDR screen); the screen switches to HDR mode while it is shown. */
const NativeHdrImage = requireNativeComponent<{uri: string | null; style?: StyleProp<ViewStyle>}>('CineHdrImageView');
export const HdrImage = (p: {uri: string | null; style?: StyleProp<ViewStyle>}) => React.createElement(NativeHdrImage, p);
