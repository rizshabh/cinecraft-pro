import React, {useCallback, useEffect, useState} from 'react';
import {View, Text, Pressable, StyleSheet, ActivityIndicator, Platform, NativeModules} from 'react-native';
import {CameraAPI} from '../native/CameraNative';
import {getNativeExportCapabilities} from '../editor/nativeVideoExport';
import {getNativeGpuMaskCapabilities, releaseNativeGpuMaskResources} from '../editor/nativeGpuMaskRenderer';

type Item={name:string;available:boolean;detail:string};
export function RuntimeDiagnosticsPanel(){
 const [items,setItems]=useState<Item[]>([]);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('Run a device check to inspect linked native modules.');
 const [gpuRelease,setGpuRelease]=useState('');
 const refresh=useCallback(async()=>{
  setBusy(true);setMessage('Checking native runtime…');
  const next:Item[]=[];
  const add=(name:string,available:boolean,detail:string)=>next.push({name,available,detail});
  try{
   const camera=await CameraAPI.getCapabilities();
   add('Camera capture',!!camera?.cameras?.length,`${camera?.cameras?.length??0} camera(s) reported · ${camera?.codecs?.join(', ')||'no codecs reported'}`);
  }catch(e:any){add('Camera capture',false,e?.message??'Native camera module unavailable.');}
  try{
   const exp=await getNativeExportCapabilities();
   add('MP4 encoder',!!exp.available,`${exp.platform} · ${exp.videoCodecs?.join(', ')||'no video codecs'} · ${exp.note}`);
  }catch(e:any){add('MP4 encoder',false,e?.message??'Encoder capability check failed.');}
  try{
   const gpu=await getNativeGpuMaskCapabilities();
   add('GPU mask renderer',!!gpu.available,`${gpu.backend} · ${gpu.note}`);
  }catch(e:any){add('GPU mask renderer',false,e?.message??'GPU capability check failed.');}
  const decoder=NativeModules.CineMediaDecode;
  const decodeReady=!!decoder&&['open','readNextVideo','readNextAudio','close'].every(k=>typeof decoder[k]==='function');
  add('Media decoder',decodeReady,decodeReady?'Open/read/close bridge methods are linked.':'Native decoder bridge is missing one or more required methods.');
  const cameraModule=NativeModules.CineCamera;
  add('Camera native bridge',!!cameraModule, cameraModule?'CineCamera module is registered.':'CineCamera module is not registered.');
  setItems(next);setMessage(`Checked ${next.length} subsystems on ${Platform.OS}. A linked module does not prove that a physical device supports every mode.`);
  setBusy(false);
 },[]);
 useEffect(()=>{refresh();},[refresh]);
 const release=async()=>{
  try{const ok=await releaseNativeGpuMaskResources();setGpuRelease(ok?'Native GPU resources released.':'No releasable GPU module was available.');}
  catch(e:any){setGpuRelease(e?.message??'GPU release failed.');}
 };
 return <View style={styles.panel}>
  <Text style={styles.heading}>DEVICE & NATIVE RUNTIME CHECK</Text>
  <Text style={styles.note}>This checks bridge availability and reported capabilities. It is not a substitute for a real camera recording, playback, thermal or export test.</Text>
  <View style={styles.row}>
   <Pressable disabled={busy} onPress={refresh} style={styles.button}><Text style={styles.buttonText}>{busy?'CHECKING…':'REFRESH DEVICE CHECK'}</Text></Pressable>
   <Pressable disabled={busy} onPress={release} style={styles.button}><Text style={styles.buttonText}>RELEASE GPU CACHE</Text></Pressable>
  </View>
  {busy?<ActivityIndicator color="#d7a85b"/>:items.map(item=><View key={item.name} style={styles.item}>
   <View style={styles.row}><View style={[styles.dot,{backgroundColor:item.available?'#67d69b':'#e47d72'}]}/><Text style={styles.itemTitle}>{item.name}</Text><Text style={[styles.state,{color:item.available?'#67d69b':'#e47d72'}]}>{item.available?'LINKED':'UNAVAILABLE'}</Text></View>
   <Text style={styles.note}>{item.detail}</Text>
  </View>)}
  <Text style={styles.status}>{message}</Text>
  {gpuRelease?<Text style={styles.status}>{gpuRelease}</Text>:null}
 </View>;
}
const styles=StyleSheet.create({
 panel:{backgroundColor:'#101419',borderWidth:1,borderColor:'#303741',padding:12,marginTop:14,marginBottom:18},
 heading:{color:'#e8bd72',fontSize:10,fontWeight:'900',letterSpacing:1.2},
 note:{color:'#929aa5',fontSize:9,lineHeight:14,marginVertical:4},
 row:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:7,marginVertical:4},
 button:{backgroundColor:'#263746',paddingVertical:8,paddingHorizontal:10,borderRadius:4},
 buttonText:{color:'#eef1f4',fontSize:8,fontWeight:'800'},
 item:{backgroundColor:'#1b222a',padding:8,marginTop:5},
 dot:{width:7,height:7,borderRadius:4},
 itemTitle:{color:'#eef1f4',fontSize:9,fontWeight:'800',flex:1},
 state:{fontSize:8,fontWeight:'900'},
 status:{color:'#d7a85b',fontSize:9,lineHeight:14,marginTop:7},
});
