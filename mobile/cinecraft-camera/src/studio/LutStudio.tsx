import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  View, Text, StyleSheet, Modal, Pressable, ScrollView, FlatList, Image, ActivityIndicator, TextInput,
  DeviceEventEmitter, useWindowDimensions, Animated, PanResponder, BackHandler,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {launchImageLibrary} from 'react-native-image-picker';
import DocumentPicker from 'react-native-document-picker';
import {CameraAPI, type CapturedMedia} from '../native/CameraNative';
import {theme} from '../theme';
import {Btn, CloseButton, Segmented, Sheet, ui} from '../components/ui';
import {captureMeta, logProfileFor} from '../camera/mediaMeta';
import {ratioLabel} from '../camera/aspectRatio';
import {CINEMA_LOG_PROFILES} from '../camera/logProfiles';
import {TimelineEditor} from './TimelineEditor';
import {HdrImage, Studio, StudioPreview, type LibraryLut, type MediaProbe, type ThumbVariant} from './StudioNative';
import {sampleImageUri, usePreviews} from './samplePreviews';
import {
  BUILTIN_LOOKS, canSwitchOff, COMP_LABEL, DEFAULT_GRADE, effectiveGrade, FILM_PRESETS, withLook, HSL_BANDS, INPUTS, MAX_MASKS, TOOL_GROUPS, cloneGrade, gradeJson, lutPayload,
  newComp, newImageComp, newMask, normalizeGrade, resetTool, TOOL_INFO, type CompKind, type CompMode, type Grade, type LutRef, type Mask, type MaskComp, type ToolId,
} from './gradeModel';
import {BrushPainter, ColorWheel, CompHandles, CurveEditor, Histogram, Slider} from './controls';
import {Icon, type IconName} from '../components/Icon';
import {FilmBuilderPanel, RangesPanel, WheelNumbers} from './MorePanels';
import {ConfirmBtn, IconBtn, Toast, TOP_INSET, usePanelHeight, useToast} from './studioUi';
import {
  addCurvePoint, compArea, cropFor, CropPanel, CurveHandles, Guides, LevelDrawer, HistorySheet, LogWheelsPanel, PrintPanel, RemapPanel, RetroPanel, ScopeBox, SkinPanel,
  StabPanel, TonePanel, VcrOverlay, ZonesPanel, type Guide, type ScopeMode,
} from './ExtraPanels';

const PROJECTS_KEY = 'cinecraft.studio.projects.v1';
const LOOKS_KEY = 'cinecraft.studio.looks.v1';
const GROUPS_KEY = 'cinecraft.studio.groups.v1';
const EXPORT_KEY = 'cinecraft.studio.export.v1';
type SavedLook = {id: string; name: string; grade: Grade};
/** Batch group: several photos / videos that share one look. Editing the group re-grades every member. */
type GradeGroup = {id: string; name: string; uris: string[]; grade: Grade};
/** `start`: open with this grade (trying a look on the sample photo) instead of the saved one. */
type Media = {uri: string; isVideo: boolean; name: string; start?: Grade};

const fmtTime = (ms: number) => { const t = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
/** Tracked mask offset at `ms` ([ms, dx, dy, …], fractions of the frame), linearly interpolated like the renderer. */
function trackOffset(t: number[] | undefined, ms: number): [number, number] | null {
  if (!t || t.length < 3) return null;
  const n = Math.floor(t.length / 3);
  if (ms <= t[0]) return [t[1], t[2]];
  for (let i = 1; i < n; i++) {
    if (ms <= t[i * 3]) {
      const t0 = t[i * 3 - 3], t1 = t[i * 3], k = t1 > t0 ? (ms - t0) / (t1 - t0) : 0;
      return [t[i * 3 - 2] + (t[i * 3 + 1] - t[i * 3 - 2]) * k, t[i * 3 - 1] + (t[i * 3 + 2] - t[i * 3 - 1]) * k];
    }
  }
  return [t[n * 3 - 2], t[n * 3 - 1]];
}
const ev = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(2)}`;

/* ─────────────────────────── Studio root ─────────────────────────── */

export function LutStudio({visible, onClose, initial}: {visible: boolean; onClose: () => void; initial?: CapturedMedia | null}) {
  const [media, setMedia] = useState<Media | null>(null);
  const [projects, setProjects] = useState<Record<string, Grade>>({});
  const [looks, setLooks] = useState<SavedLook[]>([]);
  const [library, setLibrary] = useState<LibraryLut[]>([]);
  const [groups, setGroups] = useState<GradeGroup[]>([]);
  const [editGroup, setEditGroup] = useState<string | null>(null);
  const [timeline, setTimeline] = useState(false);

  const reloadLibrary = useCallback(() => { Studio.lutList().then(setLibrary).catch(() => {}); }, []);
  useEffect(() => {
    if (!visible) return;
    reloadLibrary();
    AsyncStorage.getItem(PROJECTS_KEY).then(v => {
      if (!v) return;
      const raw = JSON.parse(v) as Record<string, unknown>;
      setProjects(Object.fromEntries(Object.entries(raw).map(([k, g]) => [k, normalizeGrade(g)])));
    }).catch(() => {});
    AsyncStorage.getItem(LOOKS_KEY).then(v => v && setLooks((JSON.parse(v) as SavedLook[]).map(l => ({...l, grade: normalizeGrade(l.grade)})))).catch(() => {});
    AsyncStorage.getItem(GROUPS_KEY).then(v => v && setGroups((JSON.parse(v) as GradeGroup[]).map(x => ({...x, grade: normalizeGrade(x.grade)})))).catch(() => {});
  }, [visible, reloadLibrary]);
  useEffect(() => { if (visible && initial) setMedia({uri: initial.uri, isVideo: initial.isVideo, name: initial.name}); }, [visible, initial]);
  useEffect(() => { if (!visible) { setMedia(null); setEditGroup(null); setTimeline(false); } }, [visible]);

  const saveProject = useCallback((uri: string, g: Grade) => {
    setProjects(prev => {
      const next = {...prev, [uri]: g};
      AsyncStorage.setItem(PROJECTS_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);
  const saveLooks = useCallback((l: SavedLook[]) => { setLooks(l); AsyncStorage.setItem(LOOKS_KEY, JSON.stringify(l)).catch(() => {}); }, []);
  const saveGroups = useCallback((fn: (g: GradeGroup[]) => GradeGroup[]) => {
    setGroups(prev => { const next = fn(prev); AsyncStorage.setItem(GROUPS_KEY, JSON.stringify(next)).catch(() => {}); return next; });
  }, []);
  /** Saves a group's look and copies it onto every member (each keeps its own input transform). */
  const saveGroupGrade = useCallback((id: string, g: Grade) => {
    const grp = groups.find(x => x.id === id);
    if (!grp) return;
    saveGroups(gs => gs.map(x => (x.id === id ? {...x, grade: g} : x)));
    setProjects(prev => {
      const next = {...prev};
      for (const u of grp.uris) next[u] = {...cloneGrade(g), input: prev[u]?.input ?? g.input};
      AsyncStorage.setItem(PROJECTS_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, [groups, saveGroups]);
  const group = groups.find(x => x.id === editGroup) ?? null;

  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent
      onRequestClose={() => (timeline ? setTimeline(false) : media ? setMedia(null) : onClose())}>
      <View style={st.root}>
        {timeline ? (
          <TimelineEditor onClose={() => setTimeline(false)} looks={looks} projects={projects} />
        ) : media ? (
          <Editor key={group ? `g:${group.id}` : media.uri} media={media} initialGrade={group ? group.grade : media.start ?? projects[media.uri]}
            library={library} looks={looks} groupLabel={group ? `${group.name} · ${group.uris.length}` : undefined}
            onLibraryChanged={reloadLibrary} onLooksChanged={saveLooks}
            onSave={g => (group ? saveGroupGrade(group.id, g) : saveProject(media.uri, g))}
            onBack={() => { setMedia(null); setEditGroup(null); }} />
        ) : (
          <Home onClose={onClose} onOpen={m => { setEditGroup(null); setMedia(m); }} projects={projects} library={library} looks={looks}
            onLibraryChanged={reloadLibrary} onLooksChanged={saveLooks} groups={groups} saveGroups={saveGroups}
            onOpenGroup={(gr, m) => { setEditGroup(gr.id); setMedia(m); }} onTimeline={() => setTimeline(true)} />
        )}
      </View>
    </Modal>
  );
}

/* ─────────────────────────── Home: projects + LUT library ─────────────────────────── */

function Home({onClose, onOpen, projects, library, looks, onLibraryChanged, onLooksChanged, groups, saveGroups, onOpenGroup, onTimeline}: {
  onTimeline: () => void;
  onClose: () => void; onOpen: (m: Media) => void; projects: Record<string, Grade>; library: LibraryLut[]; looks: SavedLook[];
  onLibraryChanged: () => void; onLooksChanged: (l: SavedLook[]) => void;
  groups: GradeGroup[]; saveGroups: (fn: (g: GradeGroup[]) => GradeGroup[]) => void; onOpenGroup: (g: GradeGroup, m: Media) => void;
}) {
  const {width} = useWindowDimensions();
  const [tab, setTab] = useState<'projects' | 'luts'>('projects');
  const [items, setItems] = useState<CapturedMedia[] | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [batchOpen, setBatchOpen] = useState(false);
  const [toast, flash] = useToast();
  const [confirmDel, setConfirmDel] = useState<LibraryLut | null>(null);
  const [groupSheet, setGroupSheet] = useState<GradeGroup | null>(null);
  // LUT library previews: every LUT, saved look, built-in look and film preset on the sample photo.
  const libVariants = useMemo<ThumbVariant[]>(() => [
    ...library.map(l => ({key: `f:${l.id}`, lut: JSON.stringify({kind: 'file', id: l.id, intensity: 1})})),
    ...looks.map(l => ({key: `l:${l.id}`, grade: gradeJson({...cloneGrade(l.grade), input: 'none'})})),
    ...BUILTIN_LOOKS.map(b => ({key: `b:${b.id}`, lut: JSON.stringify(lutPayload({kind: 'builtin', id: b.id, name: b.name, intensity: 1}))})),
    ...FILM_PRESETS.map(p => ({key: `p:${p.id}`, grade: gradeJson(p.apply(cloneGrade(DEFAULT_GRADE)))})),
  ], [library, looks]);
  const libThumbs = usePreviews(libVariants, `lib:${library.map(l => l.id).join(',')}|${looks.map(l => l.id).join(',')}`, {enabled: tab === 'luts'});
  /** Opens the sample photo, with `start` already applied when a look was tapped. */
  const trySample = useCallback((start?: Grade) => {
    sampleImageUri().then(uri => (uri ? onOpen({uri, isVideo: false, name: 'Sample photo', start}) : flash('The sample photo is not available')));
  }, [onOpen, flash]);
  const [batchItems, setBatchItems] = useState<CapturedMedia[] | null>(null);

  useEffect(() => { CameraAPI.listCapturedMedia().then(setItems).catch(() => setItems([])); }, []);

  const [fullEditor, setFullEditor] = useState(false);
  useEffect(() => { Studio.fullEditorAvailable().then(setFullEditor).catch(() => {}); }, []);
  const openFullEditor = () => { Studio.openFullEditor().catch(e => flash(e?.message ?? 'The full editor did not open')); };

  const openFromPhone = async () => {
    const r = await launchImageLibrary({mediaType: 'mixed', selectionLimit: 1, includeExtra: false}).catch(() => null);
    const a = r?.assets?.[0];
    if (a?.uri) onOpen({uri: a.uri, isVideo: (a.type ?? '').startsWith('video'), name: a.fileName ?? 'Imported'});
  };

  const importLut = async (kind: 'cube' | 'hald') => {
    try {
      let uri: string | undefined; let name: string | null = null;
      if (kind === 'hald') {
        const r = await launchImageLibrary({mediaType: 'photo', selectionLimit: 1});
        uri = r.assets?.[0]?.uri; name = r.assets?.[0]?.fileName ?? 'HaldCLUT.png';
      } else {
        const f = await DocumentPicker.pickSingle({type: [DocumentPicker.types.allFiles], copyTo: 'cachesDirectory'});
        uri = f.fileCopyUri ?? f.uri; name = f.name ?? 'LUT.cube';
      }
      if (!uri) return;
      const e = await Studio.lutImport(uri, name);
      onLibraryChanged();
      flash(`Imported ${e.name} (${e.size}³)`);
    } catch (e: any) {
      if (DocumentPicker.isCancel?.(e)) return;
      flash(e?.message ?? 'Import failed');
    }
  };

  const backup = () => {
    Studio.backupExport({looks, groups})
      .then(p => flash(`Backup saved to ${p}`))
      .catch(e => flash(e?.message ?? 'Backup failed'));
  };
  const restore = async () => {
    try {
      const f = await DocumentPicker.pickSingle({type: [DocumentPicker.types.allFiles], copyTo: 'cachesDirectory'});
      const r = await Studio.backupImport(f.fileCopyUri ?? f.uri);
      const app = JSON.parse(r.app) as {looks?: SavedLook[]; groups?: GradeGroup[]};
      const ids = JSON.parse(r.lutIds) as Record<string, string>;
      // LUTs get new ids on this phone: point the restored looks at them
      const fix = (g: any): Grade => {
        const n = normalizeGrade(g);
        const lut = n.lut?.kind === 'file' && ids[n.lut.id] ? {...n.lut, id: ids[n.lut.id]} : n.lut;
        const lut2 = n.lut2 && ids[n.lut2.id] ? {...n.lut2, id: ids[n.lut2.id]} : n.lut2;
        return {...n, lut, lut2};
      };
      const have = new Set(looks.map(l => l.id));
      const newLooks = (app.looks ?? []).filter(l => l && !have.has(l.id)).map(l => ({...l, grade: fix(l.grade)}));
      const haveG = new Set(groups.map(g => g.id));
      const newGroups = (app.groups ?? []).filter(g => g && !haveG.has(g.id)).map(g => ({...g, grade: fix(g.grade)}));
      if (newLooks.length) onLooksChanged([...looks, ...newLooks]);
      if (newGroups.length) saveGroups(gs => [...gs, ...newGroups]);
      onLibraryChanged();
      flash(`Restored ${Object.keys(ids).length} LUTs, ${newLooks.length} looks, ${newGroups.length} groups`);
    } catch (e: any) {
      if (DocumentPicker.isCancel?.(e)) return;
      flash(e?.message ?? 'Restore failed');
    }
  };

  const makeGroup = () => {
    const uris = selected;
    const lead = projects[uris[0]];
    const n = groups.length + 1;
    saveGroups(gs => [...gs, {id: `grp_${Date.now().toString(36)}`, name: `Group ${n}`, uris, grade: lead ? cloneGrade(lead) : cloneGrade(DEFAULT_GRADE)}]);
    setSelected([]);
    flash(`Group ${n} · ${uris.length} items share one look`);
  };
  const groupMembers = (g: GradeGroup) => (items ?? []).filter(i => g.uris.includes(i.uri));
  const openGroup = (g: GradeGroup) => {
    const first = groupMembers(g)[0];
    if (!first) { flash('None of this group\'s files are on the phone any more'); return; }
    onOpenGroup(g, {uri: first.uri, isVideo: first.isVideo, name: first.name});
  };

  const tile = Math.floor((width - 24) / 3);
  return (
    <View style={{flex: 1}}>
      <View style={st.header}>
        <CloseButton onPress={onClose} />
        <View style={{flex: 1}}>
          <Text style={st.title}>LUT Studio</Text>
          <Text style={st.subtitle} numberOfLines={1}>Grade photos & videos</Text>
        </View>
      </View>
      <View style={st.startRow}>
        <StartCard icon="images" title="Grade" note="Open a photo or video" primary onPress={openFromPhone} />
        <StartCard icon="clapperboard" title="Edit video" note="Clips, titles, music" onPress={onTimeline} />
      </View>
      {fullEditor && (
        <Pressable onPress={openFullEditor} accessibilityRole="button" accessibilityLabel="Full editor: layers, effects, transitions, captions"
          style={({pressed}) => [st.fullEditor, pressed && {opacity: 0.8}]}>
          <Icon name="layers" size={22} color={theme.accent} stroke={2.1} />
          <View style={{flex: 1}}>
            <Text style={st.fullEditorTitle}>Full editor</Text>
            <Text style={st.startNote} numberOfLines={1}>Layers, effects, transitions, captions</Text>
          </View>
          <Icon name="chevron-right" size={18} color={theme.textDim} />
        </Pressable>
      )}
      <View style={{paddingHorizontal: 12, paddingBottom: 8, flexDirection: 'row'}}>
        <Segmented grow value={tab} onChange={setTab} options={[{value: 'projects', label: 'Projects'}, {value: 'luts', label: `LUTs  ${library.length}`}]} />
      </View>

      {tab === 'projects' ? (
        items === null ? <ActivityIndicator color={theme.primary} style={{marginTop: 40}} /> : (
          <FlatList data={items} numColumns={3} keyExtractor={m => m.uri} contentContainerStyle={{paddingHorizontal: 12, paddingBottom: 110}}
            ListHeaderComponent={<View>
              {groups.length > 0 && <>
                <Text style={ui.section}>GROUPS</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap: 8, paddingVertical: 8}}>
                  {groups.map(g => (
                    <Pressable key={g.id} onPress={() => setGroupSheet(g)} style={st.groupChip} accessibilityRole="button"
                      accessibilityLabel={`${g.name}, ${g.uris.length} items`}>
                      <Icon name="layers" size={14} color={theme.accent} />
                      <Text style={st.groupChipText}>{g.name}</Text>
                      <Text style={st.groupChipCount}>{groupMembers(g).length}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
              </>}
              {items.length > 0 && <Text style={st.hint}>Tap to grade · long-press to select several for a group or batch export</Text>}
            </View>}
            ListEmptyComponent={<View style={st.emptyBox}>
              <View style={st.emptyIcon}><Icon name="film" size={26} color={theme.accent} /></View>
              <Text style={st.emptyTitle}>Your captures show up here</Text>
              <Text style={st.emptyText}>Shoot something with the camera, open a file from your phone, or explore the tools on a sample photo.</Text>
              <Btn label="Try the sample photo" onPress={() => trySample()} />
            </View>}
            renderItem={({item}) => {
              const sel = selected.includes(item.uri);
              return (
                <Pressable style={{width: tile, height: tile, padding: 2}} delayLongPress={300}
                  onPress={() => (selected.length ? setSelected(s => (sel ? s.filter(x => x !== item.uri) : [...s, item.uri]))
                    : onOpen({uri: item.uri, isVideo: item.isVideo, name: item.name}))}
                  onLongPress={() => setSelected(s => (sel ? s : [...s, item.uri]))}
                  accessibilityRole="button" accessibilityState={{selected: sel}}
                  accessibilityLabel={`${item.isVideo ? 'Video' : 'Photo'} ${item.name}${projects[item.uri] ? ', graded' : ''}`}>
                  <ProjectThumb item={item} edited={!!projects[item.uri]} selected={sel} />
                </Pressable>
              );
            }} />
        )
      ) : (
        <ScrollView contentContainerStyle={{paddingHorizontal: 14, paddingBottom: 60, gap: 10}}>
          <View style={{flexDirection: 'row', gap: 8}}>
            <Btn grow variant="primary" label="Import .cube / DCTL" onPress={() => importLut('cube')} />
            <Btn grow label="Import HaldCLUT" onPress={() => importLut('hald')} />
          </View>
          <Text style={st.hint}>.cube (3D or 1D, any size up to 129), HaldCLUT images and colour DCTLs (DaVinci Resolve scripts; their slider defaults are used and they are baked to a 33³ LUT). Stored privately in the app.</Text>
          <Text style={[ui.section, {marginTop: 6}]}>MY LUTS</Text>
          {library.length === 0 && <Text style={st.emptySmall}>No LUTs imported yet.</Text>}
          {library.map(l => (
            <View key={l.id} style={st.lutRow}>
              <View style={st.lutThumb}>{libThumbs[`f:${l.id}`] && <Image source={{uri: libThumbs[`f:${l.id}`]}} style={StyleSheet.absoluteFill} fadeDuration={0} />}</View>
              <View style={st.lutBadge}><Text style={st.lutBadgeText}>{l.source === 'hald' ? 'HALD' : l.source === 'studio' ? 'LOOK' : l.source === 'dctl' ? 'DCTL' : 'CUBE'}</Text></View>
              <View style={{flex: 1}}>
                <Text style={st.lutName} numberOfLines={1}>{l.name}</Text>
                <Text style={st.lutMeta}>{l.size}×{l.size}×{l.size}</Text>
              </View>
              <Btn label="Try" onPress={() => trySample({...cloneGrade(DEFAULT_GRADE), lut: {kind: 'file', id: l.id, name: l.name, intensity: 1}})} />
              <IconBtn icon="trash-2" label={`Delete ${l.name}`} onPress={() => setConfirmDel(l)} />
            </View>
          ))}
          <Text style={[ui.section, {marginTop: 10}]}>MY LOOKS</Text>
          {looks.length === 0 && <Text style={st.emptySmall}>Save a grade as a look from the editor (Effects, My looks).</Text>}
          {looks.map(l => (
            <View key={l.id} style={st.lutRow}>
              <View style={st.lutThumb}>{libThumbs[`l:${l.id}`] && <Image source={{uri: libThumbs[`l:${l.id}`]}} style={StyleSheet.absoluteFill} fadeDuration={0} />}</View>
              <View style={[st.lutBadge, {backgroundColor: theme.accent + '30'}]}><Text style={[st.lutBadgeText, {color: theme.accent}]}>LOOK</Text></View>
              <Text style={[st.lutName, {flex: 1}]} numberOfLines={1}>{l.name}</Text>
              <Btn label=".cube" onPress={() => Studio.exportCube(gradeJson(l.grade), l.name).then(p => flash(`Saved to ${p}`)).catch(e => flash(e?.message ?? 'Failed'))} />
              <ConfirmBtn label="Delete" onConfirm={() => { onLooksChanged(looks.filter(x => x.id !== l.id)); flash(`Deleted ${l.name}`); }} />
            </View>
          ))}
          <Text style={[ui.section, {marginTop: 10}]}>BACKUP</Text>
          <View style={{flexDirection: 'row', gap: 8}}>
            <Btn grow label="Back up looks & LUTs" onPress={backup} />
            <Btn grow label="Restore backup" onPress={restore} />
          </View>
          <Text style={st.hint}>One file in Download/CineCraft with your looks, groups and every LUT (as .cube). Restore it on this or another phone; nothing is overwritten.</Text>
          <Text style={[ui.section, {marginTop: 10}]}>BUILT-IN</Text>
          <Text style={st.emptySmall}>{BUILTIN_LOOKS.length} looks, {FILM_PRESETS.length} film presets and {INPUTS.length - 1} LOG → Rec.709 transforms are built in. Shown on a sample photo; tap one to try it.</Text>
          <View style={st.presetGrid}>
            {BUILTIN_LOOKS.map(b => (
              <Pressable key={b.id} style={st.sampleCard} onPress={() => trySample({...cloneGrade(DEFAULT_GRADE), lut: {kind: 'builtin', id: b.id, name: b.name, intensity: 1}})} accessibilityRole="button" accessibilityLabel={`${b.name}: try on the sample photo`}>
                <View style={st.presetImg}>{libThumbs[`b:${b.id}`] ? <Image source={{uri: libThumbs[`b:${b.id}`]}} style={StyleSheet.absoluteFill} fadeDuration={0} /> : <ActivityIndicator color={theme.textFaint} />}</View>
                <Text style={st.presetName} numberOfLines={1}>{b.name}</Text>
              </Pressable>
            ))}
            {FILM_PRESETS.map(p => (
              <Pressable key={p.id} style={st.sampleCard} onPress={() => trySample({...cloneGrade(DEFAULT_GRADE), look: {id: p.id, amount: 1}})} accessibilityRole="button" accessibilityLabel={`${p.name}: try on the sample photo`}>
                <View style={st.presetImg}>{libThumbs[`p:${p.id}`] ? <Image source={{uri: libThumbs[`p:${p.id}`]}} style={StyleSheet.absoluteFill} fadeDuration={0} /> : <ActivityIndicator color={theme.textFaint} />}</View>
                <Text style={st.presetName} numberOfLines={1}>{p.name}</Text>
              </Pressable>
            ))}
          </View>
          <Btn label="Open the sample photo ungraded" onPress={() => trySample()} />
        </ScrollView>
      )}

      {selected.length > 0 && (
        <View style={st.batchBar}>
          <Text style={st.batchText}>{selected.length} selected</Text>
          <Btn label="Clear" onPress={() => setSelected([])} />
          {selected.length > 1 && <Btn label="Group" onPress={makeGroup} />}
          <Btn variant="primary" label="Export" onPress={() => { setBatchItems(null); setBatchOpen(true); }} />
        </View>
      )}
      <Sheet visible={!!groupSheet} onClose={() => setGroupSheet(null)} bottomInset={20} title={groupSheet?.name ?? ''}
        subtitle={groupSheet ? `${groupMembers(groupSheet).length} photos / videos share one look. Editing it re-grades all of them.` : undefined}>
        {groupSheet && (
          <View style={{gap: 8, paddingBottom: 6}}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap: 6}}>
              {groupMembers(groupSheet).map(m => <View key={m.uri} style={{width: 64, height: 64}}><ProjectThumb item={m} edited={false} selected={false} /></View>)}
            </ScrollView>
            <Btn variant="primary" label="Edit the group's look" onPress={() => { const g = groupSheet; setGroupSheet(null); openGroup(g); }} />
            <Btn label="Export all" onPress={() => { setBatchItems(groupMembers(groupSheet)); setGroupSheet(null); setBatchOpen(true); }} />
            <Btn label="Add selected items" disabled={!selected.length} onPress={() => {
              const id = groupSheet.id;
              saveGroups(gs => gs.map(x => (x.id === id ? {...x, uris: [...new Set([...x.uris, ...selected])]} : x)));
              setSelected([]); setGroupSheet(null); flash('Added to group');
            }} />
            <ConfirmBtn label="Ungroup" onConfirm={() => { const id = groupSheet.id; saveGroups(gs => gs.filter(x => x.id !== id)); setGroupSheet(null); flash('Group removed · each item keeps its grade'); }} />
          </View>
        )}
      </Sheet>
      <BatchSheet visible={batchOpen} onClose={() => setBatchOpen(false)} items={batchItems ?? (items ?? []).filter(i => selected.includes(i.uri))}
        library={library} looks={looks} projects={projects} onDone={msg => { setBatchOpen(false); setSelected([]); flash(msg); CameraAPI.listCapturedMedia().then(setItems).catch(() => {}); }} />
      <Sheet visible={!!confirmDel} onClose={() => setConfirmDel(null)} bottomInset={20} title={`Delete ${confirmDel?.name ?? ''}?`}
        subtitle="Removes this LUT from the app. Grades that use it will show without it.">
        <View style={st.actions}>
          <Btn grow label="Cancel" onPress={() => setConfirmDel(null)} />
          <Btn grow variant="danger" label="Delete" onPress={() => { if (confirmDel) Studio.lutDelete(confirmDel.id).then(onLibraryChanged); setConfirmDel(null); }} />
        </View>
      </Sheet>
      <Toast message={toast} />
    </View>
  );
}

/** Big start action on the studio home screen. */
function StartCard({icon, title, note, primary, onPress}: {icon: IconName; title: string; note: string; primary?: boolean; onPress: () => void}) {
  const fg = primary ? theme.onAccent : theme.text;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${title}: ${note}`}
      style={({pressed}) => [st.startCard, primary && {backgroundColor: theme.accent}, pressed && {opacity: 0.8}]}>
      <Icon name={icon} size={22} color={primary ? fg : theme.accent} stroke={2.1} />
      <Text style={[st.startTitle, {color: fg}]} numberOfLines={1}>{title}</Text>
      <Text style={[st.startNote, primary && {color: fg, opacity: 0.75}]} numberOfLines={1}>{note}</Text>
    </Pressable>
  );
}

