import React, {useEffect, useMemo, useReducer, useRef, useState} from 'react';
import {View, Text, Pressable, TextInput, StyleSheet, Alert, ActivityIndicator, PanResponder} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {launchImageLibrary} from 'react-native-image-picker';
import DocumentPicker, {types as documentTypes} from 'react-native-document-picker';
import Video, {type VideoRef} from 'react-native-video';
import RNFS from 'react-native-fs';
import {copyVideoIntoAppStorage, copyMediaIntoAppStorage, isManagedMediaUri} from '../media/mediaAssetManager';
import {editorReducer, initialEditorState} from '../editor/editorReducer';
import {timelineDurationMs, type TimelineClip} from '../editor/timeline';
import {audioTrackDurationMs, type AudioTrack} from '../editor/audioTracks';
import {createMaskLayer, type MaskShape, type Point2D, type MaskFeatherMode} from '../editor/masks';
import {upsertMaskKeyframe, evaluateMaskAtTime} from '../editor/maskAnimation';
import {addTrackingSample, trackingCoverage} from '../editor/maskTracking';
import {resampleTrackingPath, smoothTrackingPath} from '../editor/maskTrackingAdvanced';
import {audioPlaybackCommands} from '../editor/audioSync';
import {nextPlaybackClipIndex, playbackPosition, shouldAdvanceAtSourceTime, sourceSeekSeconds} from '../editor/timelinePlayback';
import {EXPORT_PROFILES, estimateFileBytes} from '../editor/exportProfiles';
import {getExportService, buildExpectedOutput} from '../editor/exportRuntime';
import type {NativeExportConfig} from '../editor/nativeVideoExport';
import type {MaskEffectPreset} from '../editor/maskEffects';
import {recommendExportBitrate,type ExportQualityMode} from '../editor/exportQuality';
import {SubtitleWorkspace} from './SubtitleWorkspace';
import {
  createProject, normalizeCatalog, normalizeProjectName, projectStorageKey,
  PROJECT_CATALOG_KEY, LEGACY_PROJECT_KEY, renameProject, removeProject, previousProjectStorageKey,
  updateProjectSummary, type EditorProjectSummary,
} from '../editor/projectStore';

