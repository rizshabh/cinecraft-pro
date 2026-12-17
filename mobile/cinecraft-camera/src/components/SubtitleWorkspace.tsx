import React, {useEffect, useMemo, useState} from 'react';
import {View, Text, TextInput, Pressable, StyleSheet} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import RNFS from 'react-native-fs';
import {normalizeSubtitleCues, serializeSrt, type SubtitleCue} from '../editor/titlesSubtitles';

interface Props {projectId: string; durationMs: number;}
const keyFor = (id: string) => `@cinecraft/subtitles/v1/${id}`;
const makeId = () => `cue-${Date.now()}-${Math.random().toString(36).slice(2,7)}`;
const seconds = (ms:number) => (ms/1000).toFixed(2);
const parseSeconds = (v:string) => Math.max(0, Number(v)*1000);

export function SubtitleWorkspace({projectId, durationMs}:Props) {
  const [cues,setCues]=useState<SubtitleCue[]>([]);
  const [hydrated,setHydrated]=useState(false);
  const [status,setStatus]=useState('Loading subtitle track…');
  const [exportBusy,setExportBusy]=useState(false);
  useEffect(()=>{
    let active=true;
    setHydrated(false);
    AsyncStorage.getItem(keyFor(projectId)).then(raw=>{
      if(!active)return;
      let loadMessage='Subtitle track ready.';
      if(raw){
        try{
          const parsed=JSON.parse(raw);
          if(Array.isArray(parsed)) setCues(normalizeSubtitleCues(parsed));
          else setCues([]);
        }catch{setCues([]);loadMessage='Saved subtitle data was invalid; a clean track is available.';}
      }else setCues([]);
      setHydrated(true);
      setStatus(loadMessage);
    }).catch(()=>{if(active){setCues([]);setHydrated(true);setStatus('Subtitle storage unavailable; changes remain in memory.');}});
    return ()=>{active=false;};
  },[projectId]);
  useEffect(()=>{
    if(!hydrated)return;
    let active=true;
    const timer=setTimeout(()=>{
      AsyncStorage.setItem(keyFor(projectId),JSON.stringify(cues))
        .then(()=>{if(active)setStatus(`Saved ${cues.length} subtitle cue(s).`);})
        .catch(()=>{if(active)setStatus('Could not save subtitles. Check app storage.');});
    },250);
    return ()=>{active=false;clearTimeout(timer);};
  },[cues,hydrated,projectId]);
  const ordered=useMemo(()=>[...cues].sort((a,b)=>a.startMs-b.startMs),[cues]);
  const update=(id:string,patch:Partial<SubtitleCue>)=>setCues(old=>old.map(c=>c.id===id?{...c,...patch}:c));
  const add=()=>{
    const limit=Number.isFinite(durationMs)&&durationMs>0?durationMs:3000;
    const preferred=ordered.length?ordered[ordered.length-1].endMs:0;
    const start=Math.min(Math.max(0,limit-1000),preferred);
    const end=Math.min(limit,Math.max(start+100,Math.min(start+3000,limit)));
    setCues(old=>[...old,{id:makeId(),startMs:start,endMs:end,text:'Your subtitle'}]);
  };
  const exportSrt=async()=>{
    setExportBusy(true);
    try{
      const valid=normalizeSubtitleCues(cues);
      if(!valid.length)throw new Error('Add at least one subtitle cue before exporting.');
      const content=serializeSrt(valid);
      const path=`${RNFS.DocumentDirectoryPath}/CineCraft-${projectId}-subtitles.srt`;
      await RNFS.writeFile(path,content,'utf8');
      setStatus(`SRT saved: ${path}`);
    }catch(error:any){setStatus(error?.message??'Unable to export SRT.');}
    finally{setExportBusy(false);}
  };
  return <View style={styles.panel}>
    <Text style={styles.heading}>SUBTITLES · SRT</Text>
    <Text style={styles.note}>Create and edit timed subtitle cues. Cues are saved per project and can be exported as a standalone .srt file. They are not yet burned into the MP4 video or muxed as a selectable subtitle stream.</Text>
    <View style={styles.row}>
      <Pressable disabled={!hydrated} style={styles.button} onPress={add}><Text style={styles.buttonText}>＋ ADD CUE</Text></Pressable>
      <Pressable disabled={!hydrated||!cues.length||exportBusy} style={styles.button} onPress={exportSrt}><Text style={styles.buttonText}>{exportBusy?'EXPORTING…':'EXPORT .SRT'}</Text></Pressable>
    </View>
    {!ordered.length?<Text style={styles.note}>No subtitle cues yet.</Text>:ordered.map((cue,index)=><View key={cue.id} style={styles.cue}>
      <Text style={styles.cueTitle}>CUE {index+1}</Text>
      <View style={styles.row}>
        <View style={styles.timeField}><Text style={styles.note}>START (SEC)</Text><TextInput value={seconds(cue.startMs)} keyboardType="decimal-pad" onChangeText={v=>update(cue.id,{startMs:parseSeconds(v)})} style={styles.input}/></View>
        <View style={styles.timeField}><Text style={styles.note}>END (SEC)</Text><TextInput value={seconds(cue.endMs)} keyboardType="decimal-pad" onChangeText={v=>update(cue.id,{endMs:parseSeconds(v)})} style={styles.input}/></View>
        <Pressable onPress={()=>setCues(old=>old.filter(x=>x.id!==cue.id))}><Text style={styles.remove}>DELETE</Text></Pressable>
      </View>
      <TextInput value={cue.text} onChangeText={text=>update(cue.id,{text})} multiline style={styles.textarea} placeholder="Subtitle text" placeholderTextColor="#737b85"/>
    </View>)}
    <Text style={styles.status}>{status}</Text>
  </View>;
}
const styles=StyleSheet.create({
 panel:{backgroundColor:'#101419',borderWidth:1,borderColor:'#303741',padding:12,marginTop:12},
 heading:{color:'#e8bd72',fontSize:10,fontWeight:'900',letterSpacing:1.2},
 note:{color:'#929aa5',fontSize:9,lineHeight:14,marginVertical:5},
 row:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:7,marginVertical:5},
 button:{backgroundColor:'#263746',paddingVertical:8,paddingHorizontal:10,borderRadius:4},
 buttonText:{color:'#eef1f4',fontSize:9,fontWeight:'800'},
 cue:{backgroundColor:'#1b222a',padding:9,marginTop:6},
 cueTitle:{color:'#d7a85b',fontSize:9,fontWeight:'900'},
 timeField:{minWidth:90,flex:1},
 input:{backgroundColor:'#080b0e',color:'#fff',padding:6,fontSize:10,marginTop:3},
 textarea:{minHeight:48,backgroundColor:'#080b0e',color:'#fff',padding:7,fontSize:11,textAlignVertical:'top'},
 remove:{color:'#f08080',fontSize:9,fontWeight:'900',padding:8},
 status:{color:'#d7a85b',fontSize:9,marginTop:7},
});
