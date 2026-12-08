import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  View, Text, Pressable, StyleSheet, Modal, FlatList, Image, ActivityIndicator, useWindowDimensions,
} from 'react-native';
import Video from 'react-native-video';
import {CameraAPI, type CapturedMedia} from '../native/CameraNative';

const ACCENT = '#FFC53D';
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
  return `${d.getDate()}/${d.getMonth() + 1} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** One grid tile. Video frames are decoded natively once and cached, so scrolling stays smooth. */
const Tile = React.memo(function Tile({item, size, onPress}: {item: CapturedMedia; size: number; onPress: (m: CapturedMedia) => void}) {
  const [thumb, setThumb] = useState<{uri?: string; durationMs: number} | null>(null);
  useEffect(() => {
    if (!item.isVideo) return;
    let alive = true;
    CameraAPI.getVideoThumbnail(item.path).then(t => { if (alive) setThumb(t); }).catch(() => {});
    return () => { alive = false; };
  }, [item.path, item.isVideo]);
  const src = item.isVideo ? thumb?.uri : item.uri;
  return (
    <Pressable onPress={() => onPress(item)} style={({pressed}) => [{width: size, height: size, padding: 1.5}, pressed && {opacity: 0.7}]}>
      <View style={styles.tile}>
        {src ? (
          <Image source={{uri: src}} style={StyleSheet.absoluteFill} resizeMode="cover" resizeMethod="resize" />
        ) : (
          <ActivityIndicator color="#555" />
        )}
        {item.isVideo && (
          <View style={styles.durationBadge}>
            <Text style={styles.durationText}>▶ {thumb ? formatDuration(thumb.durationMs) : ''}</Text>
          </View>
        )}
      </View>
    </Pressable>
  );
});

export function MediaGallery({visible, onClose}: {visible: boolean; onClose: () => void}) {
  const {width} = useWindowDimensions();
  const [items, setItems] = useState<CapturedMedia[] | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [viewing, setViewing] = useState<CapturedMedia | null>(null);

  const load = useCallback(() => {
    CameraAPI.listCapturedMedia().then(setItems).catch(() => setItems([]));
  }, []);
  useEffect(() => { if (visible) load(); else setViewing(null); }, [visible, load]);

  const shown = useMemo(() => (items ?? []).filter(m =>
    filter === 'all' ? true : filter === 'video' ? m.isVideo : !m.isVideo), [items, filter]);
  const videos = (items ?? []).filter(m => m.isVideo).length;
  const photos = (items ?? []).length - videos;
  const tileSize = Math.floor(width / 3);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={() => (viewing ? setViewing(null) : onClose())} statusBarTranslucent>
      <View style={styles.root}>
        <View style={styles.header}>
          <Pressable onPress={onClose} hitSlop={12} style={styles.headerBtn}>
            <Text style={styles.headerBtnText}>✕</Text>
          </Pressable>
          <Text style={styles.title}>CineCraft Media</Text>
          <View style={styles.headerBtn} />
        </View>
        <View style={styles.tabs}>
          {([['all', `ALL ${(items ?? []).length}`], ['video', `VIDEOS ${videos}`], ['photo', `PHOTOS ${photos}`]] as [Filter, string][]).map(([key, label]) => (
            <Pressable key={key} onPress={() => setFilter(key)} style={[styles.tab, filter === key && styles.tabActive]}>
              <Text style={[styles.tabText, filter === key && styles.tabTextActive]}>{label}</Text>
            </Pressable>
          ))}
        </View>
        {items === null ? (
          <ActivityIndicator style={{marginTop: 40}} color={ACCENT} />
        ) : shown.length === 0 ? (
          <Text style={styles.empty}>Nothing here yet — your clips and photos will appear here.</Text>
        ) : (
          <FlatList
            data={shown}
            keyExtractor={m => m.path}
            numColumns={3}
            renderItem={({item}) => <Tile item={item} size={tileSize} onPress={setViewing} />}
            initialNumToRender={15}
            windowSize={7}
            removeClippedSubviews
          />
        )}
      </View>

      {/* Full-screen viewer */}
      <Modal visible={!!viewing} animationType="fade" onRequestClose={() => setViewing(null)} statusBarTranslucent>
        <View style={styles.viewer}>
          {viewing?.isVideo ? (
            <Video source={{uri: viewing.uri}} style={StyleSheet.absoluteFill} resizeMode="contain" controls paused={false} />
          ) : viewing ? (
            <Image source={{uri: viewing.uri}} style={StyleSheet.absoluteFill} resizeMode="contain" />
          ) : null}
          <View style={styles.viewerBar} pointerEvents="box-none">
            <Pressable onPress={() => setViewing(null)} hitSlop={12} style={styles.headerBtn}>
              <Text style={styles.headerBtnText}>✕</Text>
            </Pressable>
            {viewing && (
              <Text style={styles.viewerInfo}>{formatDate(viewing.mtimeMs)}  ·  {formatSize(viewing.bytes)}</Text>
            )}
          </View>
        </View>
      </Modal>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: '#000'},
  header: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 44, paddingHorizontal: 14, paddingBottom: 8},
  headerBtn: {width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)'},
  headerBtnText: {color: '#fff', fontSize: 16, fontWeight: '700'},
  title: {color: '#fff', fontSize: 17, fontWeight: '800', letterSpacing: 0.4},
  tabs: {flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingBottom: 10},
  tab: {paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.06)'},
  tabActive: {backgroundColor: ACCENT},
  tabText: {color: 'rgba(255,255,255,0.7)', fontSize: 11, fontWeight: '800', letterSpacing: 0.8},
  tabTextActive: {color: '#000'},
  tile: {flex: 1, backgroundColor: '#111', alignItems: 'center', justifyContent: 'center', overflow: 'hidden'},
  durationBadge: {position: 'absolute', left: 4, bottom: 4, backgroundColor: 'rgba(0,0,0,0.65)', borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1},
  durationText: {color: '#fff', fontSize: 10, fontWeight: '700', fontVariant: ['tabular-nums']},
  empty: {color: 'rgba(255,255,255,0.5)', textAlign: 'center', marginTop: 60, paddingHorizontal: 40, lineHeight: 20},
  viewer: {flex: 1, backgroundColor: '#000'},
  viewerBar: {position: 'absolute', top: 40, left: 14, right: 14, flexDirection: 'row', alignItems: 'center', gap: 12},
  viewerInfo: {color: 'rgba(255,255,255,0.8)', fontSize: 12, fontWeight: '600'},
});