interface Props {
  latestRecordingUri: string | null;
  latestRecordingDurationMs: number;
  onBackToCamera?: () => void;
  initialLutPresetId?: string;
}
const formatTime = (ms: number) => {
  const seconds = Math.max(0, ms) / 1000;
  return `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toFixed(1).padStart(4, '0')}`;
};
const makeId = () => `clip-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

export function EditorWorkspace({latestRecordingUri, latestRecordingDurationMs, onBackToCamera}: Props) {
  const [state, dispatch] = useReducer(editorReducer, initialEditorState);
  const [trimSeconds, setTrimSeconds] = useState('1');
  const [exportProfile, setExportProfile] = useState(1);
  const [exportFps, setExportFps] = useState(30);
  const [exportBitrate, setExportBitrate] = useState(16000000);
  const [exportQuality,setExportQuality]=useState<ExportQualityMode>('high');
  const [maskEffectPreset, setMaskEffectPreset] = useState<MaskEffectPreset>('cinematic');
  const [maskEffectStrength,setMaskEffectStrength]=useState(1);
  const [exportRunning, setExportRunning] = useState(false);
  const [exportPercent, setExportPercent] = useState(0);
  const [exportMessage, setExportMessage] = useState('Ready to export.');
  const exportCancelRef = useRef(false);
  const exportJobRef = useRef<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pickerBusy, setPickerBusy] = useState(false);
  const [projectBusy, setProjectBusy] = useState(false);
  const [projects, setProjects] = useState<EditorProjectSummary[]>([]);
  const [activeProjectId, setActiveProjectId] = useState('');
  const [projectMessage, setProjectMessage] = useState('Loading projects…');
  const [projectNameInput, setProjectNameInput] = useState('');
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [playbackClipIndex, setPlaybackClipIndex] = useState(0);
  const [previewProgressMs, setPreviewProgressMs] = useState(0);
  const [sourceProgressMs, setSourceProgressMs] = useState(0);
  const playbackClip = state.clips[playbackClipIndex] ?? null;
  const playbackTransitionRef = useRef(false);
  const [mediaBytes, setMediaBytes] = useState(0);
  const [audioDurationSeconds, setAudioDurationSeconds] = useState('180');
  const [maskTool, setMaskTool] = useState<MaskShape>('ellipse');
  const [maskCanvasSize, setMaskCanvasSize] = useState({width: 1, height: 1});
  const [maskDraft, setMaskDraft] = useState<Point2D[]>([]);
  const maskDraftRef = useRef<Point2D[]>([]);
  const videoRef = useRef<VideoRef>(null);
  const duration = useMemo(() => timelineDurationMs(state.clips), [state.clips]);
  const selected = state.clips.find(c => c.id === state.selectedClipId) ?? null;
  const profile = EXPORT_PROFILES[exportProfile];
  const selectedMask = state.masks.find(mask => mask.id === state.selectedMaskId) ?? null;
  const audioSchedule = useMemo(() => audioPlaybackCommands(state.audioTracks, previewProgressMs, previewPlaying), [state.audioTracks, previewProgressMs, previewPlaying]);
  const estimate = estimateFileBytes(duration, exportBitrate, profile.audioBitrate);

  const normalizedTouch = (x: number, y: number): Point2D => ({
    x: Math.max(0, Math.min(1, x / Math.max(1, maskCanvasSize.width))),
    y: Math.max(0, Math.min(1, y / Math.max(1, maskCanvasSize.height))),
  });
  const maskDrawingResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: event => {
      const point = normalizedTouch(event.nativeEvent.locationX, event.nativeEvent.locationY);
      maskDraftRef.current = [point];
      setMaskDraft([point]);
    },
    onPanResponderMove: event => {
      const point = normalizedTouch(event.nativeEvent.locationX, event.nativeEvent.locationY);
      const previous = maskDraftRef.current[maskDraftRef.current.length - 1];
      if (!previous || Math.hypot(point.x - previous.x, point.y - previous.y) > 0.006) {
        const next = [...maskDraftRef.current, point];
        maskDraftRef.current = next;
        setMaskDraft(next);
      }
    },
    onPanResponderRelease: () => {
      const points = maskDraftRef.current;
      if (points.length) {
        let mask = createMaskLayer(makeId(), maskTool, `${maskTool.toUpperCase()} ${state.masks.length + 1}`);
        if (maskTool === 'polygon' && points.length >= 3) mask = {...mask, points};
        else if (maskTool === 'brush') mask = {...mask, points, brushSize: 0.025};
        else if (maskTool === 'rectangle' || maskTool === 'ellipse') {
          const xs = points.map(point => point.x), ys = points.map(point => point.y);
          const minX = Math.min(...xs), maxX = Math.max(...xs);
          const minY = Math.min(...ys), maxY = Math.max(...ys);
          mask = {...mask, center: {x:(minX+maxX)/2,y:(minY+maxY)/2},
            size: {x:Math.max(0.015,maxX-minX),y:Math.max(0.015,maxY-minY)}};
        }
        if ((maskTool !== 'polygon' || points.length >= 3) && (maskTool !== 'brush' || points.length >= 1))
          dispatch({type:'addMask', mask});
      }
      maskDraftRef.current = [];
      setMaskDraft([]);
    },
    onPanResponderTerminate: () => { maskDraftRef.current = []; setMaskDraft([]); },
  }), [maskTool, maskCanvasSize, state.masks.length]);
  const addManualTrackingSample = () => {
    if (!selectedMask) return;
    const pose = evaluateMaskAtTime(selectedMask, previewProgressMs);
    const tracked = addTrackingSample(selectedMask, {
      timeMs: previewProgressMs, x: pose.center.x, y: pose.center.y,
      scaleX: pose.scaleX, scaleY: pose.scaleY, rotationDeg: pose.rotationDeg,
      opacity: pose.opacity, confidence: 1, source: 'manual',
    });
    dispatch({type:'updateMask', id:selectedMask.id, patch:{keyframes:tracked.keyframes}});
  };
  const smoothSelectedMaskTrack = () => {
    if (!selectedMask || selectedMask.keyframes.length < 3) return;
    const samples = selectedMask.keyframes.map(keyframe => ({
      ...keyframe, confidence: 1, source: 'manual' as const,
    }));
    const path = resampleTrackingPath(samples, Number.MAX_SAFE_INTEGER);
    const smoothed = smoothTrackingPath(path, 2, 0.65);
    const keyframes = smoothed.map(({confidence,interpolated,...keyframe}) => keyframe);
    dispatch({type:'updateMask',id:selectedMask.id,patch:{keyframes}});
  };
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const rawCatalog = await AsyncStorage.getItem(PROJECT_CATALOG_KEY);
        let catalog = rawCatalog ? normalizeCatalog(JSON.parse(rawCatalog)) : null;
        if (!catalog) {
          const now = Date.now();
          const initial = createProject('My first edit', now, `project-${now}`);
          const legacyRaw = await AsyncStorage.getItem(LEGACY_PROJECT_KEY);
          let legacyClips: TimelineClip[] = [];
          if (legacyRaw) {
            try {
              const parsed = JSON.parse(legacyRaw);
              if (parsed.schemaVersion === 1 && Array.isArray(parsed.clips)) legacyClips = parsed.clips;
            } catch { /* retain an empty first project if legacy data is corrupt */ }
          }
          await AsyncStorage.setItem(projectStorageKey(initial.id), JSON.stringify({
            schemaVersion: 2, projectId: initial.id, clips: legacyClips, updatedAt: now,
          }));
          initial.clipCount = legacyClips.length;
          catalog = {schemaVersion: 1, activeProjectId: initial.id, projects: [initial]};
          await AsyncStorage.setItem(PROJECT_CATALOG_KEY, JSON.stringify(catalog));
          setProjectMessage(legacyClips.length
            ? 'Migrated your previous timeline into My first edit.'
            : 'Created your first local project.');
        }
        if (!active) return;
        setProjects(catalog.projects);
        setActiveProjectId(catalog.activeProjectId);
        const activeProject = catalog.projects.find(p => p.id === catalog!.activeProjectId)!;
        const payloadRaw = await AsyncStorage.getItem(projectStorageKey(activeProject.id))
          ?? await AsyncStorage.getItem(previousProjectStorageKey(activeProject.id));
        if (payloadRaw) {
          const payload = JSON.parse(payloadRaw);
          if ((payload.schemaVersion === 2 || payload.schemaVersion === 3 || payload.schemaVersion === 4) && Array.isArray(payload.clips))
            dispatch({type: 'hydrate', clips: payload.clips, audioTracks: Array.isArray(payload.audioTracks) ? payload.audioTracks : [], masks: Array.isArray(payload.masks) ? payload.masks : []});
        }
        setProjectNameInput(activeProject.name);
        setHydrated(true);
        setProjectMessage(`${activeProject.name} · ${activeProject.clipCount} clip(s)`);
      } catch {
        if (active) { setProjectMessage('Project storage unavailable. Editing remains in memory.'); setHydrated(true); }
      }
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!hydrated || !activeProjectId) return;
    let active = true;
    setSaving(true);
    (async () => {
      try {
        const now = Date.now();
        await AsyncStorage.setItem(projectStorageKey(activeProjectId), JSON.stringify({
          schemaVersion: 4, projectId: activeProjectId, clips: state.clips, audioTracks: state.audioTracks, masks: state.masks, updatedAt: now,
        }));
        const next = updateProjectSummary(projects, activeProjectId, state.clips.length, now);
        setProjects(next);
        await AsyncStorage.setItem(PROJECT_CATALOG_KEY, JSON.stringify({
          schemaVersion: 1, activeProjectId, projects: next,
        }));
        if (active) setProjectMessage(`Saved · ${state.clips.length} clip(s) in ${next.find(p => p.id === activeProjectId)?.name ?? 'project'}`);
      } catch {
        if (active) setProjectMessage('Could not save project. Check device storage and free space.');
      } finally { if (active) setSaving(false); }
    })();
    return () => { active = false; };
  }, [state.clips, state.audioTracks, state.masks, hydrated, activeProjectId]);

  const switchProject = async (project: EditorProjectSummary) => {
    setPreviewPlaying(false); setPlaybackClipIndex(0); setPreviewProgressMs(0);
    if (project.id === activeProjectId || projectBusy) return;
    setProjectBusy(true);
    try {
      const raw = await AsyncStorage.getItem(projectStorageKey(project.id))
        ?? await AsyncStorage.getItem(previousProjectStorageKey(project.id));
      const payload = raw ? JSON.parse(raw) : null;
      dispatch({type: 'hydrate',
        clips: (payload?.schemaVersion === 2 || payload?.schemaVersion === 3) && Array.isArray(payload.clips) ? payload.clips : [],
        audioTracks: payload?.schemaVersion === 3 && Array.isArray(payload.audioTracks) ? payload.audioTracks : []});
      setActiveProjectId(project.id);
      setProjectNameInput(project.name);
      await AsyncStorage.setItem(PROJECT_CATALOG_KEY, JSON.stringify({schemaVersion: 1, activeProjectId: project.id, projects}));
      setProjectMessage(`Opened ${project.name}.`);
    } catch { setProjectMessage('Unable to open that project.'); }
    finally { setProjectBusy(false); }
  };
  const createNewProject = async () => {
    setPreviewPlaying(false); setPlaybackClipIndex(0); setPreviewProgressMs(0);
    if (projectBusy) return;
    const name = normalizeProjectName(projectNameInput || `Project ${projects.length + 1}`);
    const project = createProject(name);
    setProjectBusy(true);
    try {
      await AsyncStorage.setItem(projectStorageKey(project.id), JSON.stringify({
        schemaVersion: 3, projectId: project.id, clips: [], audioTracks: [], updatedAt: project.createdAt,
      }));
      const next = [...projects, project];
      setProjects(next); setActiveProjectId(project.id); dispatch({type: 'hydrate', clips: []});
      await AsyncStorage.setItem(PROJECT_CATALOG_KEY, JSON.stringify({schemaVersion: 1, activeProjectId: project.id, projects: next}));
      setProjectNameInput(project.name); setProjectMessage(`Created ${project.name}.`);
    } catch { setProjectMessage('Could not create project.'); }
    finally { setProjectBusy(false); }
  };
  const saveProjectName = async () => {
    const next = renameProject(projects, activeProjectId, projectNameInput);
    setProjects(next);
    await AsyncStorage.setItem(PROJECT_CATALOG_KEY, JSON.stringify({schemaVersion: 1, activeProjectId, projects: next}));
    setProjectMessage('Project name updated.');
  };
  const deleteCurrentProject = () => {
    if (projects.length <= 1) { setProjectMessage('Keep at least one project on this device.'); return; }
    Alert.alert('Delete project?', `“${projects.find(p => p.id === activeProjectId)?.name}” will be removed from this device.`, [
      {text: 'Cancel', style: 'cancel'},
      {text: 'Delete', style: 'destructive', onPress: async () => {
        const remaining = removeProject(projects, activeProjectId);
        const next = remaining[0];
        try {
          await AsyncStorage.removeItem(projectStorageKey(activeProjectId));
          const raw = await AsyncStorage.getItem(projectStorageKey(next.id))
            ?? await AsyncStorage.getItem(previousProjectStorageKey(next.id));
          const payload = raw ? JSON.parse(raw) : null;
          dispatch({type: 'hydrate',
            clips: (payload?.schemaVersion === 2 || payload?.schemaVersion === 3) && Array.isArray(payload.clips) ? payload.clips : [],
            audioTracks: payload?.schemaVersion === 3 && Array.isArray(payload.audioTracks) ? payload.audioTracks : []});
          setProjects(remaining); setActiveProjectId(next.id); setProjectNameInput(next.name);
          await AsyncStorage.setItem(PROJECT_CATALOG_KEY, JSON.stringify({schemaVersion: 1, activeProjectId: next.id, projects: remaining}));
          setProjectMessage('Project deleted.');
        } catch { setProjectMessage('Project deletion failed.'); }
      }},
    ]);
  };

  const addClip = async (uri: string, durationMs: number, label?: string, fileName?: string) => {
    if (!uri || !Number.isFinite(durationMs) || durationMs <= 0) return false;
    try {
      const managed = isManagedMediaUri(uri)
        ? {uri, sizeBytes: 0}
        : await copyVideoIntoAppStorage(uri, fileName ?? label);
      const clip: TimelineClip = {id: makeId(), sourceUri: managed.uri, sourceDurationMs: durationMs,
        inMs: 0, outMs: durationMs, startMs: duration, playbackRate: 1, muted: false};
      dispatch({type: 'add', clip});
      setMediaBytes(current => current + managed.sizeBytes);
      if (label) setProjectMessage(`Copied ${label} into app storage and added it to the timeline.`);
      return true;
    } catch (error: any) {
      setProjectMessage(error?.message ?? 'Could not import this video into app storage.');
      return false;
    }
  };
  const importVideos = async () => {
    if (pickerBusy) return;
    setPickerBusy(true);
    try {
      const result = await launchImageLibrary({mediaType: 'video', selectionLimit: 0, includeExtra: true, assetRepresentationMode: 'current'});
      if (result.didCancel) return;
      if (result.errorCode) { setProjectMessage(result.errorMessage ?? `Media picker error: ${result.errorCode}`); return; }
      let imported = 0, failed = 0;
      for (const asset of result.assets ?? []) {
        const durationMs = typeof asset.duration === 'number' ? asset.duration * 1000 : 0;
        if (asset.uri && durationMs > 0) {
          if (await addClip(asset.uri, durationMs, asset.fileName ?? 'video', asset.fileName)) imported++;
          else failed++;
        }
      }
      setProjectMessage(imported
        ? `Copied ${imported} video(s) into app storage.${failed ? ` ${failed} could not be copied.` : ''}`
        : 'No videos were imported. Check that the selected files are accessible.');
    } catch (error: any) { setProjectMessage(error?.message ?? 'Unable to open the device video library.'); }
    finally { setPickerBusy(false); }
  };
  const importAudioTrack = async () => {
    if (pickerBusy) return;
    const durationMs = Number(audioDurationSeconds) * 1000;
    if (!Number.isFinite(durationMs) || durationMs <= 0) {
      setProjectMessage('Enter a valid audio duration in seconds before importing.');
      return;
    }
    setPickerBusy(true);
    try {
      const picked = await DocumentPicker.pickSingle({type: [documentTypes.audio], copyTo: 'cachesDirectory'});
      const managed = await copyMediaIntoAppStorage(picked.fileCopyUri ?? picked.uri, picked.name ?? 'audio-track');
      const track: AudioTrack = {
        id: `audio-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        sourceUri: managed.uri, fileName: picked.name ?? managed.fileName,
        sourceDurationMs: durationMs, sourceInMs: 0, sourceOutMs: durationMs,
        timelineStartMs: 0, volume: 0.8, fadeInMs: 0, fadeOutMs: 0, muted: false,
      };
      dispatch({type: 'addAudio', track});
      setMediaBytes(current => current + managed.sizeBytes);
      setProjectMessage(`Imported ${track.fileName}. Verify its duration; document picker metadata does not reliably provide audio duration.`);
    } catch (error: any) {
      if (DocumentPicker.isCancel(error)) return;
      setProjectMessage(error?.message ?? 'Unable to import this audio file.');
    } finally { setPickerBusy(false); }
  };
  const addLatest = async () => {
    if (latestRecordingUri && latestRecordingDurationMs > 0) {
      setPickerBusy(true);
      await addClip(latestRecordingUri, latestRecordingDurationMs, 'latest recording', 'recording.mp4');
      setPickerBusy(false);
    }
  };
  const startTimelinePlayback = () => {
    if (!state.clips.length) return;
    setPlaybackClipIndex(0);
    setPreviewProgressMs(0);
    setSourceProgressMs(state.clips[0].inMs);
    playbackTransitionRef.current = false;
    setPreviewPlaying(true);
  };
  const advancePlayback = () => {
    if (playbackTransitionRef.current) return;
    playbackTransitionRef.current = true;
    const nextIndex = nextPlaybackClipIndex(state.clips, playbackClipIndex);
    if (nextIndex === null) {
      setPreviewPlaying(false);
      setPreviewProgressMs(duration);
      return;
    }
    const nextClip = state.clips[nextIndex];
    setPlaybackClipIndex(nextIndex);
    setSourceProgressMs(nextClip.inMs);
    setPreviewProgressMs(state.clips.slice(0, nextIndex).reduce((sum, clip) => sum + clipDurationMsSafe(clip), 0));
  };
  const handlePlaybackProgress = (currentTimeSeconds: number) => {
    if (!playbackClip) return;
    const sourceMs = currentTimeSeconds * 1000;
    setSourceProgressMs(sourceMs);
    const position = playbackPosition(state.clips, playbackClipIndex, sourceMs);
    if (position) setPreviewProgressMs(position.timelineTimeMs);
    if (shouldAdvanceAtSourceTime(playbackClip, sourceMs)) advancePlayback();
  };
  const handlePlaybackLoaded = () => {
    if (!playbackClip) return;
    playbackTransitionRef.current = false;
    videoRef.current?.seek(sourceSeekSeconds(playbackClip));
  };
  const stopTimelinePlayback = () => {
    setPreviewPlaying(false);
    setPlaybackClipIndex(0);
    setPreviewProgressMs(0);
    setSourceProgressMs(0);
  };
  const actionButton = (label: string, onPress: () => void, disabled = false, key?: string | number) =>
    <Pressable key={key ?? label} disabled={disabled} onPress={onPress} style={[styles.button, disabled && styles.disabled]}><Text style={styles.buttonText}>{label}</Text></Pressable>;

  const addMask = (shape: MaskShape) => {
    const mask = createMaskLayer(makeId(), shape, `${shape.toUpperCase()} ${state.masks.length + 1}`);
    dispatch({type: 'addMask', mask});
  };
  const addMaskKeyframe = () => {
    if (!selectedMask) return;
    dispatch({type: 'updateMask', id: selectedMask.id, patch: upsertMaskKeyframe(selectedMask, {
      timeMs: previewProgressMs, x: selectedMask.center.x, y: selectedMask.center.y,
      scaleX: 1, scaleY: 1, rotationDeg: selectedMask.rotationDeg, opacity: selectedMask.opacity,
    })});
  };


  const chooseExportProfile = (index:number) => {
    const next=EXPORT_PROFILES[index];
    setExportProfile(index);setExportFps(next.fps);setExportQuality('high');setExportBitrate(recommendExportBitrate(next.width,next.height,next.fps,next.codec.toLowerCase() as 'h264'|'hevc','high').bitrate);
  };
  const chooseExportFps = (fps:number) => {
    setExportFps(fps);
    setExportBitrate(recommendExportBitrate(profile.width,profile.height,fps,profile.codec.toLowerCase() as 'h264'|'hevc',exportQuality).bitrate);
  };
  const chooseExportQuality = (mode:ExportQualityMode) => {
    setExportQuality(mode);
    setExportBitrate(recommendExportBitrate(profile.width,profile.height,exportFps,profile.codec.toLowerCase() as 'h264'|'hevc',mode).bitrate);
  };
  const runStreamingExport = async () => {
    if(exportRunning||!state.clips.length) return;
    setExportRunning(true);setExportPercent(0);exportCancelRef.current=false;
    setExportMessage('Preparing native decoder and MP4 encoder…');
    try {
      const directory=`${RNFS.DocumentDirectoryPath}/CineCraftExports`;
      await RNFS.mkdir(directory);
      const outputPath=`${directory}/CineCraft_${Date.now()}.mp4`;
      const config:NativeExportConfig={
        outputUri:`file://${outputPath}`,width:profile.width,height:profile.height,
        fps:exportFps,bitrate:exportBitrate,codec:profile.codec.toLowerCase() as 'h264'|'hevc',
        audioSampleRate:48000,audioChannels:2,colorSpace:'bt709-sdr',
      };
      // Runs through the export queue: storage preflight, output verification, and cleanup of failed/cancelled files.
      const service=getExportService();
      const jobId=service.enqueue({
        stream:{clips:state.clips,masks:state.masks,audioTracks:state.audioTracks,maskEffectPreset,maskEffectStrength,config},
        expected:buildExpectedOutput(config,state.clips,state.audioTracks),
        onProgress:(percent,frames,audio)=>{setExportPercent(percent);setExportMessage(`${frames} video frames · ${audio} audio packets processed`);},
      });
      exportJobRef.current=jobId;
      await service.idle();
      const job=service.list().find(j=>j.id===jobId);
      if(job?.state==='completed'&&job.result) {
        const warnings=job.result.validation.issues.filter(i=>i.severity==='warning');
        setExportMessage(`Export verified · ${job.result.outputUri} · ${(job.result.bytesWritten/1024/1024).toFixed(1)} MB${warnings.length?` · ${warnings.length} unverified item(s): ${warnings.map(w=>w.code).join(', ')}`:''}`);
      } else if(job?.state==='cancelled') setExportMessage('Export cancelled. Partial file removed.');
      else setExportMessage(job?.error??'Export failed. Check source media and native codec support.');
    } catch(error:any) {
      setExportMessage(error?.message??'Export failed. Check source media and native codec support.');
    } finally {setExportRunning(false);}
  };
  const cancelStreamingExport = () => {
    exportCancelRef.current=true;
    if(exportJobRef.current) getExportService().cancel(exportJobRef.current);
    setExportMessage('Cancellation requested…');
  };

  return <View style={styles.panel}>
    <View style={styles.topHeaderRow}>
      {onBackToCamera ? (
        <Pressable onPress={onBackToCamera} style={styles.backButton}>
          <Text style={styles.backButtonText}>← CAMERA</Text>
        </Pressable>
      ) : null}
      <Text style={[styles.heading, {flex: 1}]}>CINECRAFT EDITOR · PROJECTS & TIMELINE</Text>
    </View>
    <Text style={styles.caption}>Manage separate local edits on this device. Each project has its own timeline.</Text>
    <View style={styles.row}>
      <TextInput value={projectNameInput} onChangeText={setProjectNameInput} placeholder="Project name" placeholderTextColor="#65707c" style={styles.nameInput}/>
      {actionButton('SAVE NAME', saveProjectName, !hydrated || !activeProjectId)}
      {actionButton('+ NEW PROJECT', createNewProject, !hydrated || projectBusy)}
      {actionButton('DELETE', deleteCurrentProject, !hydrated || projects.length <= 1)}
    </View>
    <View style={styles.projectList}>
      {projects.map(p => <Pressable key={p.id} onPress={() => switchProject(p)} style={[styles.projectChip, p.id === activeProjectId && styles.projectChipActive]}>
        <Text style={styles.projectChipTitle}>{p.name}</Text><Text style={styles.projectChipMeta}>{p.clipCount} clips</Text>
      </Pressable>)}
    </View>
    <View style={styles.row}>
      {actionButton('+ IMPORT VIDEOS', importVideos, pickerBusy || !hydrated)}
      {actionButton('+ ADD LAST RECORDING', addLatest, pickerBusy || !latestRecordingUri || latestRecordingDurationMs <= 0)}
      <Text style={styles.duration}>{formatTime(duration)}</Text>
    </View>
    <View style={styles.projectStatus}>
      {saving || pickerBusy || projectBusy ? <ActivityIndicator size="small" color="#d7a85b"/> : <View style={styles.statusDot}/>}
      <Text style={styles.caption}>{projectMessage}</Text>
    </View>
    {!hydrated && <Text style={styles.empty}>Restoring local projects…</Text>}
    {!state.clips.length && hydrated ? <Text style={styles.empty}>No clips in this project. Import a video or record a clip to begin.</Text> :
      state.clips.map((clip, index) => <Pressable key={clip.id} onPress={() => dispatch({type: 'select', id: clip.id})} style={[styles.clip, selected?.id === clip.id && styles.clipSelected]}>
        <View style={styles.row}><Text style={styles.clipTitle}>CLIP {index + 1} · {formatTime(clipDurationMsSafe(clip))}</Text><Text style={styles.clipMeta}>{clip.muted ? 'MUTED' : 'AUDIO ON'} · {clip.playbackRate.toFixed(2)}×</Text></View>
        <View style={styles.track}><View style={[styles.trackFill, {width: `${Math.max(4, Math.min(100, clipDurationMsSafe(clip) / Math.max(1, duration) * 100))}%`}]}/></View>
        <Text numberOfLines={1} style={styles.uri}>{clip.sourceUri}</Text>
      </Pressable>)}
    {selected && <>
      <Text style={styles.section}>TIMELINE PLAYBACK</Text>
      <View style={styles.previewFrame}>
        {playbackClip ? <Video
          key={playbackClip.id}
          ref={videoRef}
          source={{uri: playbackClip.sourceUri}}
          style={styles.previewVideo}
          resizeMode="contain"
          paused={!previewPlaying}
          muted={playbackClip.muted}
          rate={playbackClip.playbackRate}
          repeat={false}
          onLoad={handlePlaybackLoaded}
          onProgress={event => handlePlaybackProgress(event.currentTime)}
          onEnd={advancePlayback}
          onError={() => { setPreviewPlaying(false); setProjectMessage('Playback failed. The selected source may be unsupported or unavailable.'); }}
          controls={false}
          progressUpdateInterval={100}
        /> : <Text style={styles.caption}>Add a clip to preview the timeline.</Text>}
        <View
          style={styles.maskInteractionLayer}
          onLayout={event => setMaskCanvasSize({width:event.nativeEvent.layout.width,height:event.nativeEvent.layout.height})}
          {...maskDrawingResponder.panHandlers}
        >
          {selectedMask ? (() => {
            const pose = evaluateMaskAtTime(selectedMask, previewProgressMs);
            const left = (pose.center.x - selectedMask.size.x * pose.scaleX / 2) * maskCanvasSize.width;
            const top = (pose.center.y - selectedMask.size.y * pose.scaleY / 2) * maskCanvasSize.height;
            return <View pointerEvents="none" style={[
              styles.maskOutline,
              {left,top,width:selectedMask.size.x*pose.scaleX*maskCanvasSize.width,
                height:selectedMask.size.y*pose.scaleY*maskCanvasSize.height,
                borderRadius:selectedMask.shape==='ellipse'?999:2,
                borderColor:selectedMask.enabled?'#e8bd72':'#89919b',
                opacity:pose.opacity*selectedMask.opacity,
                transform:[{rotate:`${pose.rotationDeg}deg`}],
              },
            ]}/>;
          })() : null}
          {selectedMask && selectedMask.points.length > 1 ? selectedMask.points.map((point,index) => {
            const next = selectedMask.points[index+1] ?? (selectedMask.shape==='polygon' ? selectedMask.points[0] : undefined);
            if (!next) return null;
            const x1=point.x*maskCanvasSize.width, y1=point.y*maskCanvasSize.height;
            const x2=next.x*maskCanvasSize.width, y2=next.y*maskCanvasSize.height;
            const dx=x2-x1, dy=y2-y1, length=Math.hypot(dx,dy);
            return <View key={`mask-segment-${index}`} pointerEvents="none" style={{
              position:'absolute',left:x1+dx/2-length/2,top:y1+dy/2-1,width:length,height:2,
              backgroundColor:'#e8bd72',transform:[{rotate:`${Math.atan2(dy,dx)}rad`}],
            }}/>;
          }) : null}
          {maskDraft.map((point,index)=><View key={`draft-${index}`} pointerEvents="none" style={[
            styles.maskDraftDot,{left:point.x*maskCanvasSize.width-3,top:point.y*maskCanvasSize.height-3},
          ]}/>)}
        </View>
      </View>
      <View style={styles.row}>
        {actionButton('PLAY TIMELINE', startTimelinePlayback, !state.clips.length)}
        {actionButton('PAUSE', () => setPreviewPlaying(false), !previewPlaying)}
        {actionButton('STOP', stopTimelinePlayback, !state.clips.length)}
        <Text style={styles.caption}>{formatTime(previewProgressMs)} / {formatTime(duration)}</Text>
      </View>
      <Text style={styles.caption}>Sequential source playback with per-clip IN/OUT boundaries, mute and playback speed. This is a preview player, not a rendered export.</Text>
      <Text style={styles.section}>SELECTED CLIP · SOURCE TRIM</Text>
      <Text style={styles.caption}>IN {formatTime(selected.inMs)} · OUT {formatTime(selected.outMs)} · SOURCE {formatTime(selected.sourceDurationMs)}</Text>
      <View style={styles.row}><Text style={styles.small}>Set IN (seconds)</Text><TextInput value={trimSeconds} onChangeText={setTrimSeconds} keyboardType="decimal-pad" style={styles.input}/>
        {actionButton('SET IN', () => { const value = Number(trimSeconds) * 1000; if (Number.isFinite(value) && value >= 0 && value < selected.outMs) dispatch({type: 'trim', id: selected.id, inMs: value, outMs: selected.outMs}); })}</View>
      <View style={styles.row}>
        {actionButton('−0.5s OUT', () => dispatch({type: 'trim', id: selected.id, inMs: selected.inMs, outMs: Math.max(selected.inMs + 100, selected.outMs - 500)}), selected.outMs - selected.inMs <= 100)}
        {actionButton('+0.5s OUT', () => dispatch({type: 'trim', id: selected.id, inMs: selected.inMs, outMs: Math.min(selected.sourceDurationMs, selected.outMs + 500)}), selected.outMs >= selected.sourceDurationMs)}
      </View>
      <View style={styles.row}>
        {actionButton('SPLIT AT MIDPOINT', () => dispatch({type: 'split', id: selected.id, sourceTimeMs: selected.inMs + (selected.outMs - selected.inMs) / 2}), selected.outMs - selected.inMs < 200)}
        {actionButton(selected.muted ? 'UNMUTE' : 'MUTE', () => dispatch({type: 'mute', id: selected.id, muted: !selected.muted}))}
      </View>
      <View style={styles.row}>
        {actionButton('MOVE LEFT', () => dispatch({type: 'move', id: selected.id, direction: -1}), state.clips[0]?.id === selected.id)}
        {actionButton('MOVE RIGHT', () => dispatch({type: 'move', id: selected.id, direction: 1}), state.clips[state.clips.length - 1]?.id === selected.id)}
        {actionButton('DELETE CLIP', () => dispatch({type: 'remove', id: selected.id}))}
      </View>
    </>}
    <Text style={styles.section}>INDEPENDENT AUDIO TRACKS</Text>
    <Text style={styles.caption}>Import music, ambience or voiceover. Set source duration in seconds before import; confirm it against the actual file.</Text>
    <View style={styles.row}>
      <Text style={styles.small}>Duration (sec)</Text>
      <TextInput value={audioDurationSeconds} onChangeText={setAudioDurationSeconds} keyboardType="decimal-pad" style={styles.input}/>
      {actionButton('+ IMPORT AUDIO', importAudioTrack, pickerBusy || !hydrated)}
    </View>
    {!state.audioTracks.length ? <Text style={styles.empty}>No independent audio tracks in this project.</Text> :
      state.audioTracks.map((track, index) => <View key={track.id} style={styles.audioTrack}>
        <View style={styles.row}>
          <Text numberOfLines={1} style={styles.clipTitle}>AUDIO {index + 1} · {track.fileName}</Text>
          <Text style={styles.clipMeta}>{track.muted ? 'MUTED' : `${Math.round(track.volume * 100)}%`}</Text>
        </View>
        <Text style={styles.caption}>Trim {formatTime(track.sourceInMs)}–{formatTime(track.sourceOutMs)} · starts {formatTime(track.timelineStartMs)} · length {formatTime(audioTrackDurationMs(track))}</Text>
        <View style={styles.track}><View style={[styles.audioTrackFill, {width: `${Math.max(4, Math.min(100, audioTrackDurationMs(track) / Math.max(1, duration) * 100))}%`}]}/></View>
        <View style={styles.row}>
          {actionButton('VOL -', () => dispatch({type: 'updateAudio', id: track.id, patch: {volume: Math.max(0, Number((track.volume - 0.1).toFixed(2)))} }), track.volume <= 0)}
          {actionButton('VOL +', () => dispatch({type: 'updateAudio', id: track.id, patch: {volume: Math.min(1, Number((track.volume + 0.1).toFixed(2)))} }), track.volume >= 1)}
          {actionButton(track.muted ? 'UNMUTE' : 'MUTE', () => dispatch({type: 'updateAudio', id: track.id, patch: {muted: !track.muted}}))}
          {actionButton('FADE IN +0.5s', () => dispatch({type: 'updateAudio', id: track.id, patch: {fadeInMs: Math.min(audioTrackDurationMs(track) - track.fadeOutMs, track.fadeInMs + 500)}}))}
          {actionButton('FADE OUT +0.5s', () => dispatch({type: 'updateAudio', id: track.id, patch: {fadeOutMs: Math.min(audioTrackDurationMs(track) - track.fadeInMs, track.fadeOutMs + 500)}}))}
          {actionButton('REMOVE', () => dispatch({type: 'removeAudio', id: track.id}))}
        </View>
        <Text style={styles.caption}>Fade IN {formatTime(track.fadeInMs)} · Fade OUT {formatTime(track.fadeOutMs)} · audio playback/mixing is not yet connected.</Text>
      </View>)}
    {activeProjectId ? <SubtitleWorkspace projectId={activeProjectId} durationMs={duration} /> : null}
    <Text style={styles.section}>DAVINCI-STYLE MASK WORKSPACE · NON-DESTRUCTIVE</Text>
    <Text style={styles.caption}>Draw directly over the video preview. Drag to create rectangle/ellipse bounds, trace polygon vertices or paint a brush stroke. The dashed outline is an authoring overlay, not a pixel-level composite.</Text>
    <View style={styles.row}>
      {(['ellipse','rectangle','polygon','brush'] as MaskShape[]).map(tool => actionButton(maskTool===tool ? `[ ${tool.toUpperCase()} ]` : tool.toUpperCase(), () => setMaskTool(tool), false, `tool-${tool}`))}
    </View>
    <Text style={styles.caption}>Active tool: {maskTool.toUpperCase()} · Touch and drag on the video preview to create a mask.</Text>
    {!state.masks.length ? <Text style={styles.empty}>No masks yet. Add an ellipse or rectangle to begin.</Text> :
      state.masks.map((mask, index) => <View key={mask.id} style={styles.audioTrack}>
        <View style={styles.row}>
          <Pressable onPress={() => dispatch({type:'selectMask', id:mask.id})} style={[styles.projectChip, state.selectedMaskId===mask.id && styles.projectChipActive]}>
            <Text style={styles.clipTitle}>{index+1}. {mask.name}</Text>
            <Text style={styles.clipMeta}>{mask.shape.toUpperCase()} · {mask.keyframes.length} KEY</Text>
          </Pressable>
          {actionButton(mask.enabled ? 'DISABLE' : 'ENABLE', () => dispatch({type:'updateMask',id:mask.id,patch:{enabled:!mask.enabled}}))}
          {actionButton('REMOVE', () => dispatch({type:'removeMask',id:mask.id}))}
        </View>
      </View>)}
    {selectedMask ? <>
      <Text style={styles.caption}>Selected: {selectedMask.name} · {selectedMask.combine.toUpperCase()} · {selectedMask.invert ? 'INVERTED' : 'NORMAL'} · {selectedMask.enabled ? 'ACTIVE' : 'DISABLED'}</Text>
      <View style={styles.row}>
        {actionButton(selectedMask.invert ? 'UNINVERT' : 'INVERT', () => dispatch({type:'updateMask',id:selectedMask.id,patch:{invert:!selectedMask.invert}}))}
        {actionButton('FEATHER -', () => dispatch({type:'updateMask',id:selectedMask.id,patch:{feather:Math.max(0,Number((selectedMask.feather-0.005).toFixed(3)))} }), selectedMask.feather<=0)}
        {actionButton('FEATHER +', () => dispatch({type:'updateMask',id:selectedMask.id,patch:{feather:Math.min(0.25,Number((selectedMask.feather+0.005).toFixed(3)))} }), selectedMask.feather>=0.25)}
      </View>
      <View style={styles.row}>
        {(['linear','smooth','gaussian'] as MaskFeatherMode[]).map(mode =>
          actionButton(selectedMask.featherMode===mode ? `[ ${mode.toUpperCase()} EDGE ]` : `${mode.toUpperCase()} EDGE`,
            () => dispatch({type:'updateMask',id:selectedMask.id,patch:{featherMode:mode}}), false, `feather-mode-${mode}`))}
      </View>
      <View style={styles.row}>
        {actionButton('SMOOTH TRACK', smoothSelectedMaskTrack, selectedMask.keyframes.length<3)}
      </View>
      <View style={styles.row}>
        {actionButton('EXPAND +', () => dispatch({type:'updateMask',id:selectedMask.id,patch:{expansion:Math.min(0.25,Number((selectedMask.expansion+0.01).toFixed(3)))} }), selectedMask.expansion>=0.25)}
        {actionButton('CONTRACT -', () => dispatch({type:'updateMask',id:selectedMask.id,patch:{expansion:Math.max(-0.25,Number((selectedMask.expansion-0.01).toFixed(3)))} }), selectedMask.expansion<=-0.25)}
        {actionButton('COMBINE: ADD', () => dispatch({type:'updateMask',id:selectedMask.id,patch:{combine:'add'}}))}
        {actionButton('SUBTRACT', () => dispatch({type:'updateMask',id:selectedMask.id,patch:{combine:'subtract'}}))}
        {actionButton('INTERSECT', () => dispatch({type:'updateMask',id:selectedMask.id,patch:{combine:'intersect'}}))}
      </View>
      <View style={styles.row}>
        {actionButton('MOVE LEFT', () => dispatch({type:'updateMask',id:selectedMask.id,patch:{center:{...selectedMask.center,x:selectedMask.center.x-0.02}}}))}
        {actionButton('MOVE RIGHT', () => dispatch({type:'updateMask',id:selectedMask.id,patch:{center:{...selectedMask.center,x:selectedMask.center.x+0.02}}}))}
        {actionButton('MOVE UP', () => dispatch({type:'updateMask',id:selectedMask.id,patch:{center:{...selectedMask.center,y:selectedMask.center.y-0.02}}}))}
        {actionButton('MOVE DOWN', () => dispatch({type:'updateMask',id:selectedMask.id,patch:{center:{...selectedMask.center,y:selectedMask.center.y+0.02}}}))}
      </View>
      <View style={styles.row}>
        {actionButton('SIZE -', () => dispatch({type:'updateMask',id:selectedMask.id,patch:{size:{x:Math.max(0.02,selectedMask.size.x-0.05),y:Math.max(0.02,selectedMask.size.y-0.05)}}}))}
        {actionButton('SIZE +', () => dispatch({type:'updateMask',id:selectedMask.id,patch:{size:{x:Math.min(4,selectedMask.size.x+0.05),y:Math.min(4,selectedMask.size.y+0.05)}}}))}
        {actionButton('ROTATE -5°', () => dispatch({type:'updateMask',id:selectedMask.id,patch:{rotationDeg:selectedMask.rotationDeg-5}}))}
        {actionButton('ROTATE +5°', () => dispatch({type:'updateMask',id:selectedMask.id,patch:{rotationDeg:selectedMask.rotationDeg+5}}))}
        {actionButton('KEYFRAME AT PLAYHEAD', addMaskKeyframe)}
        {actionButton('ADD TRACK SAMPLE', addManualTrackingSample)}
      </View>
      <Text style={styles.caption}>Tracking samples {trackingCoverage(selectedMask,0,duration).keyframeCount} · Manual keyframes only; automatic AI tracking is not implemented.</Text>
      <Text style={styles.caption}>Feather {(selectedMask.feather*100).toFixed(1)}% frame · Expansion {(selectedMask.expansion*100).toFixed(1)}% · Rotation {selectedMask.rotationDeg.toFixed(0)}° · Keyframes {selectedMask.keyframes.length}</Text>
    </> : null}
    <Text style={styles.caption}>Audio sync planner: {audioSchedule.filter(item => item.shouldPlay).length} track(s) scheduled at current playhead. Player synchronization and audible multi-track mixing are not connected yet.</Text>
    <Text style={styles.section}>LOCAL MEDIA STORAGE</Text>
    <Text style={styles.estimate}>New imports are copied into CineCraft's private app documents folder. Current session copied bytes: {(mediaBytes / 1024 / 1024).toFixed(1)} MB</Text>
    <Text style={styles.section}>DELIVERY ESTIMATE</Text>
    <View style={styles.row}>{EXPORT_PROFILES.map((p, i) => actionButton(i === exportProfile ? `[ ${p.id.toUpperCase()} ]` : p.id.toUpperCase(), () => chooseExportProfile(i), exportRunning, `export-profile-${p.id}`))}</View>
    <Text style={styles.estimate}>{profile.width}×{profile.height} · {profile.fps}fps · {profile.codec} · approx. {(estimate / 1024 / 1024).toFixed(1)} MB</Text>
    <Text style={styles.caption}>MASKED COLOUR EFFECT</Text>
    <View style={styles.row}>{(['none','cinematic','warm','cool','monochrome'] as MaskEffectPreset[]).map(preset=>actionButton(maskEffectPreset===preset?`[ ${preset.toUpperCase()} ]`:preset.toUpperCase(),()=>setMaskEffectPreset(preset),exportRunning, `effect-preset-${preset}`))}</View>
    <Text style={styles.caption}>Effect is applied only inside the combined enabled mask area. Add/draw a mask to see a selective grade in the exported video.</Text>
    <Text style={styles.caption}>MASKED EFFECT INTENSITY</Text>
    <View style={styles.row}>{[0.25,0.5,0.75,1].map(value=>actionButton(maskEffectStrength===value?`[ ${Math.round(value*100)}% ]`:`${Math.round(value*100)}%`,()=>setMaskEffectStrength(value),exportRunning, `effect-strength-${value}`))}</View>
    <Text style={styles.caption}>OUTPUT FRAME RATE</Text>
    <View style={styles.row}>{[24,25,30,50,60].map(fps=>actionButton(exportFps===fps?`[ ${fps} FPS ]`:`${fps} FPS`,()=>chooseExportFps(fps),exportRunning, `export-fps-${fps}`))}</View>
    <Text style={styles.caption}>OUTPUT COLOUR · REC.709 SDR (8-BIT)</Text>
    <Text style={styles.caption}>This export path tags BT.709 primaries, transfer and matrix. HDR/10-bit export is not enabled.</Text>
    <Text style={styles.caption}>ENCODING QUALITY</Text>
    <View style={styles.row}>{(['draft','balanced','high','maximum'] as ExportQualityMode[]).map(mode=>actionButton(exportQuality===mode?`[ ${mode.toUpperCase()} ]`:mode.toUpperCase(),()=>chooseExportQuality(mode),exportRunning, `export-quality-${mode}`))}</View>
    <Text style={styles.caption}>Estimated bitrate is resolution/FPS/codec-aware. Current setting: {(exportBitrate/1000000).toFixed(1)} Mbps.</Text>
    <Text style={styles.caption}>VIDEO BITRATE</Text>
    <View style={styles.row}>{[8000000,12000000,20000000,45000000].map(rate=>actionButton(exportBitrate===rate?`[ ${(rate/1000000).toFixed(0)} Mbps ]`:`${(rate/1000000).toFixed(0)} Mbps`,()=>setExportBitrate(rate),exportRunning, `export-bitrate-${rate}`))}</View>
    <View style={styles.row}>
      {actionButton(exportRunning?'EXPORTING…':'START MP4 EXPORT',runStreamingExport,exportRunning||!state.clips.length)}
      {exportRunning?actionButton('CANCEL EXPORT',cancelStreamingExport):null}
    </View>
    {exportRunning?<View style={styles.track}><View style={[styles.trackFill,{width:`${exportPercent}%`}]} /></View>:null}
    <Text style={styles.caption}>{exportPercent}% · {exportMessage}</Text>
    <Text style={styles.warning}>Export now applies the selected colour grade through the animated mask stack and mixes up to four unmuted imported audio tracks with clip audio. Export uses a bounded-memory, reusable frame workspace. Transitions, speed changes, LUT stacks, automatic subject tracking and true zero-copy JSI frame transfer are not included yet. Codec/dimension support depends on the device.</Text>
    <Text style={styles.warning}>Project timelines, masks and newly imported media are stored separately inside the app's private documents area. Older projects migrated from v3 may still contain external picker URIs. Masked grading uses native OpenGL ES/Metal when available, with a CPU fallback. Frame payloads still cross the React Native bridge; native JSI/shared-texture zero-copy transport remains future work. App-private media is removed if the app is uninstalled; keep external backups.</Text>
  </View>;
}
function clipDurationMsSafe(clip: TimelineClip) { return Math.max(0, (clip.outMs - clip.inMs) / Math.max(0.01, clip.playbackRate)); }
const styles = StyleSheet.create({
  panel: {backgroundColor: '#101419', borderWidth: 1, borderColor: '#303741', padding: 12, marginTop: 16, marginBottom: 20},
  topHeaderRow: {flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8},
  backButton: {backgroundColor: '#d7a85b', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 3},
  backButtonText: {color: '#080b0e', fontSize: 9, fontWeight: '900', letterSpacing: 0.8},
  heading: {color: '#e8bd72', fontSize: 12, fontWeight: '900', letterSpacing: 1.2},
  caption: {color: '#929aa5', fontSize: 9, lineHeight: 14, marginVertical: 5},
  row: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginVertical: 5},
  button: {backgroundColor: '#263746', paddingVertical: 8, paddingHorizontal: 9, borderRadius: 4},
  buttonText: {color: '#eef1f4', fontSize: 8, fontWeight: '800'},
  disabled: {opacity: 0.3},
  duration: {color: '#e8bd72', fontSize: 13, fontWeight: '900', marginLeft: 'auto'},
  empty: {color: '#9aa2ad', fontSize: 10, padding: 12, backgroundColor: '#191f26', marginTop: 8, lineHeight: 16},
  projectStatus: {flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: '#171d24', paddingHorizontal: 8, paddingVertical: 3},
  statusDot: {width: 6, height: 6, borderRadius: 3, backgroundColor: '#67d69b'},
  projectList: {flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginVertical: 6},
  projectChip: {backgroundColor: '#1b222a', borderWidth: 1, borderColor: '#303741', padding: 8, minWidth: 90},
  projectChipActive: {borderColor: '#d7a85b', backgroundColor: '#29251d'},
  projectChipTitle: {color: '#eef1f4', fontSize: 9, fontWeight: '800'},
  projectChipMeta: {color: '#929aa5', fontSize: 8, marginTop: 3},
  nameInput: {minWidth: 110, flexGrow: 1, backgroundColor: '#080b0e', color: '#fff', padding: 7, fontSize: 10},
  clip: {backgroundColor: '#1b222a', padding: 9, marginTop: 6, borderWidth: 1, borderColor: '#303741'},
  clipSelected: {borderColor: '#d7a85b'},
  audioTrack: {backgroundColor: '#1b222a', padding: 9, marginTop: 6, borderWidth: 1, borderColor: '#405047'},
  audioTrackFill: {height: '100%', backgroundColor: '#6bb88c'},
  clipTitle: {color: '#e8e9eb', fontSize: 9, fontWeight: '900'},
  clipMeta: {color: '#d7a85b', fontSize: 8, marginLeft: 'auto'},
  track: {height: 8, backgroundColor: '#343c46', borderRadius: 4, overflow: 'hidden', marginVertical: 7},
  trackFill: {height: '100%', backgroundColor: '#c99b52'},
  uri: {color: '#7f8994', fontSize: 8},
  section: {color: '#d7a85b', fontSize: 9, fontWeight: '900', letterSpacing: 1, marginTop: 12},
  small: {color: '#aeb5bd', fontSize: 9},
  input: {minWidth: 54, backgroundColor: '#080b0e', color: '#fff', padding: 5, fontSize: 10},
  estimate: {color: '#e8bd72', fontSize: 10, fontWeight: '800', marginTop: 5},
  maskInteractionLayer: {position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, zIndex: 5},
  maskOutline: {position: 'absolute', borderWidth: 2, borderStyle: 'dashed', backgroundColor: 'rgba(232,189,114,0.06)'},
  maskDraftDot: {position: 'absolute', width: 6, height: 6, borderRadius: 3, backgroundColor: '#e8bd72'},
  previewFrame: {height: 190, backgroundColor: '#050607', borderWidth: 1, borderColor: '#343c46', marginTop: 6},
  previewVideo: {width: '100%', height: '100%'},
  warning: {color: '#a0a8b2', fontSize: 9, lineHeight: 14, marginTop: 8},
});
