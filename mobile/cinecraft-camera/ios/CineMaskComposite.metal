#include <metal_stdlib>
using namespace metal;

// Stage 53: Metal compute colour-grade kernel with mask-controlled blending.
kernel void cineMaskedColorGrade(
  texture2d<float, access::read> source [[texture(0)]],
  texture2d<float, access::read> maskTexture [[texture(1)]],
  texture2d<float, access::write> output [[texture(2)]],
  constant float4 &grade [[buffer(0)]], // exposure stops, contrast, saturation, temperature
  constant float3 &look [[buffer(1)]],  // tint, fade, opacity
  constant uint &invertMask [[buffer(2)]],
  uint2 gid [[thread_position_in_grid]]
) {
  if(gid.x>=output.get_width() || gid.y>=output.get_height()) return;
  float4 original=source.read(gid);
  float m=maskTexture.read(gid).r;
  if(invertMask!=0) m=1.0-m;
  float3 c=original.rgb*exp2(clamp(grade.x,-5.0,5.0));
  c=(c-0.5)*clamp(grade.y,0.0,3.0)+0.5;
  float luma=dot(c,float3(0.2126,0.7152,0.0722));
  c=mix(float3(luma),c,clamp(grade.z,0.0,3.0));
  c.r+=grade.w*0.10;c.b-=grade.w*0.10;c.g+=look.x*0.08;
  c=mix(c,float3(0.5),clamp(look.y,0.0,1.0));
  output.write(float4(mix(original.rgb,clamp(c,0.0,1.0),clamp(m*look.z,0.0,1.0)),original.a),gid);
}
