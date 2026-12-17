import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  View, Text, StyleSheet, Pressable, ScrollView, TextInput, DeviceEventEmitter, ActivityIndicator, PermissionsAndroid, Platform, BackHandler, Modal,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {launchImageLibrary} from 'react-native-image-picker';
import DocumentPicker from 'react-native-document-picker';
import {theme} from '../theme';
import {Btn, CloseButton, Segmented, Sheet, ui} from '../components/ui';
import {Icon} from '../components/Icon';
import {Slider} from './controls';
import {Studio, StudioPreview} from './StudioNative';
import {DEFAULT_GRADE, FILM_PRESETS, cloneGrade, gradeJson, type Grade} from './gradeModel';

/** A piece of the edit: a trimmed video or a photo shown for a while, with its own look and camera move. */
export interface Clip {
  id: string; uri: string; isVideo: boolean; name: string;
  /** Videos: trim points in the source (ms). Photos: inMs = 0, outMs = how long it is shown. */
  inMs: number; outMs: number;
  /** Full source length (videos), 0 if unknown. */
  srcMs: number;
  /** Look: 'own' (its LUT Studio grade), 'l:<saved look id>', 'p:<film preset id>' or null (no grade). */
  look: string | null;
  mute: boolean; move: 'none' | 'in' | 'out' | 'left' | 'right';
}
export interface Title {id: string; text: string; startMs: number; endMs: number; x: number; y: number; size: number; color: string; font: 'sans' | 'serif' | 'mono'; bg: boolean}
export interface EditProject {
  clips: Clip[]; titles: Title[];
  music: {uri: string; name: string; volume: number; inMs: number} | null;
  voice: {uri: string; volume: number; atMs: number} | null;
  /** 0 = like the first clip, else width / height. */
  aspect: number; height: number; vcr: boolean; bitrateMbps: number;
}
const EMPTY: EditProject = {clips: [], titles: [], music: null, voice: null, aspect: 0, height: 1080, vcr: false, bitrateMbps: 0};
/** Older single-edit storage (migrated into the list on first open). */
const KEY = 'cinecraft.studio.timeline.v1';
const LIST_KEY = 'cinecraft.studio.timelines.v2';
/** One saved edit (timeline project). */
export interface SavedEdit {id: string; name: string; updated: number; project: EditProject}
const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const clipLen = (c: Clip) => Math.max(0, c.outMs - c.inMs);
const fmt = (ms: number) => { const t = Math.max(0, ms / 1000); return `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`; };
const ASPECTS = [{v: 0, l: 'Original'}, {v: 16 / 9, l: '16:9'}, {v: 9 / 16, l: '9:16'}, {v: 1, l: '1:1'}, {v: 4 / 5, l: '4:5'},
  {v: 2, l: '2:1'}, {v: 2.39, l: '2.39:1'}, {v: 21 / 9, l: '21:9'}];
const COLORS = ['#FFFFFF', '#FFE14B', '#FFB534', '#FF6B6B', '#6BC8FF', '#000000'];
const MOVES: Array<{v: Clip['move']; l: string}> = [{v: 'none', l: 'None'}, {v: 'in', l: 'Zoom in'}, {v: 'out', l: 'Zoom out'}, {v: 'left', l: 'Pan ←'}, {v: 'right', l: 'Pan →'}];

type Look = {id: string; name: string; grade: Grade};

