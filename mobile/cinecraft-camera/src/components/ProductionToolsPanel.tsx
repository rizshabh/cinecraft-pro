import React, {useMemo, useState} from 'react';
import {View, Text, TextInput, Pressable, StyleSheet} from 'react-native';
import {parseCubeLUT} from '../pro/lut';
import {EXPORT_PROFILES, estimateFileBytes} from '../editor/exportProfiles';
import {createShotCard, type ShotCard} from '../project/shotPlanner';

export function ProductionToolsPanel() {
  const [cubeText, setCubeText] = useState('TITLE \"Identity LUT\"\\nLUT_3D_SIZE 2\\n0 0 0\\n1 0 0\\n0 1 0\\n1 1 0\\n0 0 1\\n1 0 1\\n0 1 1\\n1 1 1');
  const [durationMinutes, setDurationMinutes] = useState('5');
  const [shots, setShots] = useState<ShotCard[]>([]);
  const parsed = useMemo(() => parseCubeLUT(cubeText), [cubeText]);
  const estimatedBytes = useMemo(() => {
    const minutes = Number(durationMinutes);
    if (!Number.isFinite(minutes) || minutes < 0) return null;
    return estimateFileBytes(minutes * 60000, EXPORT_PROFILES[1].videoBitrate, EXPORT_PROFILES[1].audioBitrate);
  }, [durationMinutes]);
  const fmt = (bytes: number) => bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(2)} GB` : `${(bytes / 1024 ** 2).toFixed(0)} MB`;
  return <View style={styles.panel}>
    <Text style={styles.heading}>POST-PRODUCTION WORKSPACE</Text>
    <Text style={styles.sub}>Local project utilities · no account or network required</Text>
    <Text style={styles.label}>3D .CUBE LUT VALIDATOR</Text>
    <Text style={styles.note}>Paste a standard 3D .cube file to validate its title, domain, grid size and RGB table. LUT parsing and trilinear application functions are available to the editing pipeline; this does not yet render a LUT over the live camera preview.</Text>
    <TextInput value={cubeText} onChangeText={setCubeText} multiline autoCapitalize="none" style={styles.input} placeholder="Paste .cube LUT text here" placeholderTextColor="#777" />
    {parsed.lut ? <Text style={styles.good}>VALID · {parsed.lut.title} · {parsed.lut.size}³ · {parsed.lut.data.length / 3} RGB entries</Text> : <Text style={styles.bad}>INVALID · {parsed.error}</Text>}
    <Text style={styles.label}>EXPORT SIZE ESTIMATOR</Text>
    <Text style={styles.note}>Estimate uses the Web 1080p profile bitrates plus 6% container overhead. Actual output depends on encoder rate control and scene complexity.</Text>
    <TextInput value={durationMinutes} onChangeText={setDurationMinutes} keyboardType="decimal-pad" style={styles.singleInput} placeholder="Duration in minutes" placeholderTextColor="#777" />
    <Text style={styles.value}>{estimatedBytes === null ? 'Enter a valid duration' : `Estimated Web 1080p file size: ${fmt(estimatedBytes)}`}</Text>
    {EXPORT_PROFILES.map(profile => <View key={profile.id} style={styles.profile}>
      <Text style={styles.profileTitle}>{profile.title}</Text>
      <Text style={styles.note}>{profile.width}×{profile.height} · {profile.fps} fps · {profile.codec} · {Math.round(profile.videoBitrate / 1000000)} Mbps video</Text>
    </View>)}
    <Text style={styles.label}>SHOT LIST / PRODUCTION PLANNER</Text>
    <Pressable style={styles.action} onPress={() => setShots(old => [...old, createShotCard({scene: String(Math.max(1, old.length + 1)).padStart(2, '0')})])}>
      <Text style={styles.actionText}>＋ ADD SHOT</Text>
    </Pressable>
    {shots.map((shot, index) => <View key={shot.id} style={styles.profile}>
      <Text style={styles.profileTitle}>SCENE {shot.scene} · SHOT {shot.shot}</Text>
      <TextInput value={shot.description} onChangeText={value => setShots(old => old.map((s, i) => i === index ? {...s, description: value} : s))} style={styles.singleInput} placeholder="Shot description" placeholderTextColor="#777" />
      <View style={styles.inline}>
        {(['planned', 'captured', 'select'] as const).map(status => <Pressable key={status} onPress={() => setShots(old => old.map((s, i) => i === index ? {...s, status} : s))} style={[styles.status, shot.status === status && styles.statusActive]}><Text style={styles.note}>{status.toUpperCase()}</Text></Pressable>)}
        <Pressable onPress={() => setShots(old => old.filter((_, i) => i !== index))}><Text style={styles.remove}>REMOVE</Text></Pressable>
      </View>
    </View>)}
    <Text style={styles.note}>The shot list is currently held in screen memory. Persistent project storage, real media import, timeline playback/rendering and final export encoding require the next native media pipeline integration.</Text>
  </View>;
}
const styles = StyleSheet.create({
  panel: {backgroundColor: '#11151a', padding: 12, marginTop: 18, marginBottom: 24, borderWidth: 1, borderColor: '#30343a'},
  heading: {color: '#e8bd72', fontSize: 12, fontWeight: '900', letterSpacing: 1.4},
  sub: {color: '#9aa2ad', fontSize: 10, marginTop: 5, marginBottom: 10},
  label: {color: '#d7a85b', fontSize: 10, fontWeight: '800', marginTop: 13, marginBottom: 6},
  note: {color: '#929aa5', fontSize: 9, lineHeight: 14},
  input: {minHeight: 116, maxHeight: 180, color: '#e8eaed', backgroundColor: '#080a0d', padding: 9, fontSize: 10, textAlignVertical: 'top', marginVertical: 7},
  singleInput: {color: '#f1f2f4', backgroundColor: '#080a0d', padding: 9, fontSize: 11, marginVertical: 6},
  good: {color: '#67d69b', fontSize: 10, fontWeight: '800'},
  bad: {color: '#ff7777', fontSize: 10, fontWeight: '800'},
  value: {color: '#e8bd72', fontSize: 11, fontWeight: '700', marginVertical: 7},
  profile: {backgroundColor: '#1a2027', padding: 9, marginVertical: 3},
  profileTitle: {color: '#e5e8ed', fontSize: 10, fontWeight: '800', marginBottom: 4},
  action: {backgroundColor: '#263746', padding: 10, alignSelf: 'flex-start', marginVertical: 6},
  actionText: {color: '#f3f5f7', fontSize: 10, fontWeight: '800'},
  inline: {flexDirection: 'row', gap: 7, alignItems: 'center', flexWrap: 'wrap'},
  status: {padding: 6, backgroundColor: '#252b32'},
  statusActive: {borderColor: '#d7a85b', borderWidth: 1},
  remove: {color: '#f08080', fontSize: 9, fontWeight: '800', marginLeft: 5},
});
