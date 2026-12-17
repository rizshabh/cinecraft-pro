import {serializeSrt,activeTextOverlays,normalizeSubtitleCues} from './titlesSubtitles';
describe('titles and subtitles',()=>{
 test('SRT uses comma milliseconds',()=>{expect(serializeSrt([{id:'1',startMs:1000,endMs:2500,text:'Hello'}])).toContain('00:00:01,000 --> 00:00:02,500');});
 test('overlays are active only inside time range',()=>{expect(activeTextOverlays([{id:'x',text:'x',startMs:0,endMs:10,x:.5,y:.5,fontSize:24,opacity:1,safeArea:true}],10)).toHaveLength(0);});
 test('overlapping cues are rejected',()=>{expect(()=>normalizeSubtitleCues([{id:'1',startMs:0,endMs:10,text:'a'},{id:'2',startMs:9,endMs:20,text:'b'}])).toThrow();});
});
