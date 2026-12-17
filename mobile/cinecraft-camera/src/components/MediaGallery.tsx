import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  View, Text, Pressable, StyleSheet, Modal, FlatList, Image, ActivityIndicator, useWindowDimensions,
  AppState, DeviceEventEmitter, ScrollView, Animated,
} from 'react-native';
import Video from 'react-native-video';
import {CameraAPI, type CapturedMedia} from '../native/CameraNative';
import {theme} from '../theme';
import {Btn, CloseButton, Segmented, Sheet, ui} from './ui';
import {LOOK_THUMBNAILS} from '../camera/lookThumbnails';
import {CAMERA_LOOK_VARIANTS, usePreviews} from '../studio/samplePreviews';
import {GRADE_INPUTS, GRADE_LOOKS, gradePayload} from '../camera/gradePayload';
import {logProfileFor, pruneMeta} from '../camera/mediaMeta';
import type {FilterPreset} from '../camera/filterPresets';

type Filter = 'all' | 'video' | 'photo';

function formatDuration(ms: number) {
  const t = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}
function formatSize(bytes: number) {
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`;
}
function formatDate(ms: number) {
  const d = new Date(ms);
  return `${d.getDate()}/${d.getMonth() + 1}  ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** One grid tile. Video frames are decoded natively once and cached, so scrolling stays smooth. */
const Tile = React.memo(function Tile({item, size, selected, selecting, onPress, onLongPress}: {
  item: CapturedMedia; size: number; selected: boolean; selecting: boolean;
  onPress: (m: CapturedMedia) => void; onLongPress: (m: CapturedMedia) => void;
}) {
  const [thumb, setThumb] = useState<{uri?: string; durationMs: number} | null>(null);
  useEffect(() => {
    if (!item.isVideo) return;
    let alive = true;
    CameraAPI.getVideoThumbnail(item.uri).then(t => { if (alive) setThumb(t); }).catch(() => {});
    return () => { alive = false; };
  }, [item.uri, item.isVideo]);
  const src = item.isVideo ? thumb?.uri : item.uri;
  const dur = item.durationMs || thumb?.durationMs || 0;
  return (
    <Pressable onPress={() => onPress(item)} onLongPress={() => onLongPress(item)} delayLongPress={300}
      style={({pressed}) => [{width: size, height: size, padding: 1.5}, pressed && {opacity: 0.7}]}>
      <View style={[styles.tile, selected && styles.tileSelected]}>
        {src ? (
          <Image source={{uri: src}} style={StyleSheet.absoluteFill} resizeMode="cover" resizeMethod="resize" />
        ) : (
          <ActivityIndicator color={theme.textFaint} />
        )}
        {item.isVideo && (
          <View style={styles.badge}><Text style={styles.badgeText}>{dur > 0 ? formatDuration(dur) : 'VIDEO'}</Text></View>
        )}
        {selecting && (
          <View style={[styles.check, selected && styles.checkOn]}>{selected && <View style={styles.checkDot} />}</View>
        )}
      </View>
    </Pressable>
  );
});

export function MediaGallery({visible, onClose, onChanged, onOpenStudio}: {visible: boolean; onClose: () => void; onChanged?: () => void; onOpenStudio?: (m: CapturedMedia) => void}) {
  const {width} = useWindowDimensions();
  const [items, setItems] = useState<CapturedMedia[] | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [viewing, setViewing] = useState<CapturedMedia | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmDelete, setConfirmDelete] = useState<CapturedMedia[] | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [gradeOpen, setGradeOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(() => {
    CameraAPI.listCapturedMedia().then(list => {
      setItems(list);
      pruneMeta(list.map(m => m.uri)).catch(() => {});
      // The item open in the viewer may have been deleted in the phone's gallery meanwhile.
      setViewing(v => (v && !list.some(m => m.uri === v.uri) ? null : v));
    }).catch(() => setItems([]));
  }, []);
  useEffect(() => {
    if (visible) load();
    else { setViewing(null); setSelecting(false); setSelected(new Set()); }
  }, [visible, load]);
  // Back from the phone's gallery (or any other app): re-read, so deletions there show up here.
  useEffect(() => {
    if (!visible) return;
    const sub = AppState.addEventListener('change', s => { if (s === 'active') load(); });
    return () => sub.remove();
  }, [visible, load]);

  const showToast = useCallback((m: string) => { setToast(m); setTimeout(() => setToast(null), 2200); }, []);

  const shown = useMemo(() => (items ?? []).filter(m =>
    filter === 'all' ? true : filter === 'video' ? m.isVideo : !m.isVideo), [items, filter]);
  const videos = (items ?? []).filter(m => m.isVideo).length;
  const photos = (items ?? []).length - videos;
  const tileSize = Math.floor(width / 3);

  const toggle = useCallback((m: CapturedMedia) => {
    setSelected(prev => { const n = new Set(prev); n.has(m.uri) ? n.delete(m.uri) : n.add(m.uri); return n; });
  }, []);
  const onTilePress = useCallback((m: CapturedMedia) => (selecting ? toggle(m) : setViewing(m)), [selecting, toggle]);
  const onTileLong = useCallback((m: CapturedMedia) => { setSelecting(true); toggle(m); }, [toggle]);

  const doDelete = async () => {
    const list = confirmDelete ?? [];
    if (!list.length) return;
    setDeleting(true);
    try {
      const ok = await CameraAPI.deleteMedia(list.map(m => m.uri));
      if (ok) {
        const gone = new Set(list.map(m => m.uri));
        setItems(prev => (prev ?? []).filter(m => !gone.has(m.uri)));
        if (viewing && gone.has(viewing.uri)) setViewing(null);
        setSelected(new Set()); setSelecting(false);
        showToast(list.length === 1 ? 'Deleted' : `Deleted ${list.length} items`);
        onChanged?.();
      }
    } catch (e: any) {
      showToast(e?.message ?? 'Could not delete');
    } finally {
      setDeleting(false); setConfirmDelete(null); load();
    }
  };

  const delCount = confirmDelete?.length ?? 0;
  const delVideos = confirmDelete?.filter(m => m.isVideo).length ?? 0;
  const delNoun = delCount === 1 ? (delVideos ? 'video' : 'photo') : 'items';

  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent
      onRequestClose={() => (viewing ? setViewing(null) : selecting ? (setSelecting(false), setSelected(new Set())) : onClose())}>
      <View style={styles.root}>
        <View style={styles.header}>
          <CloseButton onPress={onClose} />
          <Text style={styles.title}>{selecting ? `${selected.size} selected` : 'Media'}</Text>
          {selecting ? (
            <Btn label="Cancel" onPress={() => { setSelecting(false); setSelected(new Set()); }} />
          ) : (
            <Btn label="Select" onPress={() => setSelecting(true)} disabled={!items?.length} />
          )}
        </View>
        <View style={styles.tabs}>
          <Segmented grow value={filter} onChange={setFilter} options={[
            {value: 'all', label: `All  ${(items ?? []).length}`},
            {value: 'video', label: `Videos  ${videos}`},
            {value: 'photo', label: `Photos  ${photos}`},
          ]} />
        </View>
        <Text style={styles.hint}>Synced with your phone's gallery · long-press to select</Text>
        {items === null ? (
          <ActivityIndicator style={{marginTop: 40}} color={theme.primary} />
        ) : shown.length === 0 ? (
          <Text style={styles.empty}>Nothing here yet. Your clips and photos will appear here.</Text>
        ) : (
          <FlatList
            data={shown}
            keyExtractor={m => m.uri}
            numColumns={3}
            extraData={[selecting, selected]}
            renderItem={({item}) => (
              <Tile item={item} size={tileSize} selected={selected.has(item.uri)} selecting={selecting}
                onPress={onTilePress} onLongPress={onTileLong} />
            )}
            initialNumToRender={15}
            windowSize={7}
            removeClippedSubviews
            contentContainerStyle={{paddingBottom: selecting ? 100 : 24}}
          />
        )}
        {selecting && (
          <View style={styles.selectBar}>
            <Text style={styles.selectText}>{selected.size === 0 ? 'Tap items to select' : `${selected.size} selected`}</Text>
            <Btn variant="danger" label="Delete" disabled={selected.size === 0}
              onPress={() => setConfirmDelete((items ?? []).filter(m => selected.has(m.uri)))} />
          </View>
        )}
        {toast && <View style={styles.toast} pointerEvents="none"><Text style={styles.toastText}>{toast}</Text></View>}
      </View>

      {/* Full-screen viewer */}
      <Modal visible={!!viewing} animationType="fade" onRequestClose={() => setViewing(null)} statusBarTranslucent>
        <View style={styles.viewer}>
          {viewing?.isVideo ? (
            <Video source={{uri: viewing.uri}} style={StyleSheet.absoluteFill} resizeMode="contain" controls paused={gradeOpen} />
          ) : viewing ? (
            <Image source={{uri: viewing.uri}} style={StyleSheet.absoluteFill} resizeMode="contain" />
          ) : null}
          <View style={styles.viewerTop} pointerEvents="box-none">
            <CloseButton onPress={() => setViewing(null)} />
            {viewing && <Text style={styles.viewerInfo}>{formatDate(viewing.mtimeMs)}  ·  {formatSize(viewing.bytes)}</Text>}
          </View>
          {viewing && (
            <View style={styles.viewerBottom}>
              <Btn variant="primary" grow label="Apply look" onPress={() => setGradeOpen(true)} />
              {onOpenStudio && <Btn label="LUT Studio" onPress={() => { const m = viewing!; setViewing(null); onClose(); onOpenStudio(m); }} />}
              <Btn variant="danger" label="Delete" onPress={() => setConfirmDelete([viewing])} />
            </View>
          )}
          {toast && <View style={styles.toast} pointerEvents="none"><Text style={styles.toastText}>{toast}</Text></View>}
          {viewing && (
            <GradeSheet visible={gradeOpen} item={viewing} onClose={() => setGradeOpen(false)}
              onSaved={m => { setGradeOpen(false); showToast('Saved as a new copy'); load(); setViewing(m); onChanged?.(); }} />
          )}
          <ConfirmDelete visible={!!confirmDelete && !!viewing} count={delCount} noun={delNoun} busy={deleting}
            onCancel={() => setConfirmDelete(null)} onConfirm={doDelete} />
        </View>
      </Modal>
      <ConfirmDelete visible={!!confirmDelete && !viewing} count={delCount} noun={delNoun} busy={deleting}
        onCancel={() => setConfirmDelete(null)} onConfirm={doDelete} />
    </Modal>
  );
}

