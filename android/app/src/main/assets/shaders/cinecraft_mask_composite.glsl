// Stage 53: GLES 2.0 masked colour-grade fragment shader.
// uGrade = exposure stops, contrast, saturation, temperature; uLook = tint, fade, opacity.
precision highp float;
varying vec2 vTexCoord;
uniform sampler2D uSource;
uniform sampler2D uMask;
uniform vec4 uGrade;
uniform vec3 uLook;
uniform float uInvertMask;
vec3 gradeColor(vec3 c) {
  c *= exp2(clamp(uGrade.x, -5.0, 5.0));
  c = (c - 0.5) * clamp(uGrade.y, 0.0, 3.0) + 0.5;
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(luma), c, clamp(uGrade.z, 0.0, 3.0));
  c.r += uGrade.w * 0.10;
  c.b -= uGrade.w * 0.10;
  c.g += uLook.x * 0.08;
  return mix(c, vec3(0.5), clamp(uLook.y, 0.0, 1.0));
}
void main() {
  vec4 original = texture2D(uSource, vTexCoord);
  float m = texture2D(uMask, vTexCoord).r;
  m = mix(m, 1.0 - m, step(0.5, uInvertMask));
  float alpha = clamp(m * uLook.z, 0.0, 1.0);
  vec3 effected = clamp(gradeColor(original.rgb), 0.0, 1.0);
  gl_FragColor = vec4(mix(original.rgb, effected, alpha), original.a);
}