const ProjectThumb = React.memo(function ProjectThumb({item, edited, selected}: {item: CapturedMedia; edited: boolean; selected: boolean}) {
  const [thumb, setThumb] = useState<string | null>(item.isVideo ? null : item.uri);
  useEffect(() => {
    if (!item.isVideo) return;
    let alive = true;
    CameraAPI.getVideoThumbnail(item.uri).then(t => alive && setThumb(t.uri ?? null)).catch(() => {});
    return () => { alive = false; };
  }, [item]);
  return (
    <View style={[st.thumb, selected && {borderColor: theme.primary, borderWidth: 2}]}>
      {thumb ? <Image source={{uri: thumb}} style={StyleSheet.absoluteFill} resizeMode="cover" resizeMethod="resize" /> : <ActivityIndicator color={theme.textFaint} />}
      {item.isVideo && <View style={st.badge}><Text style={st.badgeText}>{item.durationMs ? fmtTime(item.durationMs) : 'VIDEO'}</Text></View>}
      {edited && <View style={[st.badge, {left: undefined, right: 4, backgroundColor: theme.accent}]}><Text style={[st.badgeText, {color: theme.onAccent}]}>GRADED</Text></View>}
    </View>
  );
});

/* ─────────────────────────── Batch export ─────────────────────────── */

