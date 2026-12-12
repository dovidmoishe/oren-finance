package finance.oren.glass

/**
 * Oren's own liquid-glass lens (AGSL, Android 13+). The backdrop arrives already blurred
 * as `content`. Near the rounded edge the shader samples from further inside, so the
 * backdrop bends like light through a thick pane, with a small per-channel spread. It adds
 * a tint for legibility and a thin rim lit from the top left. Outside the shape it returns
 * transparent, so the shader is also the mask.
 */
internal const val LENS_SHADER = """
uniform shader content;
uniform float2 size;
uniform float2 origin;
uniform float radius;
uniform float refraction;
uniform float edge;
uniform half4 tint;
uniform float rim;

float roundRect(float2 p, float2 halfSize, float r) {
  float2 q = abs(p) - halfSize + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

half4 main(float2 coord) {
  float2 halfSize = size * 0.5;
  float2 p = coord - origin - halfSize;
  float d = roundRect(p, halfSize, radius);
  float coverage = clamp(0.5 - d, 0.0, 1.0);
  if (coverage <= 0.0) {
    return half4(0.0);
  }

  float2 grad = float2(
    roundRect(p + float2(1.0, 0.0), halfSize, radius) - roundRect(p - float2(1.0, 0.0), halfSize, radius),
    roundRect(p + float2(0.0, 1.0), halfSize, radius) - roundRect(p - float2(0.0, 1.0), halfSize, radius)
  );
  float2 n = grad / max(length(grad), 0.0001);

  // 0 at the rim, 1 once we are `edge` px inside: the lens only bends near the edge.
  float depth = clamp(-d / edge, 0.0, 1.0);
  float bend = (1.0 - depth) * (1.0 - depth) * refraction;
  float2 shift = n * bend;

  half3 color = half3(
    content.eval(coord - shift * 1.12).r,
    content.eval(coord - shift).g,
    content.eval(coord - shift * 0.88).b
  );
  half alpha = content.eval(coord - shift).a;

  color = mix(color, tint.rgb, tint.a);
  alpha = max(alpha, tint.a);

  float rimBand = 1.0 - smoothstep(0.0, 2.0, -d);
  float lit = 0.35 + 0.65 * clamp(dot(n, normalize(float2(-0.55, -0.85))), 0.0, 1.0);
  float sheen = (1.0 - smoothstep(0.0, edge * 1.6, -d)) * 0.06;
  color += half3(rim * rimBand * lit + sheen);

  return half4(min(color, half3(1.0)) * coverage, alpha * coverage);
}
"""
