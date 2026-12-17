struct Params { amount: f32 }

// CineCraft Pro "Hollywood Gold": a colourist grade in the display encoding, extended
// past white rather than clipped. White balance and exposure in light, then a
// bounded S-curve, a split-tone push, and a matte black and soft white.
fn effect(uv: vec2<f32>) -> vec4<f32> {
    let c = sample(uv);
    var lin = from_display(c.rgb);
    var v = to_display(lin * vec3<f32>(1.0495, 1.0, 0.9505) * 1.0);
    let x = clamp(v, vec3<f32>(0.0), vec3<f32>(1.0));
    v = v + 0.15 * (x * x * (3.0 - 2.0 * x) - x);
    let w = clamp(v, vec3<f32>(0.0), vec3<f32>(1.0));
    v = v + vec3<f32>(0.0, 0.0, 0.0) * (1.0 - w) * (1.0 - w) + vec3<f32>(0.04, 0.02, -0.04) * w * w;
    v = 0.0 + v * 0.96;
    return vec4<f32>(mix(c.rgb, v, params.amount / 100.0), c.a);
}