function BatchSheet({visible, onClose, items, library, looks, projects, onDone}: {
  visible: boolean; onClose: () => void; items: CapturedMedia[]; library: LibraryLut[]; looks: SavedLook[];
  projects: Record<string, Grade>; onDone: (msg: string) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const cancelled = useRef(false);
  const run = async (label: string, gradeFor: (m: CapturedMedia) => Promise<Grade>) => {
    cancelled.current = false;
    let ok = 0; let failed = 0;
    for (let i = 0; i < items.length; i++) {
      if (cancelled.current) break;
      const m = items[i];
      setBusy(`Exporting ${i + 1} of ${items.length}…`);
      try {
        const g = await gradeFor(m);
        await Studio.exportMedia({uri: m.uri, isVideo: m.isVideo, name: m.name, label, grade: gradeJson(g), bitrateScale: 1});
        ok++;
      } catch { if (!cancelled.current) failed++; }
    }
    setBusy(null);
    onDone(`Exported ${ok} of ${items.length}${failed ? ` · ${failed} could not be exported` : cancelled.current ? ' · stopped' : ''}`);
  };
  // LOG clips shot in this app get their own input transform automatically.
  const withAutoInput = async (m: CapturedMedia, g: Grade): Promise<Grade> => {
    const p = await logProfileFor(m.uri);
    const prof = p ? CINEMA_LOG_PROFILES.find(x => x.id === p) : null;
    return prof && g.input === 'standard' ? {...g, input: `app:${prof.nativeParams.logProfile}`} : g;
  };
  return (
    <Sheet visible={visible} onClose={() => { cancelled.current = true; onClose(); }} bottomInset={20}
      title={`Batch export ${items.length} item${items.length === 1 ? '' : 's'}`} subtitle="Each one is saved as a new copy; originals stay untouched.">
      {busy ? (
        <View style={{gap: 12, paddingVertical: 10}}>
          <ActivityIndicator color={theme.primary} />
          <Text style={st.hint}>{busy}</Text>
          <Btn label="Stop after this one" onPress={() => { cancelled.current = true; Studio.cancelExport().catch(() => {}); }} />
        </View>
      ) : (
        <ScrollView style={{maxHeight: 420}} contentContainerStyle={{gap: 8}}>
          <Btn variant="primary" label="Each with its own saved grade" onPress={() => run('Studio', async m => projects[m.uri] ?? withAutoInput(m, DEFAULT_GRADE))} />
          {looks.length > 0 && <Text style={[ui.section, {marginTop: 6}]}>APPLY A SAVED LOOK</Text>}
          {looks.map(l => <Btn key={l.id} label={l.name} onPress={() => run(l.name, m => withAutoInput(m, l.grade))} />)}
          {library.length > 0 && <Text style={[ui.section, {marginTop: 6}]}>APPLY A LUT</Text>}
          {library.map(l => <Btn key={l.id} label={l.name} onPress={() => run(l.name, m => withAutoInput(m, {...cloneGrade(DEFAULT_GRADE), lut: {kind: 'file', id: l.id, name: l.name, intensity: 1}}))} />)}
        </ScrollView>
      )}
    </Sheet>
  );
}

/* ─────────────────────────── Editor ─────────────────────────── */

function Editor({media, initialGrade, library, looks, onLibraryChanged, onLooksChanged, onSave, onBack, groupLabel}: {
  media: Media; initialGrade?: Grade; library: LibraryLut[]; looks: SavedLook[]; groupLabel?: string;
  onLibraryChanged: () => void; onLooksChanged: (l: SavedLook[]) => void; onSave: (g: Grade) => void; onBack: () => void;
}) {
  const {width} = useWindowDimensions();
  const [grade, setGrade] = useState<Grade>(() => normalizeGrade(initialGrade ? cloneGrade(initialGrade) : DEFAULT_GRADE));
  const committed = useRef<Grade>(grade);
  const [past, setPast] = useState<Grade[]>([]);
  const [future, setFuture] = useState<Grade[]>([]);
  const [group, setGroup] = useState('color');
  const [tool, setTool] = useState<ToolId>('light');
  /** The tool last used in each group, so switching groups brings you back to it. */
  const lastTool = useRef<Record<string, ToolId>>({});
  useEffect(() => { lastTool.current[group] = tool; }, [group, tool]);
  const [infoOpen, setInfoOpen] = useState(false);
  const [split, setSplit] = useState(-1);
  const [holdOriginal, setHoldOriginal] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [pos, setPos] = useState({positionMs: 0, durationMs: 0});
  const [seek, setSeek] = useState<{ms: number; n: number} | null>(null);
  const [scopes, setScopes] = useState(false);
  const [scope, setScope] = useState<{r: number[]; g: number[]; b: number[]; l: number[]; image?: string} | null>(null);
  const [scopeMode, setScopeMode] = useState<ScopeMode>('hist');
  const [viewMode, setViewMode] = useState(0);
  const [historyOpen, setHistoryOpen] = useState(false);
  /** Fullscreen editing: hides the tool panel so the picture fills the screen (tools keep their state). */
  const [full, setFull] = useState(false);
  const [contentAspect, setContentAspect] = useState(16 / 9);
  const [box, setBox] = useState({w: width, h: 300});
  const [maskSel, setMaskSel] = useState(0);
  const [showMask, setShowMask] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [hdrOpen, setHdrOpen] = useState(false);
  const [toast, flash] = useToast();

  // LOG clips recorded in this app: preselect their input transform on first open.
  useEffect(() => {
    if (initialGrade) return;
    logProfileFor(media.uri).then(p => {
      const prof = p ? CINEMA_LOG_PROFILES.find(x => x.id === p) : null;
      if (prof) {
        const g = {...committed.current, input: `app:${prof.nativeParams.logProfile}`};
        committed.current = g; gradeRef.current = g; setGrade(g);
        flash(`Shot in ${prof.name}: converting to Rec.709`);
      }
    }).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media.uri]);

  // Shot with a frame ratio in the camera: open cropped to it (once the picture's own shape is known).
  // The whole frame is still there; Crop changes or removes it.
  const pendingRatio = useRef<number | null>(null);
  const [aspectKnown, setAspectKnown] = useState(false);
  useEffect(() => {
    if (initialGrade) return;
    captureMeta(media.uri).then(m => { if (m.ratio) pendingRatio.current = m.ratio; setRatioCheck(n => n + 1); }).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media.uri]);
  const [ratioCheck, setRatioCheck] = useState(0);
  useEffect(() => {
    const r = pendingRatio.current;
    if (!r || !aspectKnown) return;
    pendingRatio.current = null;
    const g0 = committed.current;
    const c0 = g0.fx.geo.crop;
    if (c0.w < 0.999 || c0.h < 0.999) return;  // already cropped
    const g = {...g0, fx: {...g0.fx, geo: {...g0.fx.geo, crop: cropFor(contentAspect, g0.fx.geo.desqueeze, r, 1, 0, 0)}}};
    committed.current = g; gradeRef.current = g; setGrade(g); onSave(g);
    flash(`Shot in ${ratioLabel(r)}: cropped to it. Change it in Crop`);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aspectKnown, ratioCheck, contentAspect]);

  useEffect(() => {
    const a = DeviceEventEmitter.addListener('CineStudioInfo', (e: {width: number; height: number}) => {
      if (e.width && e.height) { setContentAspect(e.width / e.height); setAspectKnown(true); }
    });
    const b = DeviceEventEmitter.addListener('CineStudioPlayback', (e: {positionMs: number; durationMs: number}) => setPos(e));
    const c = DeviceEventEmitter.addListener('CineStudioScope', setScope);
    return () => { a.remove(); b.remove(); c.remove(); };
  }, []);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { onBack(); return true; });
    return () => sub.remove();
  }, [onBack]);

  // gradeRef always holds the newest grade (state lags one render), so history/save never run inside a state updater.
  const gradeRef = useRef(grade);
  const push = useCallback((n: Grade) => {
    const prev = committed.current;
    if (JSON.stringify(n) === JSON.stringify(prev)) return;
    setPast(p => [...p.slice(-49), prev]); setFuture([]);
    committed.current = n;
    onSave(n);
  }, [onSave]);
  /**
   * Live update (during a drag). Touch screens report moves up to 240 times a second; the newest grade
   * is kept at once, but the studio redraws (and the preview re-bakes) at most once per screen frame.
   */
  const frameDue = useRef<number | null>(null);
  const live = useCallback((fn: (g: Grade) => Grade) => {
    gradeRef.current = fn(gradeRef.current);
    if (frameDue.current == null) {
      frameDue.current = requestAnimationFrame(() => { frameDue.current = null; setGrade(gradeRef.current); });
    }
  }, []);
  useEffect(() => () => { if (frameDue.current != null) cancelAnimationFrame(frameDue.current); }, []);
  /** Commit the current state to history (end of a drag). */
  const commit = useCallback(() => push(gradeRef.current), [push]);
  /** Discrete action: change + commit. */
  const apply = useCallback((fn: (g: Grade) => Grade) => { const n = fn(gradeRef.current); gradeRef.current = n; setGrade(n); push(n); }, [push]);
  const jump = (g: Grade) => { committed.current = g; gradeRef.current = g; setGrade(g); onSave(g); };
  const undo = () => { if (!past.length) return; const prev = past[past.length - 1]; setFuture(f => [committed.current, ...f]); setPast(p => p.slice(0, -1)); jump(prev); };
  const redo = () => { if (!future.length) return; const n = future[0]; setPast(p => [...p, committed.current]); setFuture(f => f.slice(1)); jump(n); };

  // While masks are edited the preview shows the whole (uncropped) picture, so the handles line up with what they mask.
  const noGeo = tool === 'masks';
  const [rangeSel, setRangeSel] = useState(1);
  const [rangeShow, setRangeShow] = useState(false);
  const json = useMemo(() => gradeJson(grade, {showMask: tool === 'masks' && showMask ? maskSel : -1, noGeo,
    rangeShow: tool === 'ranges' && rangeShow && rangeSel > 0 ? rangeSel : -1}), [grade, tool, showMask, maskSel, noGeo, rangeShow, rangeSel]);
  const eff = useMemo(() => effectiveGrade(grade, {noGeo}), [grade, noGeo]);
  const geo = eff.fx.geo;
  const viewAspect = contentAspect * geo.desqueeze * geo.crop.w / Math.max(0.05, geo.crop.h);

  // image rect inside the preview box (for mask handles, guides and the split handle)
  const rect = useMemo(() => {
    const va = box.w / box.h;
    const w = viewAspect > va ? box.w : box.h * viewAspect; const h = viewAspect > va ? box.w / viewAspect : box.h;
    return {x: (box.w - w) / 2, y: (box.h - h) / 2, w, h};
  }, [box, viewAspect]);
  const [guide, setGuide] = useState<Guide>('thirds');
  const [drawLevel, setDrawLevel] = useState(false);
  useEffect(() => { if (tool !== 'crop') setDrawLevel(false); }, [tool]);
  /** History panel: jump back to step i (later steps stay available for redo). */
  const jumpTo = (i: number) => {
    if (i >= past.length) return;
    const target = past[i];
    setFuture(f => [...past.slice(i + 1), committed.current, ...f]);
    setPast(p => p.slice(0, i));
    jump(target);
  };
  const toggleOff = (t: ToolId) => apply(g => ({...g, off: g.off.includes(t) ? g.off.filter(x => x !== t) : [...g.off, t]}));

  // split handle drag
  const splitRef = useRef(split); splitRef.current = split;
  const rectRef = useRef(rect); rectRef.current = rect;
  const splitStart = useRef(0.5);
  const splitPan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => { splitStart.current = splitRef.current; },
    onPanResponderMove: (_e, g) => setSplit(Math.min(1, Math.max(0, splitStart.current + g.dx / rectRef.current.w))),
  }), []);

  const set = <K extends keyof Grade>(k: K) => (v: Grade[K]) => live(g => ({...g, [k]: v}));
  const setFx = <K extends keyof Grade['fx']>(k: K) => (v: Grade['fx'][K]) => live(g => ({...g, fx: {...g.fx, [k]: v}}));
  const S = (label: string, k: keyof Grade, o: {min?: number; max?: number; format?: (v: number) => string} = {}) => (
    <Slider key={String(k)} label={label} value={grade[k] as number} min={o.min} max={o.max} format={o.format}
      onChange={v => set(k)(v as never)} onEnd={commit} />
  );
  const FX = (label: string, k: keyof Grade['fx'], o: {min?: number; max?: number; def?: number; format?: (v: number) => string} = {}) => (
    <Slider key={String(k)} label={label} value={grade.fx[k] as number} min={o.min ?? 0} max={o.max ?? 1} def={o.def ?? 0} format={o.format}
      onChange={v => setFx(k)(v as never)} onEnd={commit} />
  );

  const masks = grade.fx.masks;
  const activeMask: Mask | undefined = masks[maskSel];
  const [compSel, setCompSel] = useState(0);
  const [painting, setPainting] = useState(false);
  const [brush, setBrush] = useState({size: 0.05, soft: 0.6, flow: 1, erase: false});
  const strokeOpen = useRef(false);
  const activeComp: MaskComp | undefined = activeMask?.comps[Math.min(compSel, (activeMask?.comps.length ?? 1) - 1)];
  // a tracked mask moves with its subject: draw its handles where the mask is at this moment
  const trackedRect = useMemo(() => {
    const o = trackOffset(activeMask?.track, pos.positionMs);
    return o ? {...rect, x: rect.x + o[0] * rect.w, y: rect.y + o[1] * rect.h} : rect;
  }, [rect, activeMask?.track, pos.positionMs]);
  const updateMask = (m: Mask) => live(g => ({...g, fx: {...g.fx, masks: g.fx.masks.map((x, i) => (i === maskSel ? m : x))}}));
  const updateComp = (fn: (c: MaskComp) => MaskComp) => live(g => ({...g, fx: {...g.fx, masks: g.fx.masks.map((m, i) => (i !== maskSel ? m : {
    ...m, comps: m.comps.map((c, k) => (k === Math.min(compSel, m.comps.length - 1) ? fn(c) : c)),
  }))}}));

  const panel = usePanelHeight();
  return (
    <View style={{flex: 1}}>
      {/* top bar */}
      <View style={st.editorTop}>
        <CloseButton onPress={onBack} />
        <IconBtn icon="undo-2" label="Undo" disabled={!past.length} onPress={undo} />
        <IconBtn icon="redo-2" label="Redo" disabled={!future.length} onPress={redo} />
        <IconBtn icon="rotate-ccw" label="History" disabled={!past.length} onPress={() => setHistoryOpen(true)} />
        <View style={{flex: 1, alignItems: 'center'}}>
          {groupLabel && <View style={st.groupChip}><Icon name="layers" size={12} color={theme.accent} /><Text style={st.groupChipText} numberOfLines={1}>{groupLabel}</Text></View>}
        </View>
        <IconBtn icon="square-split-horizontal" label="Before / after split" active={split >= 0} onPress={() => setSplit(s => (s < 0 ? 0.5 : -1))} />
        <IconBtn icon="chart-column" label="Scopes" active={scopes} onPress={() => { if (scopes) setViewMode(0); setScopes(s => !s); }} />
        <Pressable onPress={() => { setPlaying(false); setExportOpen(true); }} style={st.exportBtn} accessibilityRole="button" accessibilityLabel="Export">
          <Icon name="download" size={16} color="#000" stroke={2.4} />
          <Text style={st.exportText}>Export</Text>
        </Pressable>
      </View>

      {/* preview */}
      <View style={{flex: 1}} onLayout={e => setBox({w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height})}>
        <StudioPreview style={StyleSheet.absoluteFill} source={{uri: media.uri, isVideo: media.isVideo}} grade={json}
          split={split} showOriginal={holdOriginal} playing={media.isVideo && playing && !exportOpen} seek={seek} scopes={scopes || tool === 'curves'}
          scopeMode={scopes ? scopeMode : 'hist'} viewMode={viewMode} />
        <Pressable onPress={() => setFull(f => !f)} hitSlop={8} style={[st.fullBtn, {top: Math.max(8, rect.y + rect.h - 44), right: Math.max(8, box.w - rect.x - rect.w + 8)}]}
          accessibilityRole="button" accessibilityLabel={full ? 'Show tools' : 'Fullscreen'}>
          <Icon name={full ? 'minimize-2' : 'maximize-2'} size={16} color="#fff" stroke={2.2} />
        </Pressable>
        {split >= 0 && (
          <View {...splitPan.panHandlers} style={[st.splitHandle, {left: rect.x + split * rect.w - 22, top: rect.y, height: rect.h}]}>
            <View style={st.splitKnob}><Icon name="move-horizontal" size={18} color="#000" stroke={2.4} /></View>
          </View>
        )}
        {split >= 0 && <Text style={[st.splitTag, {left: rect.x + 8, top: rect.y + 8}]}>BEFORE</Text>}
        {split >= 0 && <Text style={[st.splitTag, {right: box.w - rect.x - rect.w + 8, top: rect.y + 8}]}>AFTER</Text>}
        {tool === 'masks' && activeComp && activeComp.kind === 'brush' && painting && (
          <BrushPainter rect={rect} size={brush.size} onEnd={commit} onStroke={(pts, _done) => {
            const stroke = {p: pts, size: brush.size, soft: brush.soft, flow: brush.flow, erase: brush.erase};
            updateComp(c => {
              const strokes = c.strokes.slice();
              if (strokeOpen.current) strokes[strokes.length - 1] = stroke; else strokes.push(stroke);
              strokeOpen.current = !_done;
              return {...c, strokes};
            });
          }} />
        )}
        {tool === 'masks' && activeComp && !painting && activeComp.kind !== 'curve' && <CompHandles comp={activeComp} rect={trackedRect} onEnd={commit}
          onChange={c => updateComp(() => c)} />}
        {tool === 'masks' && activeComp && activeComp.kind === 'curve' && <CurveHandles comp={activeComp} rect={trackedRect} onEnd={commit}
          onChange={c => updateComp(() => c)} />}
        {tool === 'crop' && <Guides rect={rect} guide={guide} />}
        {tool === 'crop' && drawLevel && <LevelDrawer rect={rect} onLine={a => {
          // a > 0: the line slopes down to the right on screen; a larger angle turns the picture counter-clockwise to level it
          apply(g => ({...g, fx: {...g.fx, geo: {...g.fx.geo, angle: Math.max(-45, Math.min(45, Math.round((g.fx.geo.angle + a) * 10) / 10))}}}));
          setDrawLevel(false); flash(Math.abs(a) < 0.15 ? 'Already level' : `Straightened by ${a.toFixed(1)}°`);
        }} />}
        {eff.fx.vcr.on && !holdOriginal && <VcrOverlay rect={rect} text={eff.fx.vcr.text} />}
        {scopes && <ScopeBox data={scope} mode={scopeMode} setMode={setScopeMode} view={viewMode} setView={setViewMode} bounds={box} />}
      </View>

      <View style={st.transport}>
        {media.isVideo ? <>
          <Pressable onPress={() => setPlaying(p => !p)} style={st.playBtn}>
            <Icon name={playing ? 'pause' : 'play'} size={16} color="#fff" stroke={2.4} />
          </Pressable>
          <Text style={st.time}>{fmtTime(pos.positionMs)}</Text>
          <View style={{flex: 1}}>
            <Slider label="" value={pos.durationMs ? pos.positionMs / pos.durationMs : 0} min={0} max={1} def={0}
              format={() => ''} onChange={v => { setPos(p => ({...p, positionMs: v * p.durationMs})); setSeek({ms: v * pos.durationMs, n: Date.now()}); }} />
          </View>
          <Text style={st.time}>{fmtTime(pos.durationMs)}</Text>
        </> : <View style={{flex: 1}} />}
        <Pressable onPressIn={() => setHoldOriginal(true)} onPressOut={() => setHoldOriginal(false)} accessibilityLabel="Hold to see the original"
          style={[st.holdBtn, holdOriginal && {backgroundColor: theme.accent, borderColor: theme.accent}]}>
          <Icon name={holdOriginal ? 'eye-off' : 'eye'} size={15} color={holdOriginal ? '#000' : '#fff'} />
          <Text style={[st.holdText, holdOriginal && {color: '#000'}]}>{holdOriginal ? 'ORIGINAL' : 'HOLD'}</Text>
        </Pressable>
      </View>

      {/* tools */}
      <View style={[st.toolsWrap, full && {display: 'none'}]}>
        {panel.grip}
        <View style={{paddingHorizontal: 10, flexDirection: 'row'}}>
          <Segmented grow value={group} onChange={g => { setGroup(g); setPainting(false); setTool(lastTool.current[g] ?? TOOL_GROUPS.find(x => x.id === g)!.tools[0].id); }}
            options={TOOL_GROUPS.map(g => ({value: g.id, label: g.label}))} />
        </View>
        <ScrollView key={group} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.toolChips}>
          {TOOL_GROUPS.find(g => g.id === group)!.tools.map(t => (
            <Pressable key={t.id} onPress={() => { setTool(t.id); setPainting(false); }} style={st.toolTile} accessibilityRole="button"
              accessibilityState={{selected: tool === t.id}} accessibilityLabel={`${t.label}${toolChanged(grade, t.id) ? ', edited' : ''}`}>
              <View style={[st.toolIcon, tool === t.id && st.toolIconOn]}>
                <Icon name={TOOL_ICONS[t.id]} size={19} stroke={1.9} color={tool === t.id ? theme.accent : theme.textDim} />
                {toolChanged(grade, t.id) && <View style={[st.changedDot, grade.off.includes(t.id) && st.changedDotOff]} />}
              </View>
              <Text numberOfLines={1} style={[st.toolTileText, tool === t.id && {color: theme.text}]}>{t.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <ScrollView key={tool} style={{height: panel.height}} contentContainerStyle={{paddingHorizontal: 14, paddingBottom: 28}} keyboardShouldPersistTaps="handled">
          <View style={{flexDirection: 'row', alignItems: 'center'}}>
            <Pressable onPress={() => setInfoOpen(true)} hitSlop={6} style={st.infoRow} accessibilityRole="button"
              accessibilityLabel={`About ${toolLabel(tool)}`}>
              <Icon name="info" size={14} color={theme.textDim} />
              <Text style={st.infoRowText}>About {toolLabel(tool)}</Text>
            </Pressable>
            <View style={{flex: 1}} />
            {canSwitchOff(tool) && toolChanged(grade, tool) && (
              <Pressable onPress={() => { setPainting(false); apply(g => resetTool(g, tool)); flash(`${toolLabel(tool)} reset`); }} hitSlop={6} style={[st.onOff, {marginRight: 8}]}
                accessibilityRole="button" accessibilityLabel={`Reset ${toolLabel(tool)}`}>
                <Icon name="rotate-ccw" size={12} color={theme.textDim} />
                <Text style={st.onOffText}>RESET</Text>
              </Pressable>
            )}
            {canSwitchOff(tool) && (
              <Pressable onPress={() => toggleOff(tool)} hitSlop={6} style={[st.onOff, !grade.off.includes(tool) && st.onOffOn]}
                accessibilityRole="switch" accessibilityState={{checked: !grade.off.includes(tool)}} accessibilityLabel={`${toolLabel(tool)} on or off`}>
                <Icon name={grade.off.includes(tool) ? 'eye-off' : 'eye'} size={13} color={grade.off.includes(tool) ? theme.textDim : '#000'} />
                <Text style={[st.onOffText, !grade.off.includes(tool) && {color: '#000'}]}>{grade.off.includes(tool) ? 'OFF' : 'ON'}</Text>
              </Pressable>
            )}
          </View>
          {grade.off.includes(tool) && <Text style={[st.hint, {marginBottom: 6}]}>This tool is switched off: its settings are kept but not applied.</Text>}
          {tool === 'cst' && <>
            <InputPanel value={grade.input} onPick={v => apply(g => ({...g, input: v}))} />
            <Text style={[ui.section, {marginTop: 12}]}>DISPLAY TRANSFORM</Text>
            <Segmented value={grade.tone} onChange={v => apply(g => ({...g, tone: v}))}
              options={[{value: 'filmic', label: 'Filmic'}, {value: 'neutral', label: 'Neutral'}, {value: 'clip', label: 'Clip'}]} />
            <Text style={st.hint}>How LOG highlights are rolled off to the screen. Filmic: contrasty, cinema-like. Neutral: flatter, keeps more highlight detail. Clip: no roll-off.</Text>
            <Text style={[ui.section, {marginTop: 10}]}>GAMUT MAPPING</Text>
            <Segmented value={grade.gamutMap} onChange={v => apply(g => ({...g, gamutMap: v}))}
              options={[{value: 'soft', label: 'Soft'}, {value: 'clip', label: 'Clip'}]} />
            <Text style={st.hint}>Colours a LOG camera records outside Rec.709 (neon, stage lights, saturated flowers). Soft keeps their hue; Clip can shift it.</Text>
            <Text style={[ui.section, {marginTop: 10}]}>PHOTO COLOUR SPACE</Text>
            <Segmented value={grade.outSpace} onChange={v => apply(g => ({...g, outSpace: v}))}
              options={[{value: 'srgb', label: 'sRGB'}, {value: 'p3', label: 'Display P3'}]} />
            <Text style={st.hint}>Display P3 grades and saves photos in the wider colour space of modern phone, tablet and laptop screens: deeper reds, greens and oranges, especially from LOG or P3 photos. The preview shows them as sRGB. Videos always use Rec.709.</Text>
            <View style={st.srcRow}>
              <Text style={st.srcLabel}>WORKING / OUTPUT</Text>
              <Text style={st.srcValue}>{grade.outSpace === 'p3' ? 'Photos: Display P3' : 'Photos: sRGB'} · SDR video: Rec.709 · HDR: BT.2020 HLG</Text>
            </View>
          </>}
          {tool === 'hdr' && <>
            <Slider label="Highlights" value={grade.hdr.highlights} min={-1} max={1} def={0}
              onChange={v => live(g => ({...g, hdr: {...g.hdr, highlights: v}}))} onEnd={commit} />
            <Slider label="Highlight colour" value={grade.hdr.sat} min={-1} max={1} def={0}
              onChange={v => live(g => ({...g, hdr: {...g.hdr, sat: v}}))} onEnd={commit} />
            <Slider label="Peak" value={grade.hdr.peak} min={300} max={1000} def={1000} format={v => `${Math.round(v)} nits`}
              onChange={v => live(g => ({...g, hdr: {...g.hdr, peak: v}}))} onEnd={commit} />
            <Btn variant="primary" label="View in HDR" onPress={() => setHdrOpen(true)} />
            <Text style={st.hint}>The editor preview is SDR. "View in HDR" renders this {media.isVideo ? 'frame' : 'photo'} with the full grade as Ultra HDR and shows it in real HDR on an HDR screen (Android 14+).</Text>
          </>}
          {tool === 'lut' && <LutPanel media={media} grade={grade} library={library} apply={apply} live={live} commit={commit}
            onImported={onLibraryChanged} flash={flash} />}
          {tool === 'light' && <>
            {S('Exposure', 'exposure', {min: -3, max: 3, format: ev})}
            {S('Contrast', 'contrast')}{S('Highlights', 'highlights')}{S('Shadows', 'shadows')}{S('Whites', 'whites')}{S('Blacks', 'blacks')}
            <Text style={[ui.section, {marginTop: 10}]}>FINE TONE</Text>
            {S('Brightness', 'brightness')}{S('Midtones', 'midtones')}{S('Film contrast', 'filmContrast')}
            {S('Shadow toe', 'toe')}{S('Hi. shoulder', 'shoulder')}
          </>}
          {tool === 'wb' && <>{S('Temperature', 'temperature')}{S('Tint', 'tint')}{S('Saturation', 'saturation')}{S('Vibrance', 'vibrance')}</>}
          {tool === 'wheels' && <WheelsPanel grade={grade} live={live} commit={commit} />}
          {tool === 'curves' && <CurvesPanel grade={grade} live={live} commit={commit} apply={apply} scope={scope} />}
          {tool === 'hsl' && <HslPanel grade={grade} live={live} commit={commit} apply={apply} />}
          {tool === 'qualifier' && <QualifierPanel grade={grade} live={live} commit={commit} apply={apply} />}
          {tool === 'split' && <>
            <Slider label="Shadow hue" value={grade.split.shHue} min={0} max={360} def={200} format={v => `${v.toFixed(0)}°`} accent={hueColor(grade.split.shHue)}
              onChange={v => live(g => ({...g, split: {...g.split, shHue: v}}))} onEnd={commit} />
            <Slider label="Shadow amt" value={grade.split.shSat} min={0} max={1} onChange={v => live(g => ({...g, split: {...g.split, shSat: v}}))} onEnd={commit} />
            <Slider label="Highlight hue" value={grade.split.hiHue} min={0} max={360} def={35} format={v => `${v.toFixed(0)}°`} accent={hueColor(grade.split.hiHue)}
              onChange={v => live(g => ({...g, split: {...g.split, hiHue: v}}))} onEnd={commit} />
            <Slider label="Highlight amt" value={grade.split.hiSat} min={0} max={1} onChange={v => live(g => ({...g, split: {...g.split, hiSat: v}}))} onEnd={commit} />
            <Slider label="Balance" value={grade.split.balance} onChange={v => live(g => ({...g, split: {...g.split, balance: v}}))} onEnd={commit} />
          </>}
          {tool === 'masks' && <MasksPanel masks={masks} sel={maskSel} setSel={i => { setMaskSel(i); setCompSel(0); }} compSel={compSel} setCompSel={setCompSel}
            showMask={showMask} setShowMask={setShowMask} apply={apply} update={updateMask} commit={commit} painting={painting} setPainting={setPainting}
            brush={brush} setBrush={setBrush} isVideo={media.isVideo} uri={media.uri} frameMs={pos.positionMs} live={live} flash={flash} />}
          {tool === 'filmlooks' && <>
            {grade.look && <>
              <View style={{flexDirection: 'row', alignItems: 'center', gap: 8}}>
                <Text style={[ui.section, {flex: 1}]}>{(FILM_PRESETS.find(p => p.id === grade.look!.id)?.name ?? 'Look').toUpperCase()}</Text>
                <Btn label="Remove" onPress={() => apply(g => ({...g, look: null}))} />
                <Btn label="Bake in" onPress={() => apply(g => ({...withLook(g), look: null}))} />
              </View>
              <Slider label="Amount" value={grade.look.amount} min={0} max={1} def={1} format={v => `${Math.round(v * 100)}%`}
                onChange={v => live(g => ({...g, look: g.look ? {...g.look, amount: v} : null}))} onEnd={commit} />
              <Text style={st.hint}>The look sits on top of your own grade. Bake in turns it into ordinary settings you can fine-tune tool by tool.</Text>
            </>}
            <FilmLooksGrid media={media} grade={grade} onPick={p => { apply(g => ({...g, look: {id: p.id, amount: g.look?.id === p.id ? g.look.amount : 1}})); flash(p.name); }} />
          </>}
          {tool === 'film' && <>
            {S('3-Strip', 'technicolor', {min: 0, max: 1})}
            {S('Film satur.', 'filmSat')}
            {S('DIR couplers', 'dir', {min: 0, max: 1})}
            {S('Density', 'density')}
            {S('Bleach bypass', 'bleach', {min: 0, max: 1})}
            {grade.bleach > 0 && <>{S('  Desaturation', 'bleachSat', {min: 0, max: 1})}{S('  Silver contrast', 'bleachCon', {min: 0, max: 1})}</>}
            {S('Fade', 'fade', {min: 0, max: 1})}
          </>}
          {tool === 'details' && <>{FX('Sharpen', 'sharpen')}{FX('Structure', 'structure', {min: -1, max: 1})}{FX('Clarity', 'clarity', {min: -1, max: 1})}{S('Dehaze', 'dehaze')}</>}
          {tool === 'ranges' && <RangesPanel grade={grade} live={live} commit={commit} apply={apply} sel={rangeSel} setSel={setRangeSel} show={rangeShow} setShow={setRangeShow} />}
          {tool === 'filmbuild' && <FilmBuilderPanel grade={grade} live={live} commit={commit} apply={apply} />}
          {tool === 'separation' && <SeparationPanel grade={grade} live={live} commit={commit} apply={apply} />}
          {tool === 'mixer' && <MixerPanel grade={grade} live={live} commit={commit} apply={apply} />}
          {tool === 'colormix' && <ColourMixPanel grade={grade} live={live} commit={commit} />}
          {tool === 'foliage' && <>
            {(['hue', 'sat', 'lum'] as const).map(k => (
              <Slider key={k} label={{hue: 'Hue', sat: 'Saturation', lum: 'Brightness'}[k]} value={grade.foliage[k]} min={-1} max={1} def={0}
                gradient={k === 'hue' ? ['#2fb5a0', '#4caf50', '#a5b13a'] : k === 'sat' ? ['#7d8a78', '#3fbf4a'] : ['#1d3a1f', '#9fe09a']}
                onChange={v => live(g => ({...g, foliage: {...g.foliage, [k]: v}}))} onEnd={commit} />
            ))}
            <Text style={st.hint}>Hue: right moves greens towards olive and yellow, left towards teal.</Text>
          </>}
          {tool === 'frame' && <>
            <View style={{flexDirection: 'row', flexWrap: 'wrap', gap: 6}}>
              {FRAME_SHAPES.map(f => (
                <Pressable key={f.label} onPress={() => apply(g => ({...g, fx: {...g.fx, frame: f.v}}))} accessibilityRole="button" accessibilityLabel={`${f.label} ${f.note}`}
                  style={[st.frameChip, Math.abs(grade.fx.frame - f.v) < 0.005 && st.frameChipOn]}>
                  <Text style={[st.frameChipText, Math.abs(grade.fx.frame - f.v) < 0.005 && {color: '#000'}]}>{f.label}</Text>
                  <Text style={[st.frameChipNote, Math.abs(grade.fx.frame - f.v) < 0.005 && {color: '#000'}]}>{f.note}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={st.hint}>Black bars to a cinema shape. The picture itself is not cropped or moved.</Text>
          </>}
          {tool === 'grain' && <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap: 6, paddingBottom: 4}}>
              {GRAIN_STOCKS.map(s => (
                <Pressable key={s.name} style={st.grainChip} accessibilityRole="button" accessibilityLabel={`${s.name} grain`}
                  onPress={() => { apply(g => ({...g, fx: {...g.fx, ...s.fx}})); flash(`${s.name} grain`); }}>
                  <Text style={st.grainChipText}>{s.name}</Text>
                </Pressable>
              ))}
            </ScrollView>
            {FX('Amount', 'grain')}{FX('Size', 'grainSize', {min: 0.5, max: 3, def: 1, format: v => v.toFixed(1)})}
            {FX('Emulsion', 'grainRough', {def: 0.6})}{FX('Colour grain', 'grainColor', {def: 0.2})}
            {media.isVideo && <>
              {FX('Gate weave', 'weave')}
              {grade.fx.weave > 0 && FX('Weave speed', 'weaveSpeed', {def: 0.5})}
              {FX('Frame jitter', 'jitter')}
            </>}
          </>}
          {tool === 'halation' && <>
            {FX('Halation', 'halation')}{FX('Halo size', 'halSize', {min: 0.3, max: 3, def: 1, format: v => `${v.toFixed(1)}×`})}
            {FX('Halo source', 'halThresh', {min: 0, max: 1, def: 0.5})}
            <Text style={st.hint}>Halo source: higher = only the brightest lights glow.</Text>
            {FX('Bloom', 'bloom')}{FX('Bloom radius', 'bloomSize', {min: 0.3, max: 3, def: 1, format: v => `${v.toFixed(1)}×`})}
            {FX('Bloom threshold', 'bloomThresh', {min: 0, max: 1, def: 0.5})}
          </>}
          {tool === 'lens' && <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap: 6, paddingBottom: 4}}>
              {LENS_LOOKS.map(s => (
                <Pressable key={s.name} style={st.grainChip} accessibilityRole="button" accessibilityLabel={`${s.name} lens look`}
                  onPress={() => { apply(g => ({...g, fx: {...g.fx, ...s.fx}})); flash(`${s.name} lens`); }}>
                  <Text style={st.grainChipText}>{s.name}</Text>
                </Pressable>
              ))}
            </ScrollView>
            {FX('Chromatic ab.', 'ca', {max: 2})}{FX('Distortion', 'distort', {min: -1, max: 1})}
            {FX('Softness', 'soft')}{FX('Glow', 'glow')}{FX('Halation', 'halation')}{FX('Vignette', 'vignette', {min: -1, max: 1})}
          </>}
          {tool === 'glow' && <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap: 6, paddingBottom: 4}}>
              {DIFFUSION.map(s => (
                <Pressable key={s.name} style={st.grainChip} accessibilityRole="button" accessibilityLabel={`${s.name} filter`}
                  onPress={() => { apply(g => ({...g, fx: {...g.fx, ...s.fx}})); flash(s.name); }}>
                  <Text style={st.grainChipText}>{s.name}</Text>
                </Pressable>
              ))}
            </ScrollView>
            {FX('Glow', 'glow')}{FX('Softness', 'soft')}{FX('Black mist', 'mist')}
          </>}
          {tool === 'tone' && <TonePanel grade={grade} live={live} commit={commit} apply={apply} />}
          {tool === 'logwheels' && <LogWheelsPanel grade={grade} live={live} commit={commit} apply={apply} />}
          {tool === 'zones' && <ZonesPanel grade={grade} live={live} commit={commit} apply={apply} />}
          {tool === 'remap' && <RemapPanel grade={grade} live={live} commit={commit} apply={apply} />}
          {tool === 'skin' && <SkinPanel grade={grade} live={live} commit={commit} apply={apply} />}
          {tool === 'print' && <PrintPanel grade={grade} live={live} commit={commit} apply={apply} />}
          {tool === 'crop' && <CropPanel grade={grade} live={live} commit={commit} apply={apply} srcAspect={contentAspect} media={media}
            frameMs={pos.positionMs} guide={guide} setGuide={setGuide} flash={flash} drawLevel={drawLevel} setDrawLevel={setDrawLevel} />}
          {tool === 'stab' && <StabPanel grade={grade} live={live} commit={commit} apply={apply} media={media} flash={flash} />}
          {tool === 'vhs' && <RetroPanel grade={grade} live={live} commit={commit} apply={apply} />}
          {tool === 'vignette' && <>
            {FX('Amount', 'vignette', {min: -1, max: 1})}{FX('Midpoint', 'vigMid', {min: 0, max: 1, def: 0.5})}
            {FX('Feather', 'vigFeather', {min: 0.02, max: 1, def: 0.5})}{FX('Roundness', 'vigRound', {min: 0, max: 1, def: 0})}
            <Text style={st.hint}>Midpoint sets how far in the darkening starts; roundness 0 is a circle, 1 follows the frame.</Text>
          </>}
          {tool === 'presets' && <LooksPanel media={media} grade={grade} looks={looks} onLooksChanged={onLooksChanged} apply={apply} flash={flash}
            onLibraryChanged={onLibraryChanged} />}
          <Pressable onPress={() => { apply(g => ({...cloneGrade(DEFAULT_GRADE), input: g.input})); flash('Everything reset · Undo brings it back'); }} style={st.resetAll}
            accessibilityRole="button" hitSlop={8}>
            <Text style={st.resetAllText}>Reset all (keep input)</Text>
          </Pressable>
        </ScrollView>
      </View>

      <Sheet visible={infoOpen} onClose={() => setInfoOpen(false)} bottomInset={20} title={toolLabel(tool)}
        leading={<View style={st.infoIcon}><Icon name={TOOL_ICONS[tool]} size={18} color={theme.accent} /></View>}>
        <View style={{gap: 12, paddingBottom: 8}}>
          <Text style={st.infoBody}>{TOOL_INFO[tool].what}</Text>
          <View style={st.infoTip}>
            <Icon name="sparkles" size={14} color={theme.accent} />
            <Text style={[st.infoBody, {flex: 1}]}>{TOOL_INFO[tool].tip}</Text>
          </View>
        </View>
      </Sheet>
      <ExportSheet visible={exportOpen} onClose={() => setExportOpen(false)} media={media} grade={grade} flash={flash}
        onLibraryChanged={onLibraryChanged} frameMs={pos.positionMs} />
      <HistorySheet visible={historyOpen} onClose={() => setHistoryOpen(false)} media={media} past={past} current={grade} onJump={jumpTo} />
      <HdrPreviewModal visible={hdrOpen} onClose={() => setHdrOpen(false)} media={media} grade={grade} frameMs={pos.positionMs} />
      <Toast message={toast} />
    </View>
  );
}