function ConfirmDelete({visible, count, noun, busy, onCancel, onConfirm}: {
  visible: boolean; count: number; noun: string; busy: boolean; onCancel: () => void; onConfirm: () => void;
}) {
  return (
    <Sheet visible={visible} onClose={onCancel} bottomInset={20}
      title={count === 1 ? `Delete this ${noun}?` : `Delete ${count} ${noun}?`}
      subtitle="Removed from the app and from your phone's gallery. This can't be undone.">
      <View style={styles.sheetActions}>
        <Btn grow label="Cancel" onPress={onCancel} disabled={busy} />
        <Btn grow variant="danger" label={busy ? 'Deleting…' : 'Delete'} onPress={onConfirm} disabled={busy} />
      </View>
    </Sheet>
  );
}

/** Pick a look (and the LOG curve the clip was shot in), preview it, and save a graded copy. */
function GradeSheet({visible, item, onClose, onSaved}: {
  visible: boolean; item: CapturedMedia; onClose: () => void; onSaved: (m: CapturedMedia) => void;
}) {
  const {width} = useWindowDimensions();
  const [input, setInput] = useState('none');
  const [look, setLook] = useState<FilterPreset>(GRADE_LOOKS[0]);
  // Every look previewed on THIS photo / video, rendered by the grading engine.
  const lookThumbs = usePreviews(CAMERA_LOOK_VARIANTS, `gallery:${item.uri}`, {uri: item.uri, isVideo: item.isVideo, enabled: visible});
  const [preview, setPreview] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [showBefore, setShowBefore] = useState(false);
  const [before, setBefore] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const bar = useRef(new Animated.Value(0)).current;
  const reqId = useRef(0);

  // LOG clips: pre-select the curve they were recorded with.
  useEffect(() => {
    if (!visible) return;
    setError(null); setProgress(null); setShowBefore(false);
    logProfileFor(item.uri).then(p => setInput(p ?? 'none')).catch(() => setInput('none'));
    const id = GRADE_LOOKS[0];
    setLook(id);
    // "Before" = the file as it is (identity grade on standard input).
    CameraAPI.previewLookOnMedia(gradePayload(item, GRADE_LOOKS[0], 'none')).then(setBefore).catch(() => setBefore(null));
  }, [visible, item]);

  useEffect(() => {
    if (!visible) return;
    const id = ++reqId.current;
    setPreviewing(true);
    CameraAPI.previewLookOnMedia(gradePayload(item, look, input))
      .then(u => { if (id === reqId.current) setPreview(u); })
      .catch(e => { if (id === reqId.current) setError(e?.message ?? 'Preview failed'); })
      .finally(() => { if (id === reqId.current) setPreviewing(false); });
  }, [visible, item, look, input]);

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('CineMediaGradeProgress', (e: {progress: number}) => {
      setProgress(e.progress);
      Animated.timing(bar, {toValue: e.progress, duration: 250, useNativeDriver: false}).start();
    });
    return () => sub.remove();
  }, [bar]);

  const identity = input === 'none' && look.id === 'original';
  const saving = progress !== null;
  const save = async () => {
    setError(null); setProgress(0); bar.setValue(0);
    try {
      const m = await CameraAPI.applyLookToMedia(gradePayload(item, look, input));
      setProgress(null);
      onSaved(m);
    } catch (e: any) {
      setProgress(null);
      if (e?.message !== 'Cancelled.') setError(e?.message ?? 'Could not save');
    }
  };
  const close = () => { if (saving) CameraAPI.cancelApplyLook().catch(() => {}); onClose(); };
  const pw = width - 40;

  return (
    <Sheet visible={visible} onClose={close} bottomInset={20} title="Apply look"
      subtitle="Saves a new copy. The original stays untouched.">
      <ScrollView showsVerticalScrollIndicator={false}>
        <View style={[styles.previewBox, {width: pw, height: pw * 0.62}]}>
          {(showBefore ? before : preview) ? (
            <Image source={{uri: (showBefore ? before : preview)!}} style={StyleSheet.absoluteFill} resizeMode="contain" />
          ) : null}
          {previewing && !showBefore && <ActivityIndicator style={StyleSheet.absoluteFill} color={theme.primary} />}
          <Pressable onPressIn={() => setShowBefore(true)} onPressOut={() => setShowBefore(false)} style={styles.beforeBtn}>
            <Text style={styles.beforeText}>{showBefore ? 'BEFORE' : 'HOLD FOR BEFORE'}</Text>
          </Pressable>
        </View>

        <Text style={[ui.section, styles.sectionGap]}>SHOT IN</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <Segmented value={input} onChange={setInput} options={GRADE_INPUTS} />
        </ScrollView>
        <Text style={styles.inputHint}>
          {input === 'none' ? 'Normal colour footage.' : 'LOG footage: converted to Rec.709 first, then the look is applied.'}
        </Text>

        <Text style={[ui.section, styles.sectionGap]}>LOOK</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap: 8, paddingBottom: 4}}>
          {GRADE_LOOKS.map(p => {
            const on = p.id === look.id;
            return (
              <Pressable key={p.id} onPress={() => setLook(p)} style={[styles.lookCard, on && styles.lookCardOn]}>
                {lookThumbs[`look:${p.id}`] ? <Image source={{uri: lookThumbs[`look:${p.id}`]}} style={styles.lookImg} fadeDuration={0} />
                  : LOOK_THUMBNAILS[p.id] ? <Image source={LOOK_THUMBNAILS[p.id]} style={styles.lookImg} /> : <View style={styles.lookImg} />}
                <Text numberOfLines={1} style={[styles.lookName, on && {color: theme.accent}]}>
                  {p.id === 'original' && input !== 'none' ? 'Rec.709' : p.name}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {error && <Text style={styles.error}>{error}</Text>}
        {saving ? (
          <View style={{marginTop: 14, gap: 8}}>
            <View style={styles.progressTrack}>
              <Animated.View style={[styles.progressFill, {width: bar.interpolate({inputRange: [0, 1], outputRange: ['0%', '100%']})}]} />
            </View>
            <View style={styles.sheetActions}>
              <Text style={styles.progressText}>{item.isVideo ? 'Rendering video' : 'Rendering photo'} · {Math.round((progress ?? 0) * 100)}%</Text>
              <Btn label="Cancel" onPress={() => CameraAPI.cancelApplyLook().catch(() => {})} />
            </View>
          </View>
        ) : (
          <View style={[styles.sheetActions, {marginTop: 14}]}>
            <Btn grow variant="primary" disabled={identity}
              label={identity ? 'Pick a look' : `Save ${item.isVideo ? 'video' : 'photo'} with ${look.id === 'original' ? 'Rec.709' : look.name}`}
              onPress={save} />
          </View>
        )}
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: theme.bg},
  header: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 44, paddingHorizontal: 14, paddingBottom: 10},
  title: {color: theme.text, fontSize: 18, fontWeight: '800', letterSpacing: 0.2},
  tabs: {paddingHorizontal: 12, paddingBottom: 6},
  hint: {color: theme.textFaint, fontSize: 11, paddingHorizontal: 14, paddingBottom: 8},
  tile: {flex: 1, backgroundColor: theme.surface2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderRadius: 4},
  tileSelected: {borderWidth: 2, borderColor: theme.primary},
  badge: {position: 'absolute', left: 4, bottom: 4, backgroundColor: 'rgba(0,0,0,0.65)', borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1},
  badgeText: {color: '#fff', fontSize: 10, fontWeight: '700', fontVariant: ['tabular-nums']},
  check: {position: 'absolute', top: 6, right: 6, width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: '#fff',
    backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center'},
  checkOn: {backgroundColor: theme.primary, borderColor: theme.primary},
  checkDot: {width: 8, height: 8, borderRadius: 4, backgroundColor: '#fff'},
  empty: {color: theme.textDim, textAlign: 'center', marginTop: 60, paddingHorizontal: 40, lineHeight: 20},
  selectBar: {position: 'absolute', left: 12, right: 12, bottom: 24, ...ui.panel, flexDirection: 'row', alignItems: 'center'},
  selectText: {flex: 1, color: theme.text, fontSize: 13, fontWeight: '700'},
  viewer: {flex: 1, backgroundColor: '#000'},
  viewerTop: {position: 'absolute', top: 40, left: 14, right: 14, flexDirection: 'row', alignItems: 'center', gap: 12},
  viewerInfo: {color: theme.textDim, fontSize: 12, fontWeight: '600'},
  viewerBottom: {position: 'absolute', left: 14, right: 14, bottom: 150, flexDirection: 'row', gap: 10},
  toast: {position: 'absolute', alignSelf: 'center', bottom: 220, backgroundColor: 'rgba(14,14,16,0.95)', borderRadius: 12,
    paddingHorizontal: 14, paddingVertical: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.lineStrong},
  toastText: {color: theme.text, fontSize: 13, fontWeight: '700'},
  sheetActions: {flexDirection: 'row', alignItems: 'center', gap: 10},
  sectionGap: {marginTop: 14, marginBottom: 8},
  inputHint: {color: theme.textFaint, fontSize: 11, marginTop: 6},
  previewBox: {alignSelf: 'center', backgroundColor: '#000', borderRadius: 12, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: theme.lineStrong},
  beforeBtn: {position: 'absolute', right: 8, bottom: 8, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5},
  beforeText: {color: theme.text, fontSize: 10, fontWeight: '800', letterSpacing: 1},
  lookCard: {width: 76, borderRadius: 10, padding: 3, backgroundColor: theme.surface3, borderWidth: 1.5, borderColor: 'transparent'},
  lookCardOn: {borderColor: theme.accent},
  lookImg: {width: 66, height: 66, borderRadius: 8, backgroundColor: theme.surface2},
  lookName: {color: theme.textDim, fontSize: 11, fontWeight: '700', textAlign: 'center', marginTop: 4},
  error: {color: '#FF6B6B', fontSize: 12, marginTop: 10},
  progressTrack: {height: 6, borderRadius: 3, backgroundColor: theme.surface3, overflow: 'hidden'},
  progressFill: {height: 6, backgroundColor: theme.primary},
  progressText: {flex: 1, color: theme.textDim, fontSize: 12, fontWeight: '700'},
});