/** Multi-clip editor: arrange, trim, split, grade per clip, titles, music, voiceover, framing and export. */
export function TimelineEditor({onClose, looks, projects}: {onClose: () => void; looks: Look[]; projects: Record<string, Grade>}) {
  const [p, setP] = useState<EditProject>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [sel, setSel] = useState(0);
  const [tab, setTab] = useState<'clip' | 'titles' | 'audio' | 'format'>('clip');
  const [titleSel, setTitleSel] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState({positionMs: 0, durationMs: 0});
  const [seek, setSeek] = useState<{ms: number; n: number} | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [previewUri, setPreviewUri] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const flash = useCallback((m: string) => { setToast(m); setTimeout(() => setToast(null), 2600); }, []);

  // several saved edits; the open one autosaves
  const [edits, setEdits] = useState<SavedEdit[]>([]);
  const [currentId, setCurrentId] = useState('');
  const [listOpen, setListOpen] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  useEffect(() => {
    (async () => {
      let list: SavedEdit[] = [];
      try { const t = await AsyncStorage.getItem(LIST_KEY); if (t) list = JSON.parse(t); } catch {}
      if (!list.length) {
        let first: EditProject = EMPTY;
        try { const old = await AsyncStorage.getItem(KEY); if (old) first = {...EMPTY, ...JSON.parse(old)}; } catch {}
        list = [{id: uid(), name: 'Edit 1', updated: Date.now(), project: first}];
      }
      list = list.map(e => ({...e, project: {...EMPTY, ...e.project}})).sort((a, b) => b.updated - a.updated);
      setEdits(list); setCurrentId(list[0].id); setP(list[0].project); setLoaded(true);
    })();
  }, []);
  useEffect(() => {
    if (!loaded || !currentId) return;
    setEdits(list => {
      const next = list.map(e => (e.id === currentId ? {...e, project: p, updated: Date.now()} : e));
      AsyncStorage.setItem(LIST_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, [p, loaded, currentId]);
  const saveList = (next: SavedEdit[]) => { setEdits(next); AsyncStorage.setItem(LIST_KEY, JSON.stringify(next)).catch(() => {}); };
  const openEdit = (e: SavedEdit) => { setCurrentId(e.id); setP(e.project); setSel(0); setTitleSel(0); setPlaying(false); setListOpen(false); };
  const newEdit = () => {
    const e: SavedEdit = {id: uid(), name: `Edit ${edits.length + 1}`, updated: Date.now(), project: EMPTY};
    saveList([e, ...edits]); openEdit(e);
  };
  const deleteEdit = (id: string) => {
    const rest = edits.filter(e => e.id !== id);
    if (!rest.length) { const e: SavedEdit = {id: uid(), name: 'Edit 1', updated: Date.now(), project: EMPTY}; saveList([e]); openEdit(e); return; }
    saveList(rest);
    if (id === currentId) openEdit(rest[0]);
  };
  const current = edits.find(e => e.id === currentId);
  useEffect(() => {
    const a = DeviceEventEmitter.addListener('CineStudioPlayback', (e: {positionMs: number; durationMs: number}) => setPos(e));
    const b = DeviceEventEmitter.addListener('CineMediaGradeProgress', (e: {progress: number}) => setProgress(x => (x === null ? x : e.progress)));
    const c = BackHandler.addEventListener('hardwareBackPress', () => { if (previewUri) setPreviewUri(null); else onClose(); return true; });
    return () => { a.remove(); b.remove(); c.remove(); };
  }, [onClose, previewUri]);

  const clip: Clip | undefined = p.clips[Math.min(sel, p.clips.length - 1)];
  const total = useMemo(() => p.clips.reduce((t, c) => t + clipLen(c), 0), [p.clips]);
  const setClip = (patch: Partial<Clip>) => setP(x => ({...x, clips: x.clips.map((c, i) => (i === sel ? {...c, ...patch} : c))}));

  // keep the preview inside the selected clip's trim
  useEffect(() => {
    if (!clip?.isVideo || !playing) return;
    if (pos.positionMs > clip.outMs || pos.positionMs < clip.inMs - 250) setSeek({ms: clip.inMs, n: Date.now()});
  }, [pos.positionMs, clip, playing]);
  useEffect(() => { if (clip?.isVideo) setSeek({ms: clip.inMs, n: Date.now()}); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [clip?.id]);

  const gradeFor = useCallback((c: Clip): Grade | null => {
    if (!c.look) return null;
    if (c.look === 'own') return projects[c.uri] ?? null;
    if (c.look.startsWith('l:')) return looks.find(l => l.id === c.look!.slice(2))?.grade ?? null;
    const preset = FILM_PRESETS.find(f => `p:${f.id}` === c.look);
    return preset ? preset.apply(cloneGrade(DEFAULT_GRADE)) : null;
  }, [looks, projects]);
  const clipGradeJson = (c: Clip) => { const g = gradeFor(c); return g ? gradeJson({...g, fx: {...g.fx, masks: []}}) : '{}'; };

  const addMedia = async () => {
    const r = await launchImageLibrary({mediaType: 'mixed', selectionLimit: 0, includeExtra: false}).catch(() => null);
    const assets = r?.assets ?? [];
    if (!assets.length) return;
    const add: Clip[] = assets.filter(a => a.uri).map(a => {
      const isVideo = (a.type ?? '').startsWith('video');
      const src = isVideo ? Math.round((a.duration ?? 0) * 1000) : 0;
      return {id: uid(), uri: a.uri!, isVideo, name: a.fileName ?? (isVideo ? 'Video' : 'Photo'), inMs: 0, outMs: isVideo ? src : 3000, srcMs: src,
        look: projects[a.uri!] ? 'own' : null, mute: false, move: isVideo ? 'none' : 'in'};
    });
    setP(x => ({...x, clips: [...x.clips, ...add]}));
    setSel(p.clips.length);
  };
  const move = (d: -1 | 1) => setP(x => {
    const j = sel + d; if (j < 0 || j >= x.clips.length) return x;
    const cs = x.clips.slice(); [cs[sel], cs[j]] = [cs[j], cs[sel]]; setSel(j); return {...x, clips: cs};
  });
  const split = () => {
    if (!clip) return;
    const at = clip.isVideo ? Math.round(pos.positionMs) : clip.inMs + clipLen(clip) / 2;
    if (at <= clip.inMs + 200 || at >= clip.outMs - 200) { flash('Move the playhead inside the clip to split it'); return; }
    const a: Clip = clip.isVideo ? {...clip, outMs: at} : {...clip, outMs: Math.round(clipLen(clip) / 2)};
    const b: Clip = clip.isVideo ? {...clip, id: uid(), inMs: at} : {...clip, id: uid(), outMs: clipLen(clip) - Math.round(clipLen(clip) / 2)};
    setP(x => ({...x, clips: [...x.clips.slice(0, sel), a, b, ...x.clips.slice(sel + 1)]}));
    flash('Clip split');
  };

  const project = (preview: boolean) => ({
    preview,
    clips: p.clips.map(c => {
      const g = gradeFor(c);
      return {uri: c.uri, isVideo: c.isVideo, inMs: c.inMs, outMs: c.outMs, durMs: clipLen(c), mute: c.mute, move: c.move,
        grade: g ? JSON.parse(gradeJson({...g, fx: {...g.fx, masks: []}})) : null};
    }),
    titles: p.titles.map(t => ({...t})),
    music: p.music, voice: p.voice, aspect: p.aspect, height: p.height,
    vcr: p.vcr ? {on: true, text: ''} : null, bitrateMbps: p.bitrateMbps,
  });
  const render = async (preview: boolean) => {
    if (!p.clips.length) { flash('Add clips first'); return; }
    if (p.clips.some(c => c.isVideo && clipLen(c) <= 0)) { flash('A clip has no length: check its trim'); return; }
    setPlaying(false); setProgress(0);
    try {
      const r = await Studio.exportTimeline(project(preview), `Edit ${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}`);
      setProgress(null);
      if (preview) setPreviewUri(r.uri); else flash('Saved to Movies/CineCraft');
    } catch (e: any) { setProgress(null); if (e?.message !== 'Cancelled.') flash(e?.message ?? 'Export failed'); }
  };

  const recordVoice = async () => {
    if (recording) {
      setRecording(false);
      try { const uri = await Studio.voiceStop(); setP(x => ({...x, voice: {uri, volume: 1, atMs: x.voice?.atMs ?? 0}})); flash('Voiceover added'); }
      catch (e: any) { flash(e?.message ?? 'Nothing recorded'); }
      return;
    }
    if (Platform.OS === 'android') {
      const ok = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO).catch(() => 'denied');
      if (ok !== PermissionsAndroid.RESULTS.GRANTED) { flash('Microphone permission is needed for a voiceover'); return; }
    }
    try { await Studio.voiceStart(); setRecording(true); setPlaying(true); } catch (e: any) { flash(e?.message ?? 'Could not record'); }
  };
  const pickMusic = async () => {
    try {
      const f = await DocumentPicker.pickSingle({type: [DocumentPicker.types.audio], copyTo: 'documentDirectory'});
      setP(x => ({...x, music: {uri: f.fileCopyUri ?? f.uri, name: f.name ?? 'Music', volume: 0.6, inMs: 0}}));
    } catch (e: any) { if (!DocumentPicker.isCancel?.(e)) flash(e?.message ?? 'Could not add music'); }
  };

  const title = p.titles[Math.min(titleSel, p.titles.length - 1)];
  const setTitle = (patch: Partial<Title>) => setP(x => ({...x, titles: x.titles.map((t, i) => (i === titleSel ? {...t, ...patch} : t))}));
  const clipStart = p.clips.slice(0, sel).reduce((t, c) => t + clipLen(c), 0);

  const lookOptions = useMemo(() => [
    {k: null as string | null, l: 'None'},
    ...(clip && projects[clip.uri] ? [{k: 'own', l: 'Its grade'}] : []),
    ...looks.map(l => ({k: `l:${l.id}`, l: l.name})),
    ...FILM_PRESETS.map(f => ({k: `p:${f.id}`, l: f.name})),
  ], [looks, projects, clip]);

  return (
    <View style={{flex: 1}}>
      <View style={s.top}>
        <CloseButton onPress={onClose} />
        <Pressable style={{flex: 1}} onPress={() => setListOpen(true)} accessibilityRole="button" accessibilityLabel="Edit projects">
          <View style={{flexDirection: 'row', alignItems: 'center', gap: 4}}>
            <Text style={s.title} numberOfLines={1}>{current?.name ?? 'Edit'}</Text>
            <Icon name="chevron-right" size={16} color={theme.textDim} />
          </View>
          <Text style={s.sub}>{p.clips.length} clip{p.clips.length === 1 ? '' : 's'} · {fmt(total)} · {edits.length} project{edits.length === 1 ? '' : 's'}</Text>
        </Pressable>
        <Btn label="Preview" disabled={!p.clips.length || progress !== null} onPress={() => render(true)} />
        <Pressable onPress={() => render(false)} disabled={!p.clips.length || progress !== null} style={[s.exportBtn, (!p.clips.length || progress !== null) && {opacity: 0.4}]}
          accessibilityRole="button" accessibilityLabel="Export video">
          <Icon name="download" size={16} color="#000" stroke={2.4} />
          <Text style={s.exportText}>Export</Text>
        </Pressable>
      </View>

      {/* preview of the selected clip, with its look */}
      <View style={{flex: 1, backgroundColor: '#000'}}>
        {clip ? <StudioPreview style={StyleSheet.absoluteFill} source={{uri: clip.uri, isVideo: clip.isVideo}} grade={clipGradeJson(clip)}
          split={-1} showOriginal={false} playing={clip.isVideo && playing && progress === null} seek={seek} />
          : <Pressable onPress={addMedia} style={s.emptyBox}><Icon name="plus" size={28} color={theme.accent} /><Text style={s.emptyText}>Add videos and photos</Text></Pressable>}
        {progress !== null && (
          <View style={s.progressOverlay}>
            <ActivityIndicator color={theme.accent} />
            <Text style={s.progressText}>Rendering · {Math.round(progress * 100)}%</Text>
            <Btn label="Cancel" onPress={() => Studio.cancelExport().catch(() => {})} />
          </View>
        )}
        {recording && <View style={s.recBadge}><View style={s.recDot} /><Text style={s.recText}>Recording voiceover · tap Stop when done</Text></View>}
      </View>
      {clip?.isVideo && (
        <View style={s.transport}>
          <Pressable onPress={() => setPlaying(x => !x)} style={s.playBtn} accessibilityRole="button" accessibilityLabel={playing ? 'Pause' : 'Play'}>
            <Icon name={playing ? 'pause' : 'play'} size={16} color="#fff" stroke={2.4} />
          </Pressable>
          <Text style={s.time}>{fmt(pos.positionMs - clip.inMs)}</Text>
          <View style={{flex: 1}}>
            <Slider label="" value={clipLen(clip) ? Math.min(1, Math.max(0, (pos.positionMs - clip.inMs) / clipLen(clip))) : 0} min={0} max={1} def={0} format={() => ''}
              gradient={[]} onChange={v => { const ms = clip.inMs + v * clipLen(clip); setPos(x => ({...x, positionMs: ms})); setSeek({ms, n: Date.now()}); }} />
          </View>
          <Text style={s.time}>{fmt(clipLen(clip))}</Text>
        </View>
      )}

      {/* clip strip */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{flexGrow: 0}} contentContainerStyle={s.strip}>
        {p.clips.map((c, i) => (
          <Pressable key={c.id} onPress={() => { setSel(i); setTab('clip'); }} style={[s.clipCard, {width: Math.max(64, Math.min(180, clipLen(c) / 60))}, i === sel && s.clipCardOn]}
            accessibilityRole="button" accessibilityLabel={`Clip ${i + 1}, ${c.name}`}>
            <Icon name={c.isVideo ? 'video' : 'image'} size={14} color={i === sel ? theme.accent : theme.textDim} />
            <Text style={s.clipName} numberOfLines={1}>{c.name}</Text>
            <Text style={s.clipDur}>{fmt(clipLen(c))}{c.look ? ' · graded' : ''}</Text>
          </Pressable>
        ))}
        <Pressable onPress={addMedia} style={[s.clipCard, s.addCard]} accessibilityRole="button" accessibilityLabel="Add clips">
          <Icon name="plus" size={18} color={theme.accent} />
          <Text style={[s.clipName, {color: theme.accent}]}>Add</Text>
        </Pressable>
      </ScrollView>

      <View style={s.panel}>
        <View style={{flexDirection: 'row', paddingHorizontal: 12, paddingTop: 8}}>
          <Segmented grow value={tab} onChange={setTab}
            options={[{value: 'clip', label: 'Clip'}, {value: 'titles', label: 'Titles'}, {value: 'audio', label: 'Audio'}, {value: 'format', label: 'Format'}]} />
        </View>
        <ScrollView style={{height: 260}} contentContainerStyle={{padding: 14, gap: 4}} keyboardShouldPersistTaps="handled">
          {tab === 'clip' && (!clip ? <Text style={s.hint}>Add clips to start. Long videos can be trimmed and split; photos are shown for a set time with a slow camera move.</Text> : <>
            {clip.isVideo ? <>
              <Slider label="Start" value={clip.inMs} min={0} max={Math.max(1, clip.srcMs || clip.outMs)} def={0} format={fmt} gradient={[]}
                onChange={v => setClip({inMs: Math.min(Math.round(v), clip.outMs - 300)})} onEnd={() => setSeek({ms: clip.inMs, n: Date.now()})} />
              <Slider label="End" value={clip.outMs} min={0} max={Math.max(1, clip.srcMs || clip.outMs)} def={clip.srcMs} format={fmt} gradient={[]}
                onChange={v => setClip({outMs: Math.max(Math.round(v), clip.inMs + 300)})} />
            </> : <Slider label="Duration" value={clip.outMs} min={500} max={15000} def={3000} step={100} format={fmt} gradient={[]} onChange={v => setClip({outMs: Math.round(v)})} />}
            <View style={s.row}>
              <Btn grow label="Split" onPress={split} />
              <Btn grow label="◀" disabled={sel === 0} onPress={() => move(-1)} />
              <Btn grow label="▶" disabled={sel >= p.clips.length - 1} onPress={() => move(1)} />
              <Btn grow label="Copy" onPress={() => { setP(x => ({...x, clips: [...x.clips.slice(0, sel + 1), {...clip, id: uid()}, ...x.clips.slice(sel + 1)]})); setSel(sel + 1); }} />
              <Btn grow variant="danger" label="Delete" onPress={() => { setP(x => ({...x, clips: x.clips.filter((_, i) => i !== sel)})); setSel(Math.max(0, sel - 1)); }} />
            </View>
            <Text style={[ui.section, {marginTop: 10}]}>LOOK</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap: 6, paddingVertical: 6}}>
              {lookOptions.map(o => (
                <Pressable key={o.k ?? 'none'} onPress={() => setClip({look: o.k})} style={[s.chip, clip.look === o.k && s.chipOn]} accessibilityRole="button" accessibilityLabel={`Look ${o.l}`}>
                  <Text style={[s.chipText, clip.look === o.k && {color: '#000'}]}>{o.l}</Text>
                </Pressable>
              ))}
            </ScrollView>
            <Btn label="Use this clip's look on every clip" onPress={() => { setP(x => ({...x, clips: x.clips.map(c => ({...c, look: clip.look === 'own' ? (projects[c.uri] ? 'own' : c.look) : clip.look}))})); flash('Look applied to all clips'); }} />
            <Text style={[ui.section, {marginTop: 10}]}>CAMERA MOVE</Text>
            <Segmented value={clip.move} onChange={v => setClip({move: v})} options={MOVES.map(m => ({value: m.v, label: m.l}))} />
            {clip.isVideo && <View style={[s.row, {marginTop: 8}]}><Btn grow label={clip.mute ? 'Sound off' : 'Sound on'} active={!clip.mute} onPress={() => setClip({mute: !clip.mute})} /></View>}
            <Text style={s.hint}>Grade a clip in LUT Studio first to use "Its grade", or pick a saved look or film preset. Masks are left out in edits.</Text>
          </>)}

          {tab === 'titles' && <>
            <View style={s.row}>
              <Btn grow variant="primary" label="+ Title" onPress={() => {
                const t: Title = {id: uid(), text: 'Title', startMs: clipStart, endMs: clipStart + 3000, x: 0.5, y: 0.82, size: 0.07, color: '#FFFFFF', font: 'sans', bg: false};
                setP(x => ({...x, titles: [...x.titles, t]})); setTitleSel(p.titles.length);
              }} />
              {title && <Btn grow variant="danger" label="Delete title" onPress={() => { setP(x => ({...x, titles: x.titles.filter((_, i) => i !== titleSel)})); setTitleSel(0); }} />}
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap: 6, paddingVertical: 6}}>
              {p.titles.map((t, i) => (
                <Pressable key={t.id} onPress={() => setTitleSel(i)} style={[s.chip, i === titleSel && s.chipOn]}>
                  <Text style={[s.chipText, i === titleSel && {color: '#000'}]} numberOfLines={1}>{t.text || 'Title'} · {fmt(t.startMs)}</Text>
                </Pressable>
              ))}
            </ScrollView>
            {title ? <>
              <TextInput value={title.text} onChangeText={t => setTitle({text: t.slice(0, 120)})} multiline style={s.input} placeholder="Title text"
                placeholderTextColor={theme.textFaint} accessibilityLabel="Title text" />
              <Slider label="Starts" value={title.startMs} min={0} max={Math.max(1000, total)} def={0} format={fmt} gradient={[]}
                onChange={v => setTitle({startMs: Math.round(v), endMs: Math.max(title.endMs, Math.round(v) + 300)})} />
              <Slider label="Ends" value={title.endMs} min={0} max={Math.max(1000, total)} def={3000} format={fmt} gradient={[]}
                onChange={v => setTitle({endMs: Math.max(Math.round(v), title.startMs + 300)})} />
              <Slider label="Size" value={title.size} min={0.03} max={0.2} def={0.07} format={v => `${Math.round(v * 100)}`} gradient={[]} onChange={v => setTitle({size: v})} />
              <Slider label="Across" value={title.x} min={0.05} max={0.95} def={0.5} format={v => `${Math.round(v * 100)}%`} gradient={[]} onChange={v => setTitle({x: v})} />
              <Slider label="Height" value={title.y} min={0.08} max={0.95} def={0.82} format={v => `${Math.round(v * 100)}%`} gradient={[]} onChange={v => setTitle({y: v})} />
              <Segmented value={title.font} onChange={v => setTitle({font: v})} options={[{value: 'sans', label: 'Sans'}, {value: 'serif', label: 'Serif'}, {value: 'mono', label: 'Mono'}]} />
              <View style={[s.row, {marginTop: 8, alignItems: 'center'}]}>
                {COLORS.map(c => (
                  <Pressable key={c} onPress={() => setTitle({color: c})} style={[s.colorDot, {backgroundColor: c}, title.color === c && s.colorDotOn]}
                    accessibilityRole="button" accessibilityLabel={`Colour ${c}`} />
                ))}
                <View style={{flex: 1}} />
                <Btn label="Backing" active={title.bg} onPress={() => setTitle({bg: !title.bg})} />
              </View>
              <Text style={s.hint}>Times are on the whole edit ({fmt(total)}); this clip starts at {fmt(clipStart)}. Use Preview to see titles in place.</Text>
            </> : <Text style={s.hint}>Add a title, caption or credit. It is drawn over the video between its start and end times.</Text>}
          </>}

          {tab === 'audio' && <>
            <Text style={ui.section}>MUSIC</Text>
            {p.music ? <>
              <View style={s.row}><Icon name="file-up" size={16} color={theme.accent} /><Text style={[s.chipText, {flex: 1}]} numberOfLines={1}>{p.music.name}</Text>
                <Btn variant="danger" label="Remove" onPress={() => setP(x => ({...x, music: null}))} /></View>
              <Slider label="Volume" value={p.music.volume} min={0} max={1.5} def={0.6} format={v => `${Math.round(v * 100)}%`} gradient={[]}
                onChange={v => setP(x => (x.music ? {...x, music: {...x.music, volume: v}} : x))} />
              <Slider label="Start at" value={p.music.inMs} min={0} max={180000} def={0} step={500} format={fmt} gradient={[]}
                onChange={v => setP(x => (x.music ? {...x, music: {...x.music, inMs: Math.round(v)}} : x))} />
              <Text style={s.hint}>Music loops if it is shorter than the edit, and is mixed with each clip's own sound.</Text>
            </> : <Btn label="Add music" onPress={pickMusic} />}
            <Text style={[ui.section, {marginTop: 12}]}>VOICEOVER</Text>
            <View style={s.row}>
              <Btn grow variant={recording ? 'danger' : 'secondary'} label={recording ? 'Stop recording' : p.voice ? 'Record again' : 'Record voiceover'} onPress={recordVoice} />
              {p.voice && !recording && <Btn grow variant="danger" label="Remove" onPress={() => setP(x => ({...x, voice: null}))} />}
            </View>
            {p.voice && <>
              <Slider label="Volume" value={p.voice.volume} min={0} max={2} def={1} format={v => `${Math.round(v * 100)}%`} gradient={[]}
                onChange={v => setP(x => (x.voice ? {...x, voice: {...x.voice, volume: v}} : x))} />
              <Slider label="Starts at" value={p.voice.atMs} min={0} max={Math.max(1000, total)} def={0} step={100} format={fmt} gradient={[]}
                onChange={v => setP(x => (x.voice ? {...x, voice: {...x.voice, atMs: Math.round(v)}} : x))} />
            </>}
            <Text style={s.hint}>Records from the microphone while the selected clip plays, so you can talk over it.</Text>
          </>}

          {tab === 'format' && <>
            <Text style={ui.section}>FRAME</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap: 6, paddingVertical: 6}}>
              {ASPECTS.map(a => (
                <Pressable key={a.l} onPress={() => setP(x => ({...x, aspect: a.v}))} style={[s.chip, Math.abs(p.aspect - a.v) < 1e-3 && s.chipOn]}>
                  <Text style={[s.chipText, Math.abs(p.aspect - a.v) < 1e-3 && {color: '#000'}]}>{a.l}</Text>
                </Pressable>
              ))}
            </ScrollView>
            <Text style={s.hint}>Clips of other shapes are filled and centred (cropped) to this frame.</Text>
            <Text style={[ui.section, {marginTop: 10}]}>RESOLUTION</Text>
            <Segmented value={p.height} onChange={v => setP(x => ({...x, height: v}))} options={[{value: 720, label: '720p'}, {value: 1080, label: '1080p'}, {value: 1440, label: '1440p'}, {value: 2160, label: '4K'}]} />
            <Slider label="Bitrate" value={p.bitrateMbps} min={0} max={150} def={0} step={1} format={v => (v < 1 ? 'Auto' : `${Math.round(v)} Mb/s`)} gradient={[]}
              onChange={v => setP(x => ({...x, bitrateMbps: Math.round(v)}))} />
            <View style={[s.row, {marginTop: 6}]}><Btn grow label={p.vcr ? 'Date stamp: on' : 'Date stamp: off'} active={p.vcr} onPress={() => setP(x => ({...x, vcr: !x.vcr}))} /></View>
            <Pressable onPress={() => { setP(EMPTY); setSel(0); }} style={{marginTop: 14}}><Text style={s.link}>Clear this edit</Text></Pressable>
          </>}
        </ScrollView>
      </View>

      <Sheet visible={listOpen} onClose={() => { setListOpen(false); setRenaming(null); }} title="Edit projects" subtitle="Each edit saves automatically." bottomInset={20}>
        <View style={{paddingHorizontal: 18, gap: 8, paddingBottom: 10}}>
          <Btn variant="primary" label="+ New edit" onPress={newEdit} />
          <ScrollView style={{maxHeight: 360}} contentContainerStyle={{gap: 6}}>
            {edits.map(e => (
              <View key={e.id} style={[s.editRow, e.id === currentId && {borderColor: theme.accent}]}>
                {renaming === e.id ? (
                  <TextInput autoFocus defaultValue={e.name} style={[s.input, {flex: 1, marginTop: 0}]} maxLength={40}
                    onSubmitEditing={ev => { saveList(edits.map(x => (x.id === e.id ? {...x, name: ev.nativeEvent.text.trim() || x.name} : x))); setRenaming(null); }}
                    onBlur={() => setRenaming(null)} accessibilityLabel="Edit name" />
                ) : (
                  <Pressable style={{flex: 1}} onPress={() => openEdit(e)} accessibilityRole="button" accessibilityLabel={`Open ${e.name}`}>
                    <Text style={s.clipName} numberOfLines={1}>{e.name}</Text>
                    <Text style={s.clipDur}>{e.project.clips.length} clips · {fmt(e.project.clips.reduce((t, c) => t + clipLen(c), 0))} · {new Date(e.updated).toLocaleDateString()}</Text>
                  </Pressable>
                )}
                <Btn label="Rename" onPress={() => setRenaming(e.id)} />
                <Btn label="Copy" onPress={() => saveList([{id: uid(), name: `${e.name} copy`, updated: Date.now(), project: JSON.parse(JSON.stringify(e.project))}, ...edits])} />
                <Btn variant="danger" label="Delete" onPress={() => deleteEdit(e.id)} />
              </View>
            ))}
          </ScrollView>
        </View>
      </Sheet>
      <Modal visible={!!previewUri} animationType="fade" onRequestClose={() => setPreviewUri(null)}>
        <View style={{flex: 1, backgroundColor: '#000'}}>
          {previewUri && <StudioPreview style={{flex: 1}} source={{uri: previewUri, isVideo: true}} grade="{}" split={-1} showOriginal={false} playing />}
          <View style={s.previewBar}>
            <Text style={[s.sub, {flex: 1}]}>Preview (low resolution) · titles, music and looks included</Text>
            <Btn label="Close" onPress={() => setPreviewUri(null)} />
          </View>
        </View>
      </Modal>
      {toast && <View style={s.toast} pointerEvents="none"><Text style={s.toastText}>{toast}</Text></View>}
    </View>
  );
}