const hueColor = (h: number) => `hsl(${Math.round(h)}, 90%, 60%)`;


/** Centres of the 8 HSL bands (same as the engine). */
const HSL_HUES = [0, 30, 60, 120, 180, 225, 275, 320];

const toolLabel = (id: ToolId) => TOOL_GROUPS.flatMap(g => g.tools).find(t => t.id === id)?.label ?? '';

/** Diffusion filter starting points (our own blends of glow, softness and black mist). */
const DIFFUSION: Array<{name: string; fx: Partial<Grade['fx']>}> = [
  {name: 'Off', fx: {glow: 0, soft: 0, mist: 0}},
  {name: 'Light mist', fx: {glow: 0.15, soft: 0.25, mist: 0}},
  {name: 'Heavy mist', fx: {glow: 0.35, soft: 0.55, mist: 0}},
  {name: 'Black mist', fx: {glow: 0, soft: 0.1, mist: 0.5}},
  {name: 'Sparkle', fx: {glow: 0.55, soft: 0.05, mist: 0.15}},
];

const TOOL_ICONS: Record<ToolId, IconName> = {
  details: 'triangle', separation: 'circles', ranges: 'rainbow', filmbuild: 'clapperboard', mixer: 'blend', colormix: 'hexagon', foliage: 'leaf', frame: 'rectangle-horizontal',
  cst: 'aperture', hdr: 'zap', lut: 'layers', light: 'sun', wb: 'thermometer', wheels: 'gauge', curves: 'spline', hsl: 'droplet',
  qualifier: 'pipette', split: 'contrast', masks: 'square-dashed', filmlooks: 'film', film: 'swatch-book', grain: 'sparkles',
  halation: 'sun-medium', lens: 'focus', glow: 'wand-sparkles', vhs: 'video', vignette: 'circle-dashed', presets: 'save',
  tone: 'sliders-horizontal', logwheels: 'gauge', zones: 'mountain-snow', remap: 'palette', skin: 'user-round', print: 'image', crop: 'scan', stab: 'crosshair',
};

/** Small amber dot on a tool that has edits. */
function toolChanged(g: Grade, t: ToolId): boolean {
  const d = DEFAULT_GRADE;
  const ne = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
  switch (t) {
    case 'cst': return g.input !== d.input || g.tone !== d.tone || g.gamutMap !== d.gamutMap || g.outSpace !== d.outSpace;
    case 'hdr': return g.hdr.highlights !== 0 || g.hdr.sat !== 0 || g.hdr.peak !== 1000;
    case 'lut': return !!g.lut || !!g.lut2;
    case 'light': return [g.exposure, g.contrast, g.highlights, g.shadows, g.whites, g.blacks, g.brightness, g.midtones, g.filmContrast, g.toe, g.shoulder].some(v => v !== 0);
    case 'wb': return [g.temperature, g.tint, g.saturation, g.vibrance].some(v => v !== 0);
    case 'wheels': return ne([g.lift, g.gamma, g.gain, g.offset], [d.lift, d.gamma, d.gain, d.offset]);
    case 'curves': return ne(g.curves, d.curves);
    case 'hsl': return ne(g.hsl, d.hsl);
    case 'qualifier': return g.qualifier.enabled;
    case 'split': return g.split.shSat > 0 || g.split.hiSat > 0;
    case 'masks': return g.fx.masks.length > 0;
    case 'film': return g.technicolor !== 0 || g.filmSat !== 0 || g.fade !== 0 || g.dir !== 0 || g.density !== 0 || g.bleach !== 0;
    case 'details': return g.fx.sharpen > 0 || g.fx.clarity !== 0 || g.fx.structure !== 0 || g.dehaze !== 0;
    case 'separation': return g.sep.amount !== 0;
    case 'ranges': return g.ranges.some(r => r.some(v => v !== 0));
    case 'filmbuild': return g.filmb.on;
    case 'filmlooks': return !!g.look;
    case 'mixer': return ne(g.mixer, d.mixer);
    case 'colormix': return ne(g.tetra, d.tetra);
    case 'foliage': return ne(g.foliage, d.foliage);
    case 'frame': return g.fx.frame > 0;
    case 'grain': return g.fx.grain > 0 || g.fx.weave > 0;
    case 'halation': return g.fx.halation > 0 || g.fx.bloom > 0;
    case 'lens': return g.fx.ca > 0 || g.fx.distort !== 0;
    case 'glow': return g.fx.glow > 0 || g.fx.soft > 0 || g.fx.mist > 0;
    case 'vhs': return g.fx.vhs > 0 || g.fx.tape > 0 || g.fx.tv > 0 || g.fx.vcr.on;
    case 'tone': return [g.brightness, g.midtones, g.dehaze, g.filmContrast].some(v => v !== 0);
    case 'logwheels': return ne(g.logWheels, d.logWheels);
    case 'zones': return g.zones.some(v => v !== 0);
    case 'remap': return g.remap.some(r => r.on);
    case 'skin': return ne(g.skin, d.skin) || g.fx.skinSmooth > 0;
    case 'print': return g.print.on;
    case 'crop': return ne(g.fx.geo, d.fx.geo);
    case 'stab': return !!g.fx.stabId && g.fx.stab > 0;
    case 'vignette': return g.fx.vignette !== 0;
    default: return false;
  }
}

