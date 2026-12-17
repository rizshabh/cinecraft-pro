struct Params { amount: f32 }

// CineCraft Pro "Mint 400": a colourist grade in the display encoding, extended
// past white rather than clipped. White balance and exposure in light, then a
// bounded S-curve, a split-tone push, and a matte black and soft white.
fn effect(uv: vec2<f32>) -> vec4<f32> {
    let c = sample(uv);
    var lin = from_display(c.rgb);
    var v = to_display(lin * vec3<f32>(0.9964, 1.0084, 0.9964) * 1.071773);
    let x = clamp(v, vec3<f32>(0.0), vec3<f32>(1.0));
    v = v + -0.05 * (x * x * (3.0 - 2.0 * x) - x);
    let w = clamp(v, vec3<f32>(0.0), vec3<f32>(1.0));
    v = v + vec3<f32>(0.0, 0.0, 0.0) * (1.0 - w) * (1.0 - w) + vec3<f32>(-0.01, 0.01, 0.02) * w * w;
    v = 0.04 + v * 0.96;
    return vec4<f32>(mix(c.rgb, v, params.amount / 100.0), c.a);
}