const s = StyleSheet.create({
  top: {flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingTop: 44, paddingBottom: 8},
  title: {color: theme.text, fontSize: 18, fontWeight: '800'},
  sub: {color: theme.textDim, fontSize: 12, fontWeight: '600'},
  exportBtn: {flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: theme.primary, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9},
  exportText: {color: '#000', fontWeight: '800', fontSize: 13},
  emptyBox: {flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10},
  emptyText: {color: theme.textDim, fontSize: 14, fontWeight: '700'},
  progressOverlay: {...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.7)', alignItems: 'center', justifyContent: 'center', gap: 12},
  progressText: {color: theme.text, fontSize: 14, fontWeight: '700'},
  recBadge: {position: 'absolute', top: 10, left: 10, right: 10, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(0,0,0,0.65)', borderRadius: 12, padding: 8},
  recDot: {width: 10, height: 10, borderRadius: 5, backgroundColor: theme.rec},
  recText: {color: '#fff', fontSize: 12, fontWeight: '700'},
  transport: {flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, height: 44, backgroundColor: theme.surface},
  playBtn: {width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.surface3},
  time: {color: theme.textDim, fontSize: 11.5, fontWeight: '700', fontVariant: ['tabular-nums'], width: 46, textAlign: 'center'},
  strip: {gap: 6, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: theme.surface},
  clipCard: {height: 58, borderRadius: 10, padding: 8, backgroundColor: theme.surface2, borderWidth: 1.5, borderColor: 'transparent', justifyContent: 'space-between'},
  clipCardOn: {borderColor: theme.accent},
  addCard: {width: 64, alignItems: 'center', justifyContent: 'center', borderStyle: 'dashed', borderColor: theme.lineStrong},
  clipName: {color: theme.text, fontSize: 11.5, fontWeight: '700'},
  clipDur: {color: theme.textDim, fontSize: 10.5, fontWeight: '600', fontVariant: ['tabular-nums']},
  panel: {backgroundColor: theme.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.lineStrong},
  hint: {color: theme.textDim, fontSize: 12, lineHeight: 17, marginTop: 6},
  row: {flexDirection: 'row', gap: 6, marginTop: 6},
  chip: {paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, backgroundColor: theme.surface2, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.lineStrong, maxWidth: 200},
  chipOn: {backgroundColor: theme.accent, borderColor: theme.accent},
  chipText: {color: theme.text, fontSize: 12, fontWeight: '700'},
  input: {backgroundColor: theme.surface2, color: theme.text, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, marginTop: 4, minHeight: 44,
    borderWidth: StyleSheet.hairlineWidth, borderColor: theme.lineStrong},
  colorDot: {width: 26, height: 26, borderRadius: 13, borderWidth: 1, borderColor: theme.lineStrong},
  colorDotOn: {borderWidth: 3, borderColor: theme.accent},
  link: {color: theme.accent, fontSize: 13, fontWeight: '700'},
  editRow: {flexDirection: 'row', alignItems: 'center', gap: 6, padding: 10, borderRadius: 12, backgroundColor: theme.surface2, borderWidth: 1, borderColor: 'transparent'},
  previewBar: {flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, paddingBottom: 28, backgroundColor: theme.surface},
  toast: {position: 'absolute', bottom: 330, alignSelf: 'center', backgroundColor: 'rgba(20,20,22,0.95)', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 18},
  toastText: {color: theme.text, fontSize: 13, fontWeight: '700'},
});
