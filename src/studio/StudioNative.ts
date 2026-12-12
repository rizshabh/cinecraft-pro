import React from 'react';
import {NativeModules, requireNativeComponent, type StyleProp, type ViewStyle} from 'react-native';
import type {CapturedMedia} from '../native/CameraNative';

/** Extra export choices. codec: video only. format / keepHdr (Ultra HDR): photos. keepHdr: 10-bit HDR video. */
export interface ExportOptions {codec?: 'auto' | 'h264' | 'hevc'; keepHdr?: boolean; format?: 'jpeg' | 'png'; /** video only: save this frame as a photo */ frameMs?: number}
export interface MediaProbe {hdr: boolean; transfer: string; codec: string; bitDepth: number}
/** A preview to render: a LUT (merged into the base grade) or a complete grade. */
export type ThumbVariant = {key: string; lut?: string | null; lut2?: string; grade?: string};
export interface LibraryLut {id: string; name: string; size: number; source: string; created: number}

interface StudioModule {
  lutList(): Promise<LibraryLut[]>;
  lutImport(uri: string, name: string | null): Promise<LibraryLut>;
  lutDelete(id: string): Promise<boolean>;
  lutRename(id: string, name: string): Promise<boolean>;
  saveGradeAsLut(grade: string, name: string): Promise<LibraryLut>;
  exportCube(grade: string, name: string): Promise<string>;
  thumbs(uri: string, isVideo: boolean, baseGrade: string, variants: ThumbVariant[]): Promise<Record<string, string>>;
  sampleImage(): Promise<string>;
  hdrPreview(p: {uri: string; isVideo: boolean; frameMs: number; grade: string}): Promise<{uri: string; hdr: boolean; note?: string}>;
  exportMedia(p: {uri: string; isVideo: boolean; name: string; label: string; grade: string; bitrateScale: number} & ExportOptions): Promise<CapturedMedia & {note?: string}>;
  probeMedia(uri: string, isVideo: boolean): Promise<MediaProbe>;
  cancelExport(): Promise<boolean>;
  maskImageImport(uri: string): Promise<{id: string; w: number; h: number; uri: string}>;
}

const M = NativeModules.CineStudio as StudioModule | undefined;
const need = (): StudioModule => {
  if (!M) throw new Error('LUT Studio is not available in this build.');
  return M;
};

export const Studio = {
  lutList: () => need().lutList(),
  lutImport: (uri: string, name: string | null) => need().lutImport(uri, name),
  lutDelete: (id: string) => need().lutDelete(id),
  lutRename: (id: string, name: string) => need().lutRename(id, name),
  saveGradeAsLut: (grade: string, name: string) => need().saveGradeAsLut(grade, name),
  exportCube: (grade: string, name: string) => need().exportCube(grade, name),
  thumbs: (uri: string, isVideo: boolean, base: string, variants: ThumbVariant[]) =>
    need().thumbs(uri, isVideo, base, variants),
  sampleImage: () => need().sampleImage(),
  hdrPreview: (p: {uri: string; isVideo: boolean; frameMs: number; grade: string}) => need().hdrPreview(p),
  exportMedia: (p: {uri: string; isVideo: boolean; name: string; label: string; grade: string; bitrateScale: number} & ExportOptions) => need().exportMedia(p),
  probeMedia: (uri: string, isVideo: boolean) => need().probeMedia(uri, isVideo),
  cancelExport: () => need().cancelExport(),
  maskImageImport: (uri: string) => need().maskImageImport(uri),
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
};
const NativeStudioView = requireNativeComponent<ViewProps>('CineStudioView');
export const StudioPreview = React.memo((p: ViewProps) => React.createElement(NativeStudioView, p));

/** Shows an Ultra HDR JPEG in real HDR (Android 14+, HDR screen); the screen switches to HDR mode while it is shown. */
const NativeHdrImage = requireNativeComponent<{uri: string | null; style?: StyleProp<ViewStyle>}>('CineHdrImageView');
export const HdrImage = (p: {uri: string | null; style?: StyleProp<ViewStyle>}) => React.createElement(NativeHdrImage, p);
