import {contrastRatio,meetsCaptionContrast,validateCaptionStyle} from './captionAccessibility';
describe('caption accessibility',()=>{
 test('white on black passes WCAG AA',()=>{expect(meetsCaptionContrast('#FFFFFF','#000000')).toBe(true);});
 test('black on white contrast is 21',()=>{expect(contrastRatio('#000000','#FFFFFF')).toBeCloseTo(21);});
 test('caption style rejects invalid colours',()=>{expect(validateCaptionStyle({fontSize:24,foreground:'red',background:'#000000',outlineWidth:1,safeBottom:.1}).length).toBeGreaterThan(0);});
});