const MIX_ROWS = [{k: 'r', label: 'Red out', color: '#ff6b6b'}, {k: 'g', label: 'Green out', color: '#5fd07a'}, {k: 'b', label: 'Blue out', color: '#6aa8ff'}] as const;

function MixerPanel({grade, live, commit, apply}: {grade: Grade; live: (fn: (g: Grade) => Grade) => void; commit: () => void; apply: (fn: (g: Grade) => Grade) => void}) {
  const [row, setRow] = useState<'r' | 'g' | 'b'>('r');
  const rows = grade.mixer.mono ? MIX_ROWS.slice(0, 1) : MIX_ROWS;
  const cur = grade.mixer.mono ? 'r' : row;
  const v = grade.mixer[cur];
  return (
    <>
      <Segmented value={grade.mixer.mono ? 'mono' : 'colour'} onChange={m => apply(g => ({...g, mixer: {...g.mixer, mono: m === 'mono'}}))}
        options={[{value: 'colour', label: 'Colour'}, {value: 'mono', label: 'Mono (B&W)'}]} />
      {rows.length > 1 && (
        <View style={{marginTop: 8}}>
          <Segmented value={row} onChange={r => setRow(r as 'r' | 'g' | 'b')} options={rows.map(r => ({value: r.k, label: r.label}))} />
        </View>
      )}
      {!grade.mixer.mono && (
        <Pressable onPress={() => apply(g => ({...g, mixer: {...g.mixer, keepLuma: !g.mixer.keepLuma}}))} style={st.keepDateRow}
          accessibilityRole="switch" accessibilityState={{checked: grade.mixer.keepLuma}}>
          <Text style={[st.keepDateTitle, {flex: 1}]}>Preserve brightness</Text>
          <View style={[st.switchTrack, grade.mixer.keepLuma && st.switchTrackOn]}><View style={[st.switchKnob, grade.mixer.keepLuma && st.switchKnobOn]} /></View>
        </Pressable>
      )}
      {(['Red', 'Green', 'Blue'] as const).map((n, i) => (
        <Slider key={n} label={`${n} in`} value={v[i]} min={-1} max={2} def={({r: 0, g: 1, b: 2}[cur] === i ? 1 : 0)}
          accent={MIX_ROWS[i].color} format={x => `${Math.round(x * 100)}%`}
          onChange={x => live(g => ({...g, mixer: {...g.mixer, [cur]: g.mixer[cur].map((y, j) => (j === i ? x : y))}}))} onEnd={commit} />
      ))}
      <Text style={st.hint}>{grade.mixer.mono
        ? 'Black and white: choose how bright each colour turns. Keep the total near 100% to hold the exposure.'
        : 'Each output channel is built from the input channels. Keep each row near 100% in total to hold the exposure.'}</Text>
    </>
  );
}

const MIX_CORNERS = [
  {label: 'Red', c: '#ff4040', to: ['Green', 'Blue']}, {label: 'Green', c: '#40d060', to: ['Red', 'Blue']}, {label: 'Blue', c: '#4070ff', to: ['Red', 'Green']},
  {label: 'Cyan', c: '#30d0e0', to: ['Green', 'Blue']}, {label: 'Magenta', c: '#e040d0', to: ['Red', 'Blue']}, {label: 'Yellow', c: '#f0d030', to: ['Red', 'Green']},
];

function ColourMixPanel({grade, live, commit}: {grade: Grade; live: (fn: (g: Grade) => Grade) => void; commit: () => void}) {
  const [i, setI] = useState(0);
  const m = MIX_CORNERS[i];
  return (
    <>
      <View style={{flexDirection: 'row', gap: 6, marginBottom: 6}}>
        {MIX_CORNERS.map((c, k) => {
          const moved = grade.tetra[k].some(x => x !== 0);
          return (
            <Pressable key={c.label} onPress={() => setI(k)} accessibilityRole="button" accessibilityLabel={c.label}
              style={[st.mixChip, i === k && st.mixChipOn]}>
              <View style={[st.mixDot, {backgroundColor: c.c}]} />
              <Text style={[st.mixChipText, i === k && {color: theme.text}]} numberOfLines={1} adjustsFontSizeToFit>{c.label}</Text>
              {moved && <View style={st.mixMoved} />}
            </Pressable>
          );
        })}
      </View>
      {m.to.map((t, s) => (
        <Slider key={t} label={`Towards ${t.toLowerCase()}`} value={grade.tetra[i][s]} min={-1} max={1} def={0}
          accent={MIX_CORNERS.find(x => x.label === t)!.c}
          onChange={v => live(g => ({...g, tetra: g.tetra.map((p, k) => (k === i ? p.map((y, j) => (j === s ? v : y)) : p))}))} onEnd={commit} />
      ))}
      <Text style={st.hint}>Moves {m.label.toLowerCase()} towards its neighbours; colours in between follow smoothly. Negative moves it away.</Text>
    </>
  );
}

const FRAME_SHAPES = [
  {v: 0, label: 'Off', note: 'no bars'}, {v: 2.76, label: '2.76', note: '70mm epic'}, {v: 2.39, label: '2.39', note: 'scope'},
  {v: 2, label: '2:1', note: 'modern'}, {v: 1.85, label: '1.85', note: 'flat'}, {v: 1.66, label: '1.66', note: '16mm'},
  {v: 16 / 9, label: '16:9', note: 'TV'}, {v: 4 / 3, label: '4:3', note: '8mm / TV'}, {v: 1, label: '1:1', note: 'square'},
  {v: 4 / 5, label: '4:5', note: 'portrait'}, {v: 9 / 16, label: '9:16', note: 'stories'},
];

const SEP_TARGETS = [{n: 'Skin', h: 25}, {n: 'Sunset', h: 35}, {n: 'Foliage', h: 100}, {n: 'Sky', h: 210}];

function SeparationPanel({grade, live, commit, apply}: {grade: Grade; live: (fn: (g: Grade) => Grade) => void; commit: () => void; apply: (fn: (g: Grade) => Grade) => void}) {
  return (
    <>
      <Slider label="Amount" value={grade.sep.amount} min={-1} max={1} def={0} onChange={v => live(g => ({...g, sep: {...g.sep, amount: v}}))} onEnd={commit} />
      <Slider label="Target" value={grade.sep.hue} min={0} max={360} def={25} format={v => `${Math.round(v)}°`} accent={hueColor(grade.sep.hue)}
        gradient={['hsl(0,85%,55%)', 'hsl(60,85%,55%)', 'hsl(120,85%,55%)', 'hsl(180,85%,55%)', 'hsl(240,85%,55%)', 'hsl(300,85%,55%)', 'hsl(360,85%,55%)']}
        onChange={v => live(g => ({...g, sep: {...g.sep, hue: v}}))} onEnd={commit} />
      <View style={{flexDirection: 'row', gap: 6, marginTop: 4}}>
        {SEP_TARGETS.map(t => (
          <Pressable key={t.n} onPress={() => apply(g => ({...g, sep: {...g.sep, hue: t.h}}))} style={st.grainChip} accessibilityRole="button" accessibilityLabel={`Target ${t.n}`}>
            <Text style={st.grainChipText}>{t.n}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={st.hint}>The target colour stays put. Positive: every other colour moves further from it (clean, graded contrast). Negative: colours wash towards it.</Text>
    </>
  );
}

/* ─────────────────────────── tool panels ─────────────────────────── */

function InputPanel({value, onPick}: {value: string; onPick: (v: string) => void}) {
  const groups = Array.from(new Set(INPUTS.map(i => i.group)));
  return (
    <View style={{gap: 6}}>
      <Text style={st.hint}>Colour space transform: tell the app what the footage was shot in and it converts LOG to normal Rec.709 colour before your grade.</Text>
      {groups.map(gname => (
        <View key={gname} style={{gap: 4}}>
          <Text style={[ui.section, {marginTop: 8}]}>{gname.toUpperCase()}</Text>
          {INPUTS.filter(i => i.group === gname).map(i => (
            <Pressable key={i.value} onPress={() => onPick(i.value)} style={[st.radioRow, value === i.value && st.radioRowOn]}>
              <View style={[st.radio, value === i.value && st.radioOn]}>{value === i.value && <View style={st.radioDot} />}</View>
              <Text style={[st.radioLabel, value === i.value && {color: theme.text}]}>{i.label}</Text>
            </Pressable>
          ))}
        </View>
      ))}
    </View>
  );
}

function LutPanel({media, grade, library, apply, live, commit, onImported, flash}: {
  media: Media; grade: Grade; library: LibraryLut[]; apply: (fn: (g: Grade) => Grade) => void; live: (fn: (g: Grade) => Grade) => void;
  commit: () => void; onImported: () => void; flash: (m: string) => void;
}) {
  const [slot, setSlot] = useState<1 | 2>(1);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  // Peek: render this exact frame through every LUT (base = current grade without LUTs).
  const baseKey = JSON.stringify({...grade, lut: null, lut2: null, fx: DEFAULT_GRADE.fx});
  useEffect(() => {
    const base = gradeJson({...grade, lut: null, lut2: null, fx: DEFAULT_GRADE.fx});
    const variants = [
      {key: 'none', lut: null},
      ...library.map(l => ({key: `f:${l.id}`, lut: JSON.stringify({kind: 'file', id: l.id, intensity: 1})})),
      ...BUILTIN_LOOKS.map(b => ({key: `b:${b.id}`, lut: JSON.stringify(lutPayload({kind: 'builtin', id: b.id, name: b.name, intensity: 1}))})),
    ];
    let alive = true;
    const t = setTimeout(() => Studio.thumbs(media.uri, media.isVideo, base, variants).then(r => alive && setThumbs(r)).catch(() => {}), 250);
    return () => { alive = false; clearTimeout(t); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media.uri, baseKey, library]);

  const current = slot === 1 ? grade.lut : grade.lut2;
  const pick = (ref: LutRef | null) => {
    if (slot === 2 && ref && ref.kind !== 'file') { flash('The stack slot takes imported LUTs'); return; }
    apply(g => (slot === 1 ? {...g, lut: ref} : {...g, lut2: ref as Grade['lut2']}));
  };
  const importCube = async () => {
    try {
      const f = await DocumentPicker.pickSingle({type: [DocumentPicker.types.allFiles], copyTo: 'cachesDirectory'});
      const e = await Studio.lutImport(f.fileCopyUri ?? f.uri, f.name ?? 'LUT.cube');
      onImported();
      apply(g => (slot === 1 ? {...g, lut: {kind: 'file', id: e.id, name: e.name, intensity: 1}} : {...g, lut2: {kind: 'file', id: e.id, name: e.name, intensity: 1}}));
      flash(`Imported ${e.name}`);
    } catch (e: any) { if (!DocumentPicker.isCancel?.(e)) flash(e?.message ?? 'Import failed'); }
  };
  const card = (key: string, name: string, ref: LutRef | null) => {
    const on = ref === null ? current === null : current?.id === ref.id && current?.kind === ref.kind;
    return (
      <Pressable key={key} onPress={() => pick(ref)} style={[st.lutCard, on && st.lutCardOn]}>
        {thumbs[key] ? <Image source={{uri: thumbs[key]}} style={st.lutImg} /> : <View style={[st.lutImg, {alignItems: 'center', justifyContent: 'center'}]}><ActivityIndicator size="small" color={theme.textFaint} /></View>}
        <Text numberOfLines={1} style={[st.lutCardName, on && {color: theme.accent}]}>{name}</Text>
      </Pressable>
    );
  };
  return (
    <View style={{gap: 10}}>
      <View style={{flexDirection: 'row', gap: 8, alignItems: 'center'}}>
        <Segmented value={slot} onChange={setSlot} options={[{value: 1, label: 'LUT 1'}, {value: 2, label: 'LUT 2 (stack)'}]} />
        <View style={{flex: 1}} />
        <Btn label="Import .cube" onPress={importCube} />
      </View>
      {current && (
        <Slider label={current.name} value={current.intensity} min={0} max={1} def={1} format={v => `${Math.round(v * 100)}%`}
          onChange={v => live(g => (slot === 1 ? {...g, lut: g.lut ? {...g.lut, intensity: v} : null} : {...g, lut2: g.lut2 ? {...g.lut2, intensity: v} : null}))}
          onEnd={commit} />
      )}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap: 8}}>
        {card('none', 'None', null)}
        {library.map(l => card(`f:${l.id}`, l.name, {kind: 'file', id: l.id, name: l.name, intensity: 1}))}
      </ScrollView>
      {slot === 1 && <>
        <Text style={ui.section}>BUILT-IN LOOKS</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap: 8}}>
          {BUILTIN_LOOKS.map(b => card(`b:${b.id}`, b.name, {kind: 'builtin', id: b.id, name: b.name, intensity: 1}))}
        </ScrollView>
      </>}
    </View>
  );
}

function WheelsPanel({grade, live, commit}: {grade: Grade; live: (fn: (g: Grade) => Grade) => void; commit: () => void}) {
  const {width} = useWindowDimensions();
  const keys: Array<['lift' | 'gamma' | 'gain' | 'offset', string, string]> = [
    ['lift', 'LIFT', 'Shadows'], ['gamma', 'GAMMA', 'Midtones'], ['gain', 'GAIN', 'Highlights'], ['offset', 'OFFSET', 'Everything'],
  ];
  const cell = (width - 28 - 12) / 2;
  const size = Math.min(150, cell - 16);
  return (
    <View style={{gap: 4}}>
      <View style={{flexDirection: 'row', flexWrap: 'wrap', gap: 12}}>
        {keys.map(([k, l, sub]) => (
          <View key={k} style={[st.wheelCell, {width: cell}]}>
            <ColorWheel label={l} size={size} value={grade[k]} onEnd={commit} onChange={v => live(g => ({...g, [k]: v}))} />
            <Text style={st.wheelSub}>{sub}</Text>
            <View style={{width: '100%'}}>
              <Slider label="" value={grade[k][3]} onEnd={commit}
                onChange={v => live(g => ({...g, [k]: [g[k][0], g[k][1], g[k][2], v]}))} />
              <WheelNumbers value={grade[k]} onSet={v => { live(g => ({...g, [k]: v})); commit(); }} />
            </View>
          </View>
        ))}
      </View>
      <Text style={st.hint}>Drag a wheel to push colour into that tonal range; the slider under it sets brightness. Tap a number to type an exact value. Double-tap a wheel to reset it.</Text>
    </View>
  );
}

function CurvesPanel({grade, live, commit, apply, scope}: {grade: Grade; live: (fn: (g: Grade) => Grade) => void; commit: () => void;
  apply: (fn: (g: Grade) => Grade) => void; scope: {r: number[]; g: number[]; b: number[]; l: number[]} | null}) {
  const [ch, setCh] = useState<'m' | 'r' | 'g' | 'b'>('m');
  const color = {m: '#FFFFFF', r: '#FF5555', g: '#55FF77', b: '#5599FF'}[ch];
  return (
    <View style={{gap: 10}}>
      <View style={{flexDirection: 'row', alignItems: 'center', gap: 8}}>
        <Segmented value={ch} onChange={setCh} options={[{value: 'm', label: 'Luma'}, {value: 'r', label: 'Red'}, {value: 'g', label: 'Green'}, {value: 'b', label: 'Blue'}]} />
        <View style={{flex: 1}} />
        <Btn label="Reset" onPress={() => apply(g => ({...g, curves: {...g.curves, [ch]: [...DEFAULT_GRADE.curves.m]}}))} />
      </View>
      <CurveEditor points={grade.curves[ch]} color={color} onEnd={commit} histogram={scope ? scope[ch === 'm' ? 'l' : ch] : null}
        onChange={p => live(g => ({...g, curves: {...g.curves, [ch]: p}}))} />
      <Text style={st.hint}>Drag the five points up or down: shadows on the left, highlights on the right.</Text>
    </View>
  );
}

function HslPanel({grade, live, commit, apply}: {grade: Grade; live: (fn: (g: Grade) => Grade) => void; commit: () => void; apply: (fn: (g: Grade) => Grade) => void}) {
  const [mode, setMode] = useState<'hue' | 'sat' | 'lum' | 'den'>('hue');
  return (
    <View>
      <View style={{flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4}}>
        <Segmented value={mode} onChange={setMode} options={[{value: 'hue', label: 'Hue'}, {value: 'sat', label: 'Sat.'}, {value: 'lum', label: 'Light'}, {value: 'den', label: 'Density'}]} />
        <View style={{flex: 1}} />
        <Btn label="Reset" onPress={() => apply(g => ({...g, hsl: {...g.hsl, [mode]: Array(8).fill(0)}}))} />
      </View>
      {HSL_BANDS.map((b, i) => {
        const h = HSL_HUES[i];
        const grad = mode === 'hue' ? [`hsl(${h - 40}, 85%, 55%)`, `hsl(${h}, 85%, 55%)`, `hsl(${h + 40}, 85%, 55%)`]
          : mode === 'sat' ? ['hsl(0, 0%, 50%)', `hsl(${h}, 100%, 50%)`] : mode === 'den' ? [`hsl(${h}, 60%, 72%)`, `hsl(${h}, 85%, 50%)`, `hsl(${h}, 90%, 22%)`]
          : ['#050505', `hsl(${h}, 85%, 50%)`, '#FAFAFA'];
        return (
          <Slider key={b.label} label={b.label} value={grade.hsl[mode][i]} gradient={grad} accent={b.color} onEnd={commit}
            onChange={v => live(g => { const a = [...g.hsl[mode]]; a[i] = v; return {...g, hsl: {...g.hsl, [mode]: a}}; })} />
        );
      })}
    </View>
  );
}

