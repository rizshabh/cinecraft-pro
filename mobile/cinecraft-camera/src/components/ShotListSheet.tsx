/**
 * The shot list sheet: the production slate, every planned shot, and the takes recorded for each.
 * "Film this" makes a shot active; from then on every photo or clip the camera saves is its next take.
 */
import React, {useState} from 'react';
import {Pressable, Share, StyleSheet, Text, TextInput, View} from 'react-native';
import {theme} from '../theme';
import {Btn, Row, SectionLabel, Segmented, Sheet} from './ui';
import {
  LENSES, MOVEMENTS, ShotCard, ShotList, activeShot, addShot, moveShot, nextTake, progress, removeShot, removeTake,
  setActive, shotReport, toggleGood, updateShot,
} from '../project/shotPlanner';

const STATUS: Record<ShotCard['status'], {label: string; color: string}> = {
  planned: {label: 'PLANNED', color: theme.textFaint},
  captured: {label: 'CAPTURED', color: theme.c.sky},
  select: {label: 'SELECT', color: theme.ok},
};

function Field({label, value, onChange, placeholder, numeric, wide}: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string; numeric?: boolean; wide?: boolean;
}) {
  return (
    <View style={[s.field, wide && {flexBasis: '100%'}]}>
      <Text style={s.fieldLabel}>{label}</Text>
      <TextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={theme.textFaint}
        keyboardType={numeric ? 'number-pad' : 'default'} style={s.input} accessibilityLabel={label} />
    </View>
  );
}