function QualifierPanel({grade, live, commit, apply}: {grade: Grade; live: (fn: (g: Grade) => Grade) => void; commit: () => void; apply: (fn: (g: Grade) => Grade) => void}) {
  const q = grade.qualifier;
  const setQ = (k: keyof Grade['qualifier']) => (v: number) => live(g => ({...g, qualifier: {...g.qualifier, [k]: v}}));
  return (
    <View>
      <Text style={st.hint}>Pick one colour (skin, sky, leaves) and change only that colour.</Text>
      <View style={{flexDirection: 'row', gap: 8, marginVertical: 8, flexWrap: 'wrap'}}>
        <Btn label={q.enabled ? 'On' : 'Off'} active={q.enabled} onPress={() => apply(g => ({...g, qualifier: {...g.qualifier, enabled: !g.qualifier.enabled}}))} />
        {[['Skin', 25, 22], ['Sky', 210, 30], ['Foliage', 100, 35], ['Sunset', 15, 20]].map(([n, h, w]) => (
          <Btn key={n as string} label={n as string} onPress={() => apply(g => ({...g, qualifier: {...g.qualifier, enabled: true, hue: h as number, width: w as number}}))} />
        ))}
      </View>
      <Slider label="Hue" value={q.hue} min={0} max={360} def={25} accent={hueColor(q.hue)} format={v => `${v.toFixed(0)}°`} onChange={setQ('hue')} onEnd={commit} />
      <Slider label="Range" value={q.width} min={5} max={90} def={25} format={v => `${v.toFixed(0)}°`} onChange={setQ('width')} onEnd={commit} />
      <Slider label="Min satur." value={q.satMin} min={0} max={1} def={0.15} onChange={setQ('satMin')} onEnd={commit} />
      <Slider label="Softness" value={q.soft} min={0} max={1} def={0.5} onChange={setQ('soft')} onEnd={commit} />
      <Text style={[ui.section, {marginTop: 8}]}>CORRECTION</Text>
      <Slider label="Hue shift" value={q.hueShift} onChange={setQ('hueShift')} onEnd={commit} />
      <Slider label="Saturation" value={q.sat} onChange={setQ('sat')} onEnd={commit} />
      <Slider label="Exposure" value={q.exposure} onChange={setQ('exposure')} onEnd={commit} />
    </View>
  );
}

const MODE_LABEL: Record<CompMode, string> = {add: 'Add', sub: 'Subtract', int: 'Intersect', mul: 'Multiply', diff: 'Difference'};
const MODE_ICON: Record<CompMode, IconName> = {add: 'plus', sub: 'minus', int: 'blend', mul: 'x', diff: 'contrast'};
const MODES: CompMode[] = ['add', 'sub', 'int', 'mul', 'diff'];
/** The first part of a mask can only add or subtract (there is nothing before it to intersect with). */
const nextMode = (m: CompMode, first: boolean): CompMode => (first ? (m === 'add' ? 'sub' : 'add') : MODES[(MODES.indexOf(m) + 1) % MODES.length]);

const COMP_ICONS: Record<CompKind, IconName> = {
  brush: 'brush', linear: 'blend', radial: 'circle-dashed', rect: 'square-dashed', subject: 'user-round', image: 'images', all: 'image',
  background: 'image', sky: 'mountain-snow', curve: 'spline',
};

/** Desktop-style masking: up to 4 masks, each built from add / subtract components + a range + its own correction. */
function MasksPanel({masks, sel, setSel, compSel, setCompSel, showMask, setShowMask, apply, update, commit, painting, setPainting,
  brush, setBrush, isVideo, uri, frameMs, live, flash}: {
  masks: Mask[]; sel: number; setSel: (i: number) => void; compSel: number; setCompSel: (i: number) => void;
  showMask: boolean; setShowMask: (b: boolean) => void; apply: (fn: (g: Grade) => Grade) => void; update: (m: Mask) => void;
  commit: () => void; painting: boolean; setPainting: (b: boolean) => void;
  brush: {size: number; soft: number; flow: number; erase: boolean}; setBrush: (b: {size: number; soft: number; flow: number; erase: boolean}) => void;
  isVideo: boolean; uri: string; frameMs: number; live: (fn: (g: Grade) => Grade) => void; flash: (m: string) => void;
}) {
  const [adding, setAdding] = useState<null | 'new' | CompMode>(null);
  const [tracking, setTracking] = useState<number | null>(null);
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('CineStudioAnalysis', (e: {progress: number}) => setTracking(t => (t === null ? t : e.progress)));
    return () => sub.remove();
  }, []);
  const [imgBusy, setImgBusy] = useState(false);
  const [imgError, setImgError] = useState<string | null>(null);
  const m = masks[sel];
  const ci = m ? Math.min(compSel, m.comps.length - 1) : 0;
  const comp = m?.comps[ci];
  const setMasks = (fn: (ms: Mask[]) => Mask[]) => apply(g => ({...g, fx: {...g.fx, masks: fn(g.fx.masks)}}));
  /** Lets the user choose a picture and stores it for an image mask. null when cancelled or failed. */
  const choosePicture = async () => {
    setImgError(null);
    const r = await launchImageLibrary({mediaType: 'photo', selectionLimit: 1}).catch(() => null);
    const uri = r?.assets?.[0]?.uri;
    if (!uri) return null;
    setImgBusy(true);
    try { return await Studio.maskImageImport(uri); }
    catch (e: any) { setImgError(e?.message ?? 'Could not use that picture.'); return null; }
    finally { setImgBusy(false); }
  };
  const pickImage = async (mode: null | 'new' | CompMode) => {
    const img = await choosePicture();
    if (!img) return;
    if (mode === 'new' || !m) {
      if (masks.length >= MAX_MASKS) return;
      const nm = newMask('image', masks.length, Math.round(frameMs));
      nm.comps = [newImageComp(img)];
      setMasks(ms => [...ms, nm]);
      setSel(masks.length); setCompSel(0); setPainting(false); setShowMask(true);
    } else {
      update({...m, comps: [...m.comps, newImageComp(img, mode ?? 'add')]});
      commit();
      setCompSel(m.comps.length); setPainting(false);
    }
  };
  const pick = (kind: CompKind | 'luma' | 'color') => {
    const mode = adding;
    setAdding(null);
    if (kind === 'image') { pickImage(mode); return; }
    if (mode === 'new' || !m) {
      if (masks.length >= MAX_MASKS) return;
      setMasks(ms => [...ms, newMask(kind, ms.length, Math.round(frameMs))]);
      setSel(masks.length); setCompSel(0); setPainting(kind === 'brush'); setShowMask(true);
    } else {
      const k: CompKind = kind === 'luma' || kind === 'color' ? 'all' : kind;
      update({...m, comps: [...m.comps, newComp(k, mode ?? 'add', Math.round(frameMs))]});
      commit();
      setCompSel(m.comps.length); setPainting(k === 'brush');
    }
  };
  const setM = (k: keyof Mask) => (v: number) => m && update({...m, [k]: v} as Mask);
  const setRange = (patch: Partial<Mask['range']>) => m && update({...m, range: {...m.range, ...patch}});

  const kinds: Array<{k: CompKind | 'luma' | 'color'; label: string; icon: IconName; note?: string}> = [
    {k: 'brush', label: 'Brush', icon: 'brush', note: 'Paint with your finger'},
    {k: 'linear', label: 'Linear', icon: 'blend', note: 'Graduated, e.g. sky'},
    {k: 'radial', label: 'Radial', icon: 'circle-dashed', note: 'Oval, e.g. a face'},
    {k: 'rect', label: 'Rectangle', icon: 'square-dashed', note: 'Rotatable, rounded'},
    {k: 'curve', label: 'Curve (pen)', icon: 'spline', note: 'Draw any shape with points'},
    {k: 'subject', label: 'Subject (AI)', icon: 'user-round', note: isVideo ? 'People in this frame' : 'People in the photo'},
    {k: 'background', label: 'Background (AI)', icon: 'image', note: 'Everything except people'},
    {k: 'sky', label: 'Sky', icon: 'mountain-snow', note: 'Finds the sky automatically'},
    {k: 'image', label: 'Image', icon: 'images', note: 'Use a picture as the mask'},
    ...(adding === 'new' ? [
      {k: 'luma' as const, label: 'Luminance', icon: 'sun' as IconName, note: 'By brightness'},
      {k: 'color' as const, label: 'Colour range', icon: 'pipette' as IconName, note: 'By hue'},
    ] : []),
  ];

  if (adding) {
    return (
      <View style={{gap: 8}}>
        <View style={{flexDirection: 'row', alignItems: 'center'}}>
          <Text style={[ui.section, {flex: 1}]}>{adding === 'new' ? 'NEW MASK' : adding === 'add' ? 'ADD TO MASK' : adding === 'sub' ? 'SUBTRACT FROM MASK' : 'INTERSECT WITH MASK'}</Text>
          <Btn label="Cancel" onPress={() => setAdding(null)} />
        </View>
        <View style={st.kindGrid}>
          {kinds.map(k => (
            <Pressable key={k.k} onPress={() => pick(k.k)} style={st.kindCard}>
              <View style={st.kindIcon}><Icon name={k.icon} size={20} color={theme.text} /></View>
              <Text style={st.kindLabel}>{k.label}</Text>
              {k.note && <Text style={st.kindNote}>{k.note}</Text>}
            </Pressable>
          ))}
        </View>
      </View>
    );
  }

  return (
    <View style={{gap: 10}}>
      {/* mask list + show-mask toggle (always in reach) */}
      <View style={{flexDirection: 'row', alignItems: 'center', gap: 8}}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap: 8}} style={{flex: 1}}>
        {masks.map((x, i) => (
          <Pressable key={i} onPress={() => { setSel(i); setPainting(false); }} style={[st.maskChip, i === sel && st.maskChipOn, !x.enabled && {opacity: 0.5}]}>
            <Icon name={COMP_ICONS[x.comps[0]?.kind ?? 'all']} size={14} color={i === sel ? theme.accent : theme.text} />
            <Text style={[st.maskChipText, i === sel && {color: theme.text}]}>{x.name}</Text>
          </Pressable>
        ))}
        {masks.length < MAX_MASKS && (
          <Pressable onPress={() => setAdding('new')} style={[st.maskChip, st.maskChipAdd]}>
            <Icon name="plus" size={14} color={theme.accent} />
            <Text style={[st.maskChipText, {color: theme.accent}]}>New mask</Text>
          </Pressable>
        )}
      </ScrollView>
      {masks.length > 0 && (
        <Pressable onPress={() => setShowMask(!showMask)} style={[st.maskChip, showMask && {backgroundColor: theme.accent, borderColor: theme.accent}]}
          accessibilityRole="switch" accessibilityState={{checked: showMask}} accessibilityLabel="Show mask in red">
          <Icon name={showMask ? 'eye' : 'eye-off'} size={14} color={showMask ? '#000' : theme.text} />
          <Text style={[st.maskChipText, showMask && {color: '#000'}]}>Mask</Text>
        </Pressable>
      )}
      </View>

      {imgBusy && <View style={{flexDirection: 'row', gap: 8, alignItems: 'center'}}><ActivityIndicator size="small" color={theme.accent} /><Text style={st.hint}>Loading picture…</Text></View>}
      {imgError && <Text style={[st.hint, {color: '#FF7A6B'}]}>{imgError}</Text>}
      {!m ? (
        <Text style={st.hint}>Masks change just one part of the picture. Pick a shape, paint, or let AI find the person or sky. Then adjust the look for that area.</Text>
      ) : (
        <>
          {/* components */}
          <View style={st.compList}>
            {m.comps.map((c, k) => (
              <Pressable key={k} onPress={() => { setCompSel(k); setPainting(c.kind === 'brush'); }} style={[st.compRow, k === ci && st.compRowOn]}>
                <View style={[st.compMode, c.mode !== 'add' && st.compModeSub, (c.mode === 'int' || c.mode === 'mul' || c.mode === 'diff') && {backgroundColor: theme.accent}]}>
                  <Icon name={MODE_ICON[c.mode]} size={12} color="#000" stroke={3} />
                </View>
                <Icon name={COMP_ICONS[c.kind]} size={16} color={theme.text} />
                <Text style={st.compLabel} numberOfLines={1}>{COMP_LABEL[c.kind]}{c.kind === 'brush' ? `  ·  ${c.strokes.length} stroke${c.strokes.length === 1 ? '' : 's'}` : ''}</Text>
                <Pressable hitSlop={8} accessibilityRole="button" accessibilityLabel={`Combine mode ${MODE_LABEL[c.mode]}, tap to change`}
                  onPress={() => { update({...m, comps: m.comps.map((x, j) => (j === k ? {...x, mode: nextMode(x.mode, j === 0)} : x))}); commit(); }}>
                  <Text style={st.compAction}>{MODE_LABEL[c.mode]}</Text>
                </Pressable>
                {m.comps.length > 1 && (
                  <Pressable hitSlop={8} onPress={() => { update({...m, comps: m.comps.filter((_, j) => j !== k)}); commit(); setCompSel(0); }}>
                    <Icon name="trash-2" size={15} color={theme.textDim} />
                  </Pressable>
                )}
              </Pressable>
            ))}
            <View style={{flexDirection: 'row', gap: 8}}>
              <Btn grow label="+ Add" onPress={() => setAdding('add')} />
              <Btn grow label="− Subtract" onPress={() => setAdding('sub')} />
              <Btn grow label="∩ Intersect" onPress={() => setAdding('int')} />
            </View>
            <Text style={st.hint}>Tap a part's mode to cycle Add, Subtract, Intersect, Multiply and Difference.</Text>
          </View>

          {/* component tools */}
          {comp?.kind === 'brush' && (
            <View style={st.brushBox}>
              <View style={{flexDirection: 'row', gap: 8, alignItems: 'center'}}>
                <Segmented value={brush.erase ? 'erase' : 'paint'} onChange={v => setBrush({...brush, erase: v === 'erase'})}
                  options={[{value: 'paint', label: 'Paint'}, {value: 'erase', label: 'Erase'}]} />
                <View style={{flex: 1}} />
                <Btn label={painting ? 'Done painting' : 'Paint'} active={painting} onPress={() => setPainting(!painting)} />
              </View>
              <Slider label="Size" value={brush.size} min={0.01} max={0.25} def={0.05} format={v => `${Math.round(v * 100)}`} onChange={v => setBrush({...brush, size: v})} />
              <Slider label="Softness" value={brush.soft} min={0} max={1} def={0.6} format={v => `${Math.round(v * 100)}`} onChange={v => setBrush({...brush, soft: v})} />
              <Slider label="Flow" value={brush.flow} min={0.1} max={1} def={1} format={v => `${Math.round(v * 100)}`} onChange={v => setBrush({...brush, flow: v})} />
              {comp.strokes.length > 0 && (
                <View style={{flexDirection: 'row', gap: 8}}>
                  <Btn grow label="Undo stroke" onPress={() => { live(g => g); update({...m, comps: m.comps.map((x, j) => (j === ci ? {...x, strokes: x.strokes.slice(0, -1)} : x))}); commit(); }} />
                  <Btn grow variant="danger" label="Clear" onPress={() => { update({...m, comps: m.comps.map((x, j) => (j === ci ? {...x, strokes: []} : x))}); commit(); }} />
                </View>
              )}
              <Text style={st.hint}>{painting ? 'Paint on the image. Turn on "Show" to see the mask in red.' : 'Tap Paint, then draw on the image.'}</Text>
            </View>
          )}
          {comp && (comp.kind === 'linear' || comp.kind === 'radial' || comp.kind === 'rect') && <>
            <Slider label="Feather" value={comp.feather} min={0.005} max={0.5} def={0.12} onEnd={commit}
              onChange={v => update({...m, comps: m.comps.map((x, j) => (j === ci ? {...x, feather: v} : x))})} />
            {comp.kind === 'rect' && <Slider label="Roundness" value={comp.round} min={0} max={1} def={0.2} onEnd={commit}
              onChange={v => update({...m, comps: m.comps.map((x, j) => (j === ci ? {...x, round: v} : x))})} />}
            <Text style={st.hint}>Drag the centre to move, the white dot to resize, the yellow dot to rotate.</Text>
          </>}
          {comp?.kind === 'image' && (() => {
            const setC = (patch: Partial<MaskComp>) => update({...m, comps: m.comps.map((x, j) => (j === ci ? {...x, ...patch} : x))});
            return (
              <View style={st.brushBox}>
                <View style={{flexDirection: 'row', gap: 10, alignItems: 'center'}}>
                  {comp.img ? <Image source={{uri: comp.img.uri}} style={st.maskImgThumb} resizeMode="cover" />
                    : <View style={[st.maskImgThumb, {alignItems: 'center', justifyContent: 'center'}]}><Icon name="images" size={18} color={theme.textDim} /></View>}
                  <View style={{flex: 1, gap: 6}}>
                    <Btn label={comp.img ? 'Change picture' : 'Choose picture'} onPress={async () => {
                      const img = await choosePicture();
                      if (img) { setC({img}); commit(); }
                    }} />
                    <Btn label="Fit to frame" onPress={() => { setC({x: 0.5, y: 0.5, rx: 0.5, ry: 0.5, rot: 0}); commit(); }} />
                  </View>
                </View>
                <View style={{flexDirection: 'row', gap: 8}}>
                  <Segmented grow value={comp.channel} onChange={v => { setC({channel: v}); commit(); }}
                    options={[{value: 'luma', label: 'Brightness'}, {value: 'alpha', label: 'Transparency'}]} />
                  <Btn label="Invert" active={comp.inv} onPress={() => { setC({inv: !comp.inv}); commit(); }} />
                </View>
                <Slider label="Black point" value={comp.lo} min={0} max={1} def={0} format={v => `${Math.round(v * 100)}`} onChange={v => setC({lo: v})} onEnd={commit} />
                <Slider label="White point" value={comp.hi} min={0} max={1} def={1} format={v => `${Math.round(v * 100)}`} onChange={v => setC({hi: v})} onEnd={commit} />
                <Slider label="Blur" value={comp.feather} min={0} max={0.3} def={0} format={v => `${Math.round(v * 100)}`} onChange={v => setC({feather: v})} onEnd={commit} />
                <Text style={st.hint}>{comp.channel === 'alpha'
                  ? 'Solid parts of the picture are masked, see-through parts are not. Use a PNG with transparency.'
                  : 'White parts of the picture are masked, black parts are not. Black / white points set the contrast.'} Drag the centre to move, the white dot to resize, the yellow dot to rotate.</Text>
              </View>
            );
          })()}
          {comp?.kind === 'subject' && <Text style={st.hint}>{isVideo ? 'Selects the people in the frame shown when you added it. Use Track below to follow movement.' : 'Selects the people in the photo, on your phone.'}</Text>}
          {comp?.kind === 'background' && <Text style={st.hint}>Everything except the people{isVideo ? ' in the frame shown when you added it' : ''}: great for darkening or blurring the surroundings.</Text>}
          {comp?.kind === 'sky' && <Text style={st.hint}>Finds bright, smooth, blue or grey areas connected to the top of the picture. Refine with Subtract or a luminance range if it picks up too much.</Text>}
          {comp?.kind === 'curve' && <>
            <Slider label="Feather" value={comp.feather} min={0} max={0.5} def={0.1} onEnd={commit}
              onChange={v => update({...m, comps: m.comps.map((x, j) => (j === ci ? {...x, feather: v} : x))})} />
            <View style={{flexDirection: 'row', gap: 8}}>
              <Btn grow label="+ Point" disabled={(comp.pts?.length ?? 0) >= 48} onPress={() => {
                update({...m, comps: m.comps.map((x, j) => (j === ci ? {...x, pts: addCurvePoint(x.pts ?? [])} : x))}); commit();
              }} />
              <Btn grow label="− Point" disabled={(comp.pts?.length ?? 0) <= 6} onPress={() => {
                update({...m, comps: m.comps.map((x, j) => (j === ci ? {...x, pts: (x.pts ?? []).slice(0, -2)} : x))}); commit();
              }} />
            </View>
            <Text style={st.hint}>Drag the points to outline any shape; the edge is drawn as a smooth curve through them.</Text>
          </>}
          {isVideo && comp && comp.kind !== 'all' && (
            <View style={st.brushBox}>
              <Text style={ui.section}>MOTION TRACKING (BETA)</Text>
              {tracking !== null ? (
                <View style={{flexDirection: 'row', alignItems: 'center', gap: 10}}>
                  <ActivityIndicator size="small" color={theme.accent} />
                  <Text style={[st.hint, {flex: 1}]}>Tracking… {Math.round(tracking * 100)}%</Text>
                  <Btn label="Cancel" onPress={() => Studio.cancelAnalysis()} />
                </View>
              ) : (
                <View style={{flexDirection: 'row', gap: 8}}>
                  <Btn grow variant={m.track?.length ? 'secondary' : 'primary'} label={m.track?.length ? 'Track again' : 'Track from here'} onPress={() => {
                    const a = compArea(comp);
                    setTracking(0);
                    Studio.trackMask(uri, a.x, a.y, a.rx, a.ry, Math.round(frameMs))
                      .then(k => { update({...m, track: k}); commit(); flash(`Tracked ${Math.round(k.length / 3)} positions`); })
                      .catch(e => flash(e?.message ?? 'Tracking failed'))
                      .finally(() => setTracking(null));
                  }} />
                  {!!m.track?.length && <Btn grow label="Clear" onPress={() => { update({...m, track: undefined}); commit(); }} />}
                </View>
              )}
              <Text style={st.hint}>Place the mask on the subject at this moment, then track: the mask follows it through the whole clip.</Text>
            </View>
          )}

          {/* range refinement */}
          <Text style={[ui.section, {marginTop: 4}]}>REFINE BY RANGE</Text>
          <View style={{flexDirection: 'row'}}>
            <Segmented grow value={m.range.type} onChange={v => { setRange({type: v}); commit(); }}
              options={[{value: 'none', label: 'Off'}, {value: 'luma', label: 'Luminance'}, {value: 'color', label: 'Colour'}]} />
          </View>
          {m.range.type === 'luma' && <>
            <Slider label="From" value={m.range.lo} min={0} max={1} def={0.65} onChange={v => setRange({lo: v})} onEnd={commit} />
            <Slider label="To" value={m.range.hi} min={0} max={1} def={1} onChange={v => setRange({hi: v})} onEnd={commit} />
            <Slider label="Smooth" value={m.range.feather} min={0.005} max={0.3} def={0.08} onChange={v => setRange({feather: v})} onEnd={commit} />
          </>}
          {m.range.type === 'color' && <>
            <Slider label="Hue" value={m.range.hue} min={0} max={360} def={25} accent={hueColor(m.range.hue)} format={v => `${v.toFixed(0)}°`} onChange={v => setRange({hue: v})} onEnd={commit} />
            <Slider label="Range" value={m.range.width} min={5} max={90} def={25} format={v => `${v.toFixed(0)}°`} onChange={v => setRange({width: v})} onEnd={commit} />
            <Slider label="Smooth" value={m.range.feather} min={0.005} max={0.3} def={0.08} onChange={v => setRange({feather: v})} onEnd={commit} />
          </>}

          {/* correction */}
          <Text style={[ui.section, {marginTop: 4}]}>CORRECTION</Text>
          <Slider label="Exposure" value={m.exposure} min={-2} max={2} format={ev} onChange={setM('exposure')} onEnd={commit} />
          <Slider label="Contrast" value={m.contrast} onChange={setM('contrast')} onEnd={commit} />
          <Slider label="Highlights" value={m.highlights} onChange={setM('highlights')} onEnd={commit} />
          <Slider label="Shadows" value={m.shadows} onChange={setM('shadows')} onEnd={commit} />
          <Slider label="Saturation" value={m.saturation} onChange={setM('saturation')} onEnd={commit} />
          <Slider label="Temperature" value={m.temperature} onChange={setM('temperature')} onEnd={commit} />
          <Slider label="Tint" value={m.tint} onChange={setM('tint')} onEnd={commit} />

          <View style={{flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 4}}>
            <Btn label="Invert" active={m.invert} onPress={() => { update({...m, invert: !m.invert}); commit(); }} />
            <Btn label={m.enabled ? 'Hide effect' : 'Show effect'} active={!m.enabled} onPress={() => { update({...m, enabled: !m.enabled}); commit(); }} />
            {masks.length < MAX_MASKS && <Btn label="Duplicate" onPress={() => { setMasks(ms => [...ms, {...JSON.parse(JSON.stringify(m)), name: `Mask ${ms.length + 1}`}]); setSel(masks.length); }} />}
            <Btn variant="danger" label="Delete mask" onPress={() => { setMasks(ms => ms.filter((_, i) => i !== sel).map((x, i) => ({...x, name: `Mask ${i + 1}`}))); setSel(0); setPainting(false); }} />
          </View>
        </>
      )}
    </View>
  );
}