export function ShotListSheet({visible, onClose, list, onChange, bottomInset, recording}: {
  visible: boolean; onClose: () => void; list: ShotList; onChange: (l: ShotList) => void; bottomInset: number; recording: boolean;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [slateOpen, setSlateOpen] = useState(false);
  const active = activeShot(list);
  const p = progress(list);
  const setSlate = (k: keyof ShotList['slate'], v: string) => onChange({...list, slate: {...list.slate, [k]: v}});

  const add = () => {
    const next = addShot(list);
    onChange(next);
    setOpen(next.shots[next.shots.length - 1].id);
  };
  const share = () => { Share.share({title: list.slate.projectTitle || 'Shot list', message: shotReport(list)}).catch(() => {}); };

  return (
    <Sheet visible={visible} onClose={onClose} title="Shot list" scroll bottomInset={bottomInset}
      subtitle={p.total ? `${p.captured} of ${p.total} shots captured · ${p.takes} takes · ${p.selects} selects` : 'Plan your shots, then film them one by one'}>
      <View style={s.body}>
        {active ? (
          <View style={s.activeCard}>
            <Text style={s.activeLabel}>FILMING NOW</Text>
            <Text style={s.activeSlate}>SC {active.scene} · SH {active.shot} · TK {nextTake(active)}</Text>
            {active.description ? <Text style={s.dim} numberOfLines={2}>{active.description}</Text> : null}
            <View style={s.rowGap}>
              <Btn label="Stop using the slate" onPress={() => onChange(setActive(list, null))} disabled={recording} />
            </View>
          </View>
        ) : p.total ? <Text style={s.dim}>Tap “Film this” on a shot: every photo or clip you save becomes its next take.</Text> : null}

        <Pressable onPress={() => setSlateOpen(v => !v)} style={s.sectionHead} accessibilityRole="button" accessibilityLabel="Production slate">
          <SectionLabel>PRODUCTION</SectionLabel>
          <Text style={s.dim} numberOfLines={1}>{list.slate.projectTitle || 'Title, director, location'}  {slateOpen ? '▴' : '▾'}</Text>
        </Pressable>
        {slateOpen && (
          <View style={s.fields}>
            <Field label="TITLE" value={list.slate.projectTitle} onChange={v => setSlate('projectTitle', v)} wide />
            <Field label="DIRECTOR" value={list.slate.director} onChange={v => setSlate('director', v)} />
            <Field label="CAMERA" value={list.slate.cameraOperator} onChange={v => setSlate('cameraOperator', v)} />
            <Field label="LOCATION" value={list.slate.location} onChange={v => setSlate('location', v)} />
            <Field label="DATE" value={list.slate.date} onChange={v => setSlate('date', v)} placeholder={new Date().toLocaleDateString()} />
            <Field label="NOTES" value={list.slate.notes} onChange={v => setSlate('notes', v)} wide />
          </View>
        )}

        <View style={s.sectionHead}>
          <SectionLabel>SHOTS</SectionLabel>
          <View style={s.rowGap}>
            {p.total > 0 && <Btn label="Share report" onPress={share} />}
            <Btn label="+ Add shot" variant="primary" onPress={add} />
          </View>
        </View>
        {!p.total && <Text style={s.empty}>No shots yet. Add the first one: scene, shot, what happens, lens and movement.</Text>}

        {list.shots.map((shot, i) => {
          const isOpen = open === shot.id;
          const isActive = list.activeId === shot.id;
          const st = STATUS[shot.status];
          const upd = (patch: Partial<ShotCard>) => onChange(updateShot(list, shot.id, patch));
          return (
            <View key={shot.id} style={[s.card, isActive && s.cardActive]}>
              <Pressable onPress={() => setOpen(isOpen ? null : shot.id)} style={s.cardHead} accessibilityRole="button"
                accessibilityLabel={`Scene ${shot.scene} shot ${shot.shot}, ${st.label.toLowerCase()}, ${shot.takes.length} takes`}>
                <View style={s.badge}><Text style={s.badgeText}>{shot.scene}/{shot.shot}</Text></View>
                <View style={{flex: 1}}>
                  <Text style={s.title} numberOfLines={1}>{shot.description || 'No description'}</Text>
                  <Text style={s.meta} numberOfLines={1}>{shot.lens} · {shot.movement} · {shot.frameRate} fps · {shot.takes.length} {shot.takes.length === 1 ? 'take' : 'takes'}</Text>
                </View>
                <Text style={[s.status, {color: st.color}]}>{st.label}</Text>
              </Pressable>
              <View style={s.rowGap}>
                <Btn label={isActive ? 'Filming' : 'Film this'} active={isActive} onPress={() => onChange(setActive(list, shot.id))} disabled={recording} grow />
                <Btn label={isOpen ? 'Done' : 'Edit'} onPress={() => setOpen(isOpen ? null : shot.id)} />
              </View>
              {isOpen && (
                <View style={s.edit}>
                  <View style={s.fields}>
                    <Field label="SCENE" value={shot.scene} onChange={v => upd({scene: v})} />
                    <Field label="SHOT" value={shot.shot} onChange={v => upd({shot: v})} />
                    <Field label="WHAT HAPPENS" value={shot.description} onChange={v => upd({description: v})} wide placeholder="e.g. Wide: she crosses the street" />
                  </View>
                  <Row label="LENS"><Segmented value={shot.lens} onChange={v => upd({lens: v})} options={LENSES.map(l => ({value: l, label: l}))} /></Row>
                  <View style={s.chips}>
                    {MOVEMENTS.map(m => (
                      <Pressable key={m} onPress={() => upd({movement: m})} style={[s.chip, shot.movement === m && s.chipOn]}
                        accessibilityRole="button" accessibilityState={{selected: shot.movement === m}}>
                        <Text style={[s.chipText, shot.movement === m && s.chipTextOn]}>{m}</Text>
                      </Pressable>
                    ))}
                  </View>
                  <Row label="FPS"><Segmented value={shot.frameRate} onChange={v => upd({frameRate: v})}
                    options={[24, 25, 30, 48, 60, 120].map(f => ({value: f, label: String(f)}))} /></Row>
                  <View style={s.fields}><Field label="NOTES" value={shot.notes} onChange={v => upd({notes: v})} wide /></View>

                  {shot.takes.length > 0 && <SectionLabel>TAKES · TAP TO CIRCLE THE GOOD ONES</SectionLabel>}
                  {shot.takes.map(t => (
                    <View key={t.n} style={s.take}>
                      <Pressable onPress={() => onChange(toggleGood(list, shot.id, t.n))} style={[s.takeBtn, t.good && s.takeGood]}
                        accessibilityRole="button" accessibilityLabel={`Take ${t.n}${t.good ? ', circled' : ''}`}>
                        <Text style={[s.takeText, t.good && {color: theme.ok}]}>TK {t.n}</Text>
                      </Pressable>
                      <Text style={[s.meta, {flex: 1}]}>
                        {t.isVideo ? 'Video' : 'Photo'}{t.durationMs ? ` · ${Math.round(t.durationMs / 1000)}s` : ''} · {new Date(t.at).toLocaleTimeString()}
                      </Text>
                      <Pressable onPress={() => onChange(removeTake(list, shot.id, t.n))} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Remove take ${t.n} from the list`}>
                        <Text style={s.remove}>Remove</Text>
                      </Pressable>
                    </View>
                  ))}
                  {shot.takes.length > 0 && <Text style={s.hint}>Removing a take only takes it off this list; the file stays in your gallery.</Text>}

                  <View style={s.rowGap}>
                    <Btn label="↑" onPress={() => onChange(moveShot(list, shot.id, -1))} disabled={i === 0} />
                    <Btn label="↓" onPress={() => onChange(moveShot(list, shot.id, 1))} disabled={i === list.shots.length - 1} />
                    <View style={{flex: 1}} />
                    <Btn label="Delete shot" variant="danger" disabled={recording && isActive}
                      onPress={() => { onChange(removeShot(list, shot.id)); setOpen(null); }} />
                  </View>
                </View>
              )}
            </View>
          );
        })}
      </View>
    </Sheet>
  );
}

const s = StyleSheet.create({
  body: {gap: 12, paddingBottom: 8},
  dim: {color: theme.textDim, fontSize: 12},
  empty: {color: theme.textDim, fontSize: 13, lineHeight: 19},
  hint: {color: theme.textFaint, fontSize: 11},
  rowGap: {flexDirection: 'row', gap: 8, alignItems: 'center'},
  sectionHead: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 4},
  activeCard: {borderRadius: theme.radius, padding: 12, gap: 6, backgroundColor: theme.accentSoft, borderWidth: 1, borderColor: theme.accent},
  activeLabel: {color: theme.accent, fontSize: 10, fontWeight: '800', letterSpacing: 1.4},
  activeSlate: {color: theme.text, fontSize: 20, fontWeight: '800', fontVariant: ['tabular-nums'], letterSpacing: 0.5},
  fields: {flexDirection: 'row', flexWrap: 'wrap', gap: 8},
  field: {flexGrow: 1, flexBasis: '45%', gap: 4},
  fieldLabel: {color: theme.textFaint, fontSize: 10, fontWeight: '800', letterSpacing: 1.2},
  input: {color: theme.text, fontSize: 14, backgroundColor: theme.surface3, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8},
  card: {borderRadius: theme.radius, padding: 12, gap: 10, backgroundColor: theme.surface2, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.line},
  cardActive: {borderColor: theme.accent, borderWidth: 1},
  cardHead: {flexDirection: 'row', alignItems: 'center', gap: 10},
  badge: {minWidth: 46, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 8, backgroundColor: theme.surface3, alignItems: 'center'},
  badgeText: {color: theme.text, fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums']},
  title: {color: theme.text, fontSize: 14, fontWeight: '700'},
  meta: {color: theme.textDim, fontSize: 12},
  status: {fontSize: 10, fontWeight: '800', letterSpacing: 1},
  edit: {gap: 10, paddingTop: 4, borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.line},
  chips: {flexDirection: 'row', flexWrap: 'wrap', gap: 6},
  chip: {paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: theme.surface3},
  chipOn: {backgroundColor: theme.selected},
  chipText: {color: theme.textDim, fontSize: 12, fontWeight: '700'},
  chipTextOn: {color: '#FFFFFF'},
  take: {flexDirection: 'row', alignItems: 'center', gap: 10},
  takeBtn: {paddingHorizontal: 10, paddingVertical: 6, borderRadius: 16, borderWidth: 1.5, borderColor: theme.lineStrong},
  takeGood: {borderColor: theme.ok},
  takeText: {color: theme.text, fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums']},
  remove: {color: theme.textFaint, fontSize: 12, fontWeight: '700'},
});