/** Film presets, each previewed on the clip being graded (your current grade + the preset, film effects included). */
function FilmLooksGrid({media, grade, onPick}: {media: Media; grade: Grade; onPick: (p: typeof FILM_PRESETS[number]) => void}) {
  const variants = useMemo<ThumbVariant[]>(() => FILM_PRESETS.map(p => ({
    key: p.id, grade: gradeJson({...cloneGrade(grade), look: {id: p.id, amount: 1}, fx: {...grade.fx, masks: []}}),
  })), [grade]);
  const thumbs = usePreviews(variants, `film:${media.uri}:${gradeJson(grade)}`, {uri: media.uri, isVideo: media.isVideo});
  return (
    <View style={st.presetGrid}>
      {FILM_PRESETS.map(p => (
        <Pressable key={p.id} style={st.presetCard} onPress={() => onPick(p)} accessibilityRole="button" accessibilityLabel={`${p.name} film look`}>
          <View style={st.presetImg}>{thumbs[p.id] ? <Image source={{uri: thumbs[p.id]}} style={StyleSheet.absoluteFill} fadeDuration={0} /> : <ActivityIndicator color={theme.textFaint} />}</View>
          <Text style={st.presetName}>{p.name}</Text>
          <Text style={st.presetNote} numberOfLines={2}>{p.note}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function LooksPanel({media, grade, looks, onLooksChanged, apply, flash, onLibraryChanged}: {
  media: Media; grade: Grade; looks: SavedLook[]; onLooksChanged: (l: SavedLook[]) => void; apply: (fn: (g: Grade) => Grade) => void;
  flash: (m: string) => void; onLibraryChanged: () => void;
}) {
  const [name, setName] = useState('');
  const variants = useMemo<ThumbVariant[]>(() => looks.map(l => ({key: l.id, grade: gradeJson({...cloneGrade(l.grade), input: grade.input})})), [looks, grade.input]);
  const thumbs = usePreviews(variants, `looks:${media.uri}:${grade.input}:${looks.map(l => l.id).join(',')}`, {uri: media.uri, isVideo: media.isVideo});
  return (
    <View style={{gap: 8}}>
      <Text style={st.hint}>Save this grade as a look to reuse on other clips (and in batch export).</Text>
      <View style={{flexDirection: 'row', gap: 8, alignItems: 'center'}}>
        <TextInput value={name} onChangeText={setName} placeholder={`Look ${looks.length + 1}`} placeholderTextColor={theme.textFaint}
          style={st.input} maxLength={40} />
        <Btn variant="primary" label="Save look" onPress={() => {
          const n = name.trim() || `Look ${looks.length + 1}`;
          onLooksChanged([{id: String(Date.now()), name: n, grade: cloneGrade(grade)}, ...looks]); setName(''); flash(`Saved ${n}`);
        }} />
      </View>
      {looks.map(l => (
        <View key={l.id} style={st.lutRow}>
          <View style={st.lutThumb}>{thumbs[l.id] && <Image source={{uri: thumbs[l.id]}} style={StyleSheet.absoluteFill} fadeDuration={0} />}</View>
          <Text style={[st.lutName, {flex: 1}]} numberOfLines={1}>{l.name}</Text>
          <Btn label="Apply" onPress={() => apply(g => ({...cloneGrade(l.grade), input: g.input}))} />
          <Btn label="As LUT" onPress={() => Studio.saveGradeAsLut(gradeJson(l.grade), l.name).then(() => { onLibraryChanged(); flash('Added to My LUTs'); }).catch(e => flash(e?.message ?? 'Failed'))} />
        </View>
      ))}
    </View>
  );
}

/** Grain starting points (amount, size, clumping, colour). Our own approximations of common film gauges and speeds. */
const GRAIN_STOCKS: Array<{name: string; fx: Partial<Grade['fx']>}> = [
  {name: 'Fine 50', fx: {grain: 0.14, grainSize: 0.8, grainRough: 0.45, grainColor: 0.15}},
  {name: 'Daylight 250', fx: {grain: 0.25, grainSize: 1.0, grainRough: 0.6, grainColor: 0.2}},
  {name: 'Tungsten 500', fx: {grain: 0.38, grainSize: 1.25, grainRough: 0.7, grainColor: 0.3}},
  {name: '16 mm', fx: {grain: 0.5, grainSize: 1.7, grainRough: 0.8, grainColor: 0.3}},
  {name: 'Super 8', fx: {grain: 0.7, grainSize: 2.4, grainRough: 0.9, grainColor: 0.35}},
  {name: 'Digital', fx: {grain: 0.2, grainSize: 0.7, grainRough: 0, grainColor: 0}},
];

/** Lens character starting points: each sets the optical effects together. */
const LENS_LOOKS: Array<{name: string; fx: Partial<Grade['fx']>}> = [
  {name: 'Clean modern', fx: {ca: 0, distort: 0, soft: 0, glow: 0, halation: 0, vignette: 0.08}},
  {name: 'Vintage prime', fx: {ca: 0.5, distort: 0.12, soft: 0.22, glow: 0.15, halation: 0.2, vignette: 0.35}},
  {name: 'Anamorphic', fx: {ca: 0.7, distort: -0.12, soft: 0.1, glow: 0.3, halation: 0.35, vignette: 0.3}},
  {name: 'Diffusion filter', fx: {ca: 0.1, distort: 0, soft: 0.5, glow: 0.45, halation: 0.15, vignette: 0.1}},
  {name: 'Cheap zoom', fx: {ca: 1.3, distort: 0.3, soft: 0.12, glow: 0, halation: 0, vignette: 0.25}},
  {name: 'Wide fisheye', fx: {ca: 0.6, distort: 0.7, soft: 0, glow: 0, halation: 0, vignette: 0.45}},
];

/* ─────────────────────────── export ─────────────────────────── */

/** Full-screen true-HDR view of the graded photo / current video frame. */
function HdrPreviewModal({visible, onClose, media, grade, frameMs}: {visible: boolean; onClose: () => void; media: Media; grade: Grade; frameMs: number}) {
  const [state, setState] = useState<{uri: string | null; busy: boolean; msg: string | null}>({uri: null, busy: false, msg: null});
  useEffect(() => {
    if (!visible) { setState({uri: null, busy: false, msg: null}); return; }
    let alive = true;
    setState({uri: null, busy: true, msg: null});
    Studio.hdrPreview({uri: media.uri, isVideo: media.isVideo, frameMs, grade: gradeJson(grade)})
      .then(r => alive && setState({uri: r.uri, busy: false, msg: r.note ?? null}))
      .catch(e => alive && setState({uri: null, busy: false, msg: e?.message ?? 'HDR preview failed.'}));
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);
  return (
    <Modal visible={visible} onRequestClose={onClose} animationType="fade" statusBarTranslucent>
      <View style={{flex: 1, backgroundColor: '#000'}}>
        {state.uri && <HdrImage uri={state.uri} style={StyleSheet.absoluteFill} />}
        {state.busy && <ActivityIndicator color={theme.primary} style={StyleSheet.absoluteFill} />}
        <View style={st.hdrBar}>
          <Text style={st.hdrBadge}>HDR VIEW</Text>
          <Text style={[st.hint, {flex: 1, marginBottom: 0}]} numberOfLines={2}>{state.msg ?? (state.busy ? 'Rendering…' : 'Bright highlights show in HDR on HDR screens.')}</Text>
          <CloseButton onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

function ExportSheet({visible, onClose, media, grade, flash, onLibraryChanged, frameMs}: {
  visible: boolean; onClose: () => void; media: Media; grade: Grade; flash: (m: string) => void; onLibraryChanged: () => void; frameMs: number;
}) {
  const [quality, setQuality] = useState(1);
  const [codec, setCodec] = useState<'auto' | 'h264' | 'hevc'>('auto');
  const [keepHdr, setKeepHdr] = useState(true);
  const [format, setFormat] = useState<'jpeg' | 'png'>('jpeg');
  /** Custom bitrate (Mbit/s), used when quality is 0 ("Custom"). */
  const [mbps, setMbps] = useState(50);
  const [keepDate, setKeepDate] = useState(true);
  const [probe, setProbe] = useState<MediaProbe | null>(null);
  // remembered export settings: restored when the sheet opens, saved when they change
  const loaded = useRef(false);
  useEffect(() => {
    AsyncStorage.getItem(EXPORT_KEY).then(t => {
      const v = t ? JSON.parse(t) : null;
      if (v) {
        if ([1, 0.7, 0.4, 0].includes(v.quality)) setQuality(v.quality);
        if (['auto', 'h264', 'hevc'].includes(v.codec)) setCodec(v.codec);
        if (typeof v.keepHdr === 'boolean') setKeepHdr(v.keepHdr);
        if (v.format === 'jpeg' || v.format === 'png') setFormat(v.format);
        if (typeof v.mbps === 'number') setMbps(Math.min(200, Math.max(2, v.mbps)));
        if (typeof v.keepDate === 'boolean') setKeepDate(v.keepDate);
      }
    }).catch(() => {}).finally(() => { loaded.current = true; });
  }, []);
  useEffect(() => {
    if (loaded.current) AsyncStorage.setItem(EXPORT_KEY, JSON.stringify({quality, codec, keepHdr, format, mbps, keepDate})).catch(() => {});
  }, [quality, codec, keepHdr, format, mbps, keepDate]);
  useEffect(() => {
    if (!visible) return;
    let alive = true;
    Studio.probeMedia(media.uri, media.isVideo).then(p => alive && setProbe(p)).catch(() => alive && setProbe(null));
    return () => { alive = false; };
  }, [visible, media.uri, media.isVideo]);
  const hdrOut = !!probe?.hdr && keepHdr && (media.isVideo || format === 'jpeg');
  const cs = grade.outSpace === 'p3' ? 'Display P3' : 'sRGB';
  const summary = media.isVideo
    ? (hdrOut ? '10-bit HDR · HEVC · BT.2020' : `8-bit SDR · ${codec === 'h264' ? 'H.264' : codec === 'hevc' ? 'HEVC' : probe?.codec === 'HEVC' ? 'HEVC' : 'H.264'} · Rec.709`)
    : (format === 'png' ? `PNG · lossless · ${cs}` : hdrOut ? `Ultra HDR JPEG · ${cs} base + gain map` : `JPEG · ${cs}`);
  const [progress, setProgress] = useState<number | null>(null);
  const [name, setName] = useState('My look');
  const [cubeSize, setCubeSize] = useState<33 | 65>(33);
  const bar = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('CineMediaGradeProgress', (e: {progress: number}) => {
      setProgress(e.progress); Animated.timing(bar, {toValue: e.progress, duration: 250, useNativeDriver: false}).start();
    });
    return () => sub.remove();
  }, [bar]);
  const doExport = async (asFrame = false) => {
    setProgress(0); bar.setValue(0);
    try {
      const r = await Studio.exportMedia({uri: media.uri, isVideo: media.isVideo, name: media.name, label: grade.lut?.name ?? 'Studio',
        grade: gradeJson(grade), bitrateScale: quality || 1, codec, keepHdr, format, keepDate, ...(asFrame ? {frameMs} : {}),
        ...(media.isVideo && quality === 0 ? {bitrateMbps: Math.round(mbps)} : {})});
      setProgress(null); onClose();
      flash(asFrame ? `Frame saved to Pictures/CineCraft · ${r.note ?? `JPEG · ${cs}`}` : `Saved to ${media.isVideo ? 'Movies' : 'Pictures'}/CineCraft · ${r.note ?? summary}`);
    } catch (e: any) { setProgress(null); if (e?.message !== 'Cancelled.') flash(e?.message ?? 'Export failed'); }
  };
  return (
    <Sheet visible={visible} onClose={() => { if (progress !== null) Studio.cancelExport().catch(() => {}); onClose(); }} bottomInset={20}
      scroll title="Export" subtitle="Saves a new copy; the original is never changed.">
      {progress !== null ? (
        <View style={{gap: 10, paddingVertical: 6}}>
          <View style={st.progressTrack}><Animated.View style={[st.progressFill, {width: bar.interpolate({inputRange: [0, 1], outputRange: ['0%', '100%']})}]} /></View>
          <View style={st.actions}>
            <Text style={[st.hint, {flex: 1}]}>{media.isVideo ? 'Rendering video on the phone' : 'Rendering full-resolution photo'} · {Math.round(progress * 100)}%</Text>
            <Btn label="Cancel" onPress={() => Studio.cancelExport().catch(() => {})} />
          </View>
        </View>
      ) : (
        <View style={{gap: 12}}>
          {probe && (
            <View style={st.srcRow}>
              <Text style={st.srcLabel}>SOURCE</Text>
              <Text style={st.srcValue}>{media.isVideo ? `${probe.codec} · ${probe.bitDepth}-bit · ${probe.transfer}` : probe.hdr ? 'Ultra HDR photo' : 'SDR photo'}</Text>
            </View>
          )}
          {media.isVideo && (
            <View style={{gap: 6}}>
              <Text style={ui.section}>QUALITY</Text>
              <View style={{flexDirection: 'row'}}>
                <Segmented grow value={quality} onChange={setQuality}
                  options={[{value: 1, label: 'Original'}, {value: 0.7, label: 'High'}, {value: 0.4, label: 'Small'}, {value: 0, label: 'Custom'}]} />
              </View>
              {quality === 0 && <>
                <Slider label="Bitrate" value={mbps} min={2} max={200} def={50} step={1} format={v => `${Math.round(v)} Mb/s`} gradient={[]} onChange={setMbps} />
                <Text style={st.hint}>Higher keeps more detail and makes bigger files. Capped at what this phone's encoder supports.</Text>
              </>}
              <Text style={ui.section}>CODEC</Text>
              <View style={{flexDirection: 'row', opacity: hdrOut ? 0.4 : 1}} pointerEvents={hdrOut ? 'none' : 'auto'}>
                <Segmented grow value={codec} onChange={setCodec} options={[{value: 'auto', label: 'Same as source'}, {value: 'h264', label: 'H.264'}, {value: 'hevc', label: 'HEVC'}]} />
              </View>
              {hdrOut && <Text style={st.hint}>HDR is always saved as 10-bit HEVC.</Text>}
            </View>
          )}
          {!media.isVideo && (
            <View style={{gap: 6}}>
              <Text style={ui.section}>FORMAT</Text>
              <View style={{flexDirection: 'row'}}>
                <Segmented grow value={format} onChange={setFormat} options={[{value: 'jpeg', label: 'JPEG'}, {value: 'png', label: 'PNG (lossless)'}]} />
              </View>
            </View>
          )}
          {probe?.hdr && (media.isVideo || format === 'jpeg') && (
            <View style={{gap: 6}}>
              <Text style={ui.section}>DYNAMIC RANGE</Text>
              <View style={{flexDirection: 'row'}}>
                <Segmented grow value={keepHdr ? 'hdr' : 'sdr'} onChange={v => setKeepHdr(v === 'hdr')}
                  options={[{value: 'hdr', label: media.isVideo ? 'HDR (10-bit)' : 'Ultra HDR'}, {value: 'sdr', label: 'SDR'}]} />
              </View>
              <Text style={st.hint}>{media.isVideo
                ? 'HDR keeps bright highlights for HDR screens. If this phone cannot encode HDR, the app saves SDR instead and tells you.'
                : 'Ultra HDR keeps the photo\'s HDR highlights on supported screens and looks normal everywhere else.'}</Text>
            </View>
          )}
          <Text style={st.hint}>Output: {summary}{media.isVideo && quality === 0 ? ` · ${Math.round(mbps)} Mb/s` : ''}{media.isVideo && grade.fx.stabId && grade.fx.stab > 0 && !grade.off.includes('stab') ? ' · stabilised' : ''}</Text>
          <Pressable onPress={() => setKeepDate(k => !k)} style={st.keepDateRow} accessibilityRole="switch" accessibilityState={{checked: keepDate}}>
            <View style={{flex: 1}}>
              <Text style={st.keepDateTitle}>Keep original date</Text>
              <Text style={st.hint}>The copy gets the original's capture date, so it sits next to it in your gallery.</Text>
            </View>
            <View style={[st.switchTrack, keepDate && st.switchTrackOn]}><View style={[st.switchKnob, keepDate && st.switchKnobOn]} /></View>
          </Pressable>
          <Text style={st.hint}>Export settings are remembered for next time.</Text>
          <Btn variant="primary" label={`Save ${media.isVideo ? 'video' : 'photo'}`} onPress={() => doExport()} />
          {media.isVideo && <>
            <Btn label={`Save this frame as a photo${probe?.hdr && keepHdr ? ' (Ultra HDR)' : ''}`} onPress={() => doExport(true)} />
            <Text style={st.hint}>The frame at the playhead, with the full grade.{probe?.hdr ? ' HDR clips give an Ultra HDR photo (Android 14+) that keeps the HDR highlights.' : ''}</Text>
          </>}
          <Text style={[ui.section, {marginTop: 4}]}>SHARE THIS GRADE AS A LUT</Text>
          <TextInput value={name} onChangeText={setName} style={st.input} maxLength={40} placeholderTextColor={theme.textFaint} />
          <Segmented value={String(cubeSize)} onChange={v => setCubeSize(v === '65' ? 65 : 33)}
            options={[{value: '33', label: '33-point (standard)'}, {value: '65', label: '65-point (finer)'}]} />
          <View style={st.actions}>
            <Btn grow label="Export .cube file" onPress={() => Studio.exportCube(gradeJson(grade), name, cubeSize).then(p => flash(`Saved ${p}: works in DaVinci, Premiere, Final Cut, CapCut`)).catch(e => flash(e?.message ?? 'Failed'))} />
            <Btn grow label="Add to My LUTs" onPress={() => Studio.saveGradeAsLut(gradeJson(grade), name).then(() => { onLibraryChanged(); flash('Added to My LUTs'); }).catch(e => flash(e?.message ?? 'Failed'))} />
          </View>
          <Text style={st.hint}>The .cube contains the colour grade (input transform, LUTs, tone and colour). Masks, grain, halation and lens effects are spatial and stay in the app.</Text>
        </View>
      )}
    </Sheet>
  );
}

/* ─────────────────────────── styles ─────────────────────────── */

const st = StyleSheet.create({
  root: {flex: 1, backgroundColor: theme.bg},
  header: {flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: TOP_INSET + 8, paddingHorizontal: 14, paddingBottom: 12},
  startRow: {flexDirection: 'row', gap: 10, paddingHorizontal: 14, paddingBottom: 14},
  startCard: {flex: 1, borderRadius: 16, padding: 14, gap: 3, backgroundColor: theme.surface2, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.lineStrong},
  fullEditor: {flexDirection: 'row', alignItems: 'center', gap: 14, marginHorizontal: 14, marginTop: -4, marginBottom: 14, borderRadius: 16, padding: 14, backgroundColor: theme.surface2, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.lineStrong},
  fullEditorTitle: {color: theme.text, fontSize: 16, fontWeight: '800'},
  startTitle: {fontSize: 16, fontWeight: '800', marginTop: 8},
  startNote: {color: theme.textDim, fontSize: 12, fontWeight: '600'},
  title: {color: theme.text, fontSize: 20, fontWeight: '800'},
  subtitle: {color: theme.textDim, fontSize: 12, marginTop: 2},
  hint: {color: theme.textFaint, fontSize: 11.5, lineHeight: 16, marginBottom: 6},
  emptyBox: {alignItems: 'center', gap: 10, paddingTop: 44, paddingHorizontal: 30},
  emptyIcon: {width: 60, height: 60, borderRadius: 20, backgroundColor: theme.accentSoft, alignItems: 'center', justifyContent: 'center'},
  emptyTitle: {color: theme.text, fontSize: 16, fontWeight: '800'},
  emptyText: {color: theme.textDim, fontSize: 13, lineHeight: 19, textAlign: 'center', marginBottom: 6},
  emptySmall: {color: theme.textFaint, fontSize: 12},
  thumb: {flex: 1, borderRadius: 6, overflow: 'hidden', backgroundColor: theme.surface2, alignItems: 'center', justifyContent: 'center'},
  badge: {position: 'absolute', left: 4, bottom: 4, backgroundColor: 'rgba(0,0,0,0.65)', borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1},
  badgeText: {color: '#fff', fontSize: 9, fontWeight: '800'},
  lutRow: {flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: theme.surface2, borderRadius: 12, padding: 10},
  lutBadge: {backgroundColor: theme.surface3, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 3},
  lutBadgeText: {color: theme.textDim, fontSize: 9, fontWeight: '800', letterSpacing: 0.8},
  lutName: {color: theme.text, fontSize: 13, fontWeight: '700'},
  lutMeta: {color: theme.textFaint, fontSize: 11},
  srcRow: {flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: theme.surface2, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9},
  srcLabel: {color: theme.textFaint, fontSize: 10.5, fontWeight: '800', letterSpacing: 0.8},
  srcValue: {color: theme.text, fontSize: 13, fontWeight: '600', flex: 1},
  groupChip: {flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999,
    backgroundColor: theme.surface2, borderWidth: 1, borderColor: theme.accent + '55', maxWidth: 220},
  groupChipText: {color: theme.text, fontSize: 12.5, fontWeight: '700', flexShrink: 1},
  groupChipCount: {color: theme.accent, fontSize: 12, fontWeight: '800'},
  batchBar: {position: 'absolute', left: 12, right: 12, bottom: 24, ...ui.panel, flexDirection: 'row', alignItems: 'center', gap: 8},
  batchText: {flex: 1, color: theme.text, fontWeight: '800'},
  actions: {flexDirection: 'row', alignItems: 'center', gap: 10},
  editorTop: {flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: TOP_INSET + 6, paddingHorizontal: 10, paddingBottom: 8, backgroundColor: theme.bg},
  fullBtn: {position: 'absolute', width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center'},
  exportBtn: {flexDirection: 'row', alignItems: 'center', gap: 6, height: 38, paddingHorizontal: 12, borderRadius: 12, backgroundColor: theme.primary},
  exportText: {color: theme.onAccent, fontSize: 14, fontWeight: '800'},
  toolTile: {width: 64, alignItems: 'center', gap: 5},
  toolIcon: {width: 44, height: 44, borderRadius: 14, backgroundColor: theme.surface3, alignItems: 'center', justifyContent: 'center'},
  toolIconOn: {backgroundColor: theme.surface3, borderWidth: 1, borderColor: theme.accent},
  changedDot: {position: 'absolute', top: 5, right: 5, width: 6, height: 6, borderRadius: 3, backgroundColor: theme.accent},
  changedDotOff: {backgroundColor: theme.textDim},
  onOff: {flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 13, borderWidth: 1, borderColor: theme.lineStrong},
  onOffOn: {backgroundColor: theme.accent, borderColor: theme.accent},
  onOffText: {color: theme.textDim, fontSize: 11, fontWeight: '800', letterSpacing: 0.8},
  toolIconChanged: {borderWidth: 1.5},
  toolTileText: {color: theme.textDim, fontSize: 10.5, fontWeight: '700'},
  kindGrid: {flexDirection: 'row', flexWrap: 'wrap', gap: 8},
  wheelCell: {backgroundColor: theme.surface2, borderRadius: 14, paddingTop: 10, paddingHorizontal: 8, alignItems: 'center'},
  wheelSub: {color: theme.textFaint, fontSize: 10.5, marginTop: 2},
  kindCard: {width: '31.5%', backgroundColor: theme.surface2, borderRadius: 12, padding: 10, gap: 4, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.lineStrong},
  kindIcon: {width: 34, height: 34, borderRadius: 10, backgroundColor: theme.surface3, alignItems: 'center', justifyContent: 'center'},
  kindLabel: {color: theme.text, fontSize: 12.5, fontWeight: '800'},
  kindNote: {color: theme.textFaint, fontSize: 10.5},
  maskChip: {flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 34, borderRadius: 17, backgroundColor: theme.surface3},
  maskChipOn: {backgroundColor: theme.surface3, borderWidth: 1, borderColor: theme.accent},
  maskChipAdd: {backgroundColor: 'transparent', borderWidth: 1, borderColor: theme.accent, borderStyle: 'dashed'},
  maskChipText: {color: theme.text, fontSize: 12, fontWeight: '700'},
  infoRow: {flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingVertical: 8},
  infoRowText: {color: theme.textDim, fontSize: 12, fontWeight: '600'},
  infoIcon: {width: 34, height: 34, borderRadius: 10, backgroundColor: theme.surface2, alignItems: 'center', justifyContent: 'center', marginRight: 10},
  infoBody: {color: theme.text, fontSize: 14, lineHeight: 21},
  infoTip: {flexDirection: 'row', gap: 10, alignItems: 'flex-start', backgroundColor: theme.surface2, borderRadius: 12, padding: 12},
  maskImgThumb: {width: 64, height: 64, borderRadius: 8, backgroundColor: theme.surface2},
  compList: {backgroundColor: theme.surface2, borderRadius: 12, padding: 8, gap: 6},
  compRow: {flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 8, height: 40, borderRadius: 9},
  compRowOn: {backgroundColor: theme.surface3},
  compMode: {width: 18, height: 18, borderRadius: 9, backgroundColor: theme.ok, alignItems: 'center', justifyContent: 'center'},
  compModeSub: {backgroundColor: '#FF7A6B'},
  compLabel: {flex: 1, color: theme.text, fontSize: 12.5, fontWeight: '600'},
  compAction: {color: theme.accent, fontSize: 11.5, fontWeight: '800'},
  brushBox: {backgroundColor: theme.surface2, borderRadius: 12, padding: 10, gap: 2},
  splitHandle: {position: 'absolute', width: 44, alignItems: 'center', justifyContent: 'center'},
  splitKnob: {width: 40, height: 40, borderRadius: 20, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center'},
  splitKnobText: {color: '#000', fontSize: 11, fontWeight: '900'},
  splitTag: {position: 'absolute', color: '#fff', fontSize: 10, fontWeight: '800', letterSpacing: 1, backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: 6, paddingVertical: 3, borderRadius: 5, overflow: 'hidden'},
  scopeBox: {position: 'absolute', width: 150},
  holdBtn: {flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: theme.surface3, borderRadius: 18,
    paddingHorizontal: 12, height: 36, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.lineStrong},
  holdText: {color: '#fff', fontSize: 10, fontWeight: '800', letterSpacing: 1},
  transport: {flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, height: 52, backgroundColor: theme.bg},
  playBtn: {width: 36, height: 36, borderRadius: 18, backgroundColor: theme.surface3, alignItems: 'center', justifyContent: 'center'},
  pauseBar: {width: 4, height: 14, borderRadius: 1, backgroundColor: '#fff'},
  playTri: {width: 0, height: 0, marginLeft: 3, borderTopWidth: 8, borderBottomWidth: 8, borderLeftWidth: 13,
    borderTopColor: 'transparent', borderBottomColor: 'transparent', borderLeftColor: '#fff'},
  time: {color: theme.textDim, fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'], width: 36, textAlign: 'center'},
  toolsWrap: {backgroundColor: theme.surface, borderTopLeftRadius: 16, borderTopRightRadius: 16, borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.lineStrong},
  toolChips: {gap: 4, paddingHorizontal: 8, paddingTop: 8, paddingBottom: 6},
  toolChip: {paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, backgroundColor: theme.surface3},
  toolChipOn: {backgroundColor: theme.accent},
  toolChipText: {color: theme.textDim, fontSize: 12, fontWeight: '700'},
  radioRow: {flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, paddingHorizontal: 10, borderRadius: 10},
  radioRowOn: {backgroundColor: theme.accentSoft},
  radio: {width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: theme.lineStrong, alignItems: 'center', justifyContent: 'center'},
  radioOn: {borderColor: theme.accent},
  radioDot: {width: 8, height: 8, borderRadius: 4, backgroundColor: theme.accent},
  radioLabel: {color: theme.textDim, fontSize: 13, fontWeight: '600'},
  lutCard: {width: 84, borderRadius: 10, padding: 3, backgroundColor: theme.surface3, borderWidth: 1.5, borderColor: 'transparent'},
  lutCardOn: {borderColor: theme.accent},
  lutImg: {width: 74, height: 74, borderRadius: 8, backgroundColor: theme.surface2},
  lutCardName: {color: theme.textDim, fontSize: 10.5, fontWeight: '700', textAlign: 'center', marginTop: 4},
  presetGrid: {flexDirection: 'row', flexWrap: 'wrap', gap: 8},
  presetCard: {width: '48%', backgroundColor: theme.surface2, borderRadius: 12, padding: 10, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.lineStrong},
  frameChip: {paddingHorizontal: 12, paddingVertical: 7, borderRadius: 12, backgroundColor: theme.surface2, alignItems: 'center', minWidth: 64},
  frameChipOn: {backgroundColor: theme.accent},
  frameChipText: {color: theme.text, fontSize: 14, fontWeight: '700'},
  frameChipNote: {color: theme.textDim, fontSize: 10, marginTop: 1},
  keepDateRow: {flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8},
  keepDateTitle: {color: theme.text, fontSize: 15, fontWeight: '600'},
  switchTrack: {width: 44, height: 26, borderRadius: 13, backgroundColor: theme.surface2, padding: 3, justifyContent: 'center'},
  switchTrackOn: {backgroundColor: theme.accent},
  switchKnob: {width: 20, height: 20, borderRadius: 10, backgroundColor: theme.textDim},
  switchKnobOn: {backgroundColor: '#000', alignSelf: 'flex-end'},
  mixChip: {flex: 1, alignItems: 'center', gap: 4, paddingVertical: 8, borderRadius: 12, backgroundColor: theme.surface2, borderWidth: 1, borderColor: 'transparent'},
  mixChipOn: {borderColor: theme.accent},
  mixDot: {width: 18, height: 18, borderRadius: 9},
  mixChipText: {color: theme.textDim, fontSize: 11, fontWeight: '600'},
  mixMoved: {position: 'absolute', top: 4, right: 6, width: 6, height: 6, borderRadius: 3, backgroundColor: theme.accent},
  grainChip: {paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, backgroundColor: theme.surface2, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.lineStrong},
  grainChipText: {color: theme.text, fontSize: 12, fontWeight: '700'},
  hdrBar: {position: 'absolute', left: 0, right: 0, top: 0, paddingTop: TOP_INSET + 8, paddingHorizontal: 14, paddingBottom: 10, flexDirection: 'row',
    alignItems: 'center', gap: 10, backgroundColor: 'rgba(0,0,0,0.55)'},
  hdrBadge: {color: '#000', backgroundColor: theme.accent, fontWeight: '900', fontSize: 11, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 5, overflow: 'hidden'},
  presetImg: {width: '100%', aspectRatio: 1.25, borderRadius: 8, overflow: 'hidden', backgroundColor: theme.surface3, marginBottom: 6,
    alignItems: 'center', justifyContent: 'center'},
  sampleCard: {width: '31.5%', backgroundColor: theme.surface2, borderRadius: 12, padding: 6, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.lineStrong},
  lutThumb: {width: 46, height: 37, borderRadius: 6, overflow: 'hidden', backgroundColor: theme.surface2},
  presetName: {color: theme.text, fontSize: 13, fontWeight: '800'},
  presetNote: {color: theme.textFaint, fontSize: 11, marginTop: 3},
  resetAll: {alignSelf: 'center', marginTop: 16, paddingVertical: 8, paddingHorizontal: 14},
  resetAllText: {color: theme.textFaint, fontSize: 12, fontWeight: '700'},
  input: {flex: 1, color: theme.text, backgroundColor: theme.surface3, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, fontSize: 13},
  progressTrack: {height: 6, borderRadius: 3, backgroundColor: theme.surface3, overflow: 'hidden'},
  progressFill: {height: 6, backgroundColor: theme.primary},
});
