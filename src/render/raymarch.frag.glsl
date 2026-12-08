precision highp float;

#define MAX_STEPS 320
#define MAX_ITER 24
#define PI 3.14159265
#define TAU 6.28318531

varying vec3 vDir;
varying vec3 vFwd;
varying float vP11;
varying vec2 vPz;
varying vec2 vNdc;
varying float vP00;

uniform vec3 uPlayer;
uniform float uLocalPerMetre;
uniform float uViewHeight;
uniform float uTime;

uniform int uSteps;
uniform int uIter;
uniform int uAOSamples;
uniform float uDetail;
uniform float uMinEps;
uniform float uBound;
uniform int uShadows;

uniform vec3 uPalA, uPalB, uPalC, uPalD;
uniform int uCustom;
uniform vec3 uCol1, uCol2, uCol3;
uniform int uColorBy;
uniform float uColorShift;
uniform vec3 uGlowColor;
uniform float uGlowIntensity;
uniform float uNebulosity;
uniform float uGlowWidth;
uniform float uFogScale;
uniform vec3 uKeyDir;
uniform float uExposure;

uniform sampler2D uBgTex;
uniform float uBgIntensity;
uniform float uStars;

uniform float uVignette;
uniform float uWarn;
uniform float uNearFade;

uniform sampler2D uPre;
uniform int uPreOn;
uniform vec2 uPreRes;
uniform float uPreOffset;
uniform int uPreSteps;

//#include-level

vec3 palette(float t) {
  if (uCustom == 1) {
    float f = fract(t);
    float k = f * 3.0;
    vec3 c = k < 1.0 ? mix(uCol1, uCol2, k) : (k < 2.0 ? mix(uCol2, uCol3, k - 1.0) : mix(uCol3, uCol1, k - 2.0));
    return c;
  }
  vec3 c = clamp(uPalA + uPalB * cos(TAU * (uPalC * t + uPalD)), 0.0, 1.0);
  return c * c;
}

float colorParam(vec4 trap, vec3 p) {
  float t;
  if (uColorBy == 0) t = 0.9 * trap.y + 0.45 * trap.z + 0.06 * log2(trap.w + 1e-6);
  else if (uColorBy == 1) t = length(uPlayer + p) * 1.4;
  else t = g_iter / float(uIter) * 1.5;
  return t + uColorShift;
}

vec2 dirToEquirect(vec3 d) {
  return vec2(atan(d.z, d.x) / TAU + 0.5, 1.0 - acos(clamp(d.y, -1.0, 1.0)) / PI);
}

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

vec3 hash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}

vec3 stars(vec3 rd, float pixAngle) {
  vec3 acc = vec3(0.0);
  for (int layer = 0; layer < 2; layer++) {
    float scale = layer == 0 ? 220.0 : 520.0;
    float density = (layer == 0 ? 0.004 : 0.007) * uStars;
    vec3 p = rd * scale;
    vec3 id = floor(p);
    float h = hash13(id + float(layer) * 17.0);
    if (h < density) {
      vec3 sp = id + 0.2 + 0.6 * hash33(id);
      vec3 sd = normalize(sp);
      float ang = length(cross(rd, sd));
      float size = pixAngle * (layer == 0 ? 1.1 : 0.8);
      float core = exp(-(ang * ang) / (size * size));
      float hh = h / density;
      float tw = 0.55 + 0.45 * sin(uTime * (0.7 + 2.3 * hh) + hh * 61.0);
      vec3 tint = mix(vec3(0.75, 0.82, 1.0), vec3(1.0, 0.85, 0.7), fract(hh * 7.3));
      acc += tint * core * tw * (layer == 0 ? 1.6 : 0.7) * (0.12 + 2.5 * hh * hh * hh * hh);
    }
  }
  return acc;
}

vec3 background(vec3 rd, float pixAngle) {
  vec3 col = textureLod(uBgTex, dirToEquirect(rd), 0.0).rgb * uBgIntensity;
  return col + stars(rd, pixAngle);
}

vec3 ambient(vec3 n) {
  return textureLod(uBgTex, dirToEquirect(n), 5.0).rgb * uBgIntensity;
}

vec3 calcNormal(vec3 p, float h) {
  const vec2 k = vec2(1.0, -1.0);
  vec4 t;
  return normalize(k.xyy * mapDE(p + k.xyy * h, t) + k.yyx * mapDE(p + k.yyx * h, t) +
                   k.yxy * mapDE(p + k.yxy * h, t) + k.xxx * mapDE(p + k.xxx * h, t));
}

float calcAO(vec3 p, vec3 n, float len) {
  float occ = 0.0;
  float w = 1.0;
  float wsum = 0.0;
  vec4 tr;
  float inv = 1.0 / float(uAOSamples);
  for (int i = 1; i <= 4; i++) {
    if (i > uAOSamples) break;
    float h = len * float(i) * inv;
    occ += (h - mapDE(p + n * h, tr)) * w;
    wsum += w;
    w *= 0.65;
  }
  return clamp(1.0 - 1.6 * (2.34 / wsum) * occ / len, 0.0, 1.0);
}

float softShadow(vec3 ro, vec3 rd, float tmin, float tmax) {
  float res = 1.0;
  float t = tmin;
  vec4 trap;
  for (int i = 0; i < 48; i++) {
    float h = mapDE(ro + rd * t, trap);
    res = min(res, 10.0 * h / t);
    t += clamp(h, tmin * 0.5, tmax * 0.1);
    if (res < 0.01 || t > tmax) break;
  }
  return clamp(res, 0.0, 1.0);
}

vec2 sphereHit(vec3 ro, vec3 rd, float r) {
  float b = dot(ro, rd);
  float c = dot(ro, ro) - r * r;
  float h = b * b - c;
  if (h < 0.0) return vec2(-1.0);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

void accumulateHaze(float d, float stepLen, vec3 p, vec4 trap, inout float gSum, inout float gPar, inout float trans) {
  float w = exp(-max(d, 0.0) / uGlowWidth);
  float dtau = w * min(stepLen, uGlowWidth) / uGlowWidth;
  float wt = dtau * trans;
  gSum += wt;
  gPar += wt * colorParam(trap, p);
  trans *= exp(-dtau * (0.25 + 0.9 * uNebulosity));
}

#ifdef CONE_PASS

void main() {
  vec3 rd = normalize(vDir);
  vec3 eyeRel = cameraPosition * uLocalPerMetre;
  vec3 ro = uPlayer + eyeRel;
  float k = 0.55 * length(vec2(2.0 / (uPreRes.x * vP00), 2.0 / (uPreRes.y * vP11)));
  float gSum = 0.0, gPar = 0.0, trans = 1.0;
  float t = 0.0;
  vec2 bt = sphereHit(ro, rd, uBound);
  if (bt.y <= 0.0 || uNearFade <= 0.0) {
    t = 1e9;
  } else {
    t = max(bt.x, 0.0);
    vec4 trap;
    for (int i = 0; i < 160; i++) {
      if (i >= uPreSteps) break;
      vec3 p = eyeRel + rd * t;
      float d = mapDE(p, trap) * 0.5;
      float r = k * t;
      if (d < 4.0 * r + uMinEps) break;
      float s = (d - r) / (1.0 + k);
      accumulateHaze(d * 2.0, s, p, trap, gSum, gPar, trans);
      t += s;
      if (t > bt.y) { t = 1e9; break; }
      if (trans < 0.02) { t = 1e9; break; }
    }
  }
  gl_FragColor = vec4(log2(t), gSum, gPar, trans);
}

#else

vec3 renderPixel(vec3 rd, vec3 eyeRel, vec3 ro, float pixAngle, out float depth) {
  vec3 col = vec3(0.0);
  vec3 glow = vec3(0.0);
  bool hit = false;
  float trans = 1.0;
  depth = 1.0;

  vec2 bt = sphereHit(ro, rd, uBound);
  if (bt.y > 0.0 && uNearFade > 0.0) {
    float t = max(bt.x, 0.0);
    float tEnd = bt.y;
    float pixEps = pixAngle * uDetail;
    vec4 trap = vec4(0.0);
    float gSum = 0.0;
    float gPar = 0.0;
    if (uPreOn == 1) {
      vec2 uv = clamp(vNdc * 0.5 + 0.5, 0.0, 0.99999);
      vec2 cell = floor(uv * uPreRes);
      vec4 pre = texelFetch(uPre, ivec2(cell) + ivec2(int(uPreOffset), 0), 0);
      t = max(t, exp2(pre.x) * 0.99);
      vec2 hc = clamp(uv * uPreRes, vec2(0.5), uPreRes - 0.5);
      vec4 hz = texture(uPre, vec2(hc.x + uPreOffset, hc.y) / vec2(textureSize(uPre, 0)));
      gSum = hz.y;
      gPar = hz.z;
      trans = hz.w;
    }
    float d = 1e9;
    float eps = uMinEps;
    bool escaped = t > tEnd;

    for (int i = 0; i < MAX_STEPS; i++) {
      if (i >= uSteps || escaped) break;
      vec3 p = eyeRel + rd * t;
      d = mapDE(p, trap);
      eps = max(pixEps * t, uMinEps) * (1.0 + float(i) * 0.01);
      accumulateHaze(d, d * 0.9, p, trap, gSum, gPar, trans);
      if (d < eps) { hit = true; break; }
      if (trans < 0.02) break;
      t += d * 0.9;
      if (t > tEnd) { escaped = true; break; }
    }
    if (!hit && !escaped && trans >= 0.02) hit = true;

    if (gSum > 0.0) glow = palette(gPar / gSum + 0.15) * (gSum / (1.0 + 0.3 * gSum));

    float fogRaw = 1.0 - exp(-t / uFogScale);
    float fog = fogRaw * 0.85;
    vec3 fogCol = fogRaw > 0.004
      ? textureLod(uBgTex, dirToEquirect(rd), 3.0).rgb * (uBgIntensity * 0.2) + uGlowColor * (0.008 * uGlowIntensity)
      : vec3(0.0);
    if (hit && fogRaw > 0.97) {
      col = mix(palette(colorParam(trap, eyeRel + rd * t)) * 0.3, fogCol, fog) * trans;
    } else if (hit) {
      vec3 p = eyeRel + rd * t;
      vec3 n = calcNormal(p, max(eps, uMinEps * 2.0));
      float ndv = clamp(-dot(n, rd), 0.0, 1.0);

      float trapOcc = clamp(sqrt(trap.w) * 1.3, 0.0, 1.0);
      float ao = calcAO(p, n, max(t * 0.04, uMinEps * 8.0));
      float occ = ao * mix(0.55, 1.0, trapOcc);

      float tc = colorParam(trap, p);
      vec3 base = palette(tc);
      float key = clamp(dot(n, uKeyDir), 0.0, 1.0);
      if (uShadows == 1 && key > 0.0) key *= softShadow(p + n * eps * 2.0, uKeyDir, eps * 4.0, uBound * 2.0);
      float fill = clamp(0.5 - 0.5 * dot(n, uKeyDir), 0.0, 1.0);
      float rim = pow(1.0 - ndv, 4.0);
      float spec = pow(clamp(dot(n, normalize(uKeyDir - rd)), 0.0, 1.0), 24.0) * key * 0.6;

      vec3 lin = vec3(1.0, 0.96, 0.9) * 1.7 * key * occ
               + uGlowColor * 0.22 * fill * occ
               + (0.06 + ambient(n) * 1.2) * occ;
      vec3 surf = base * lin + vec3(0.5) * spec * occ + uGlowColor * rim * 0.3 * occ;
      float deep = 1.0 - ao;
      surf += palette(tc + 0.35) * deep * deep * uGlowIntensity * (0.25 + 0.75 * uNebulosity);
      surf = mix(surf, fogCol, fog);
      col = surf * trans;
    }
    if (hit) {
      float zView = -(t / uLocalPerMetre) * dot(rd, normalize(vFwd));
      float ndcZ = (vPz.x * zView + vPz.y) / -zView;
      depth = clamp(0.5 * ndcZ + 0.5, 0.0, 1.0);
    }

    glow *= uGlowIntensity * (0.1 + 0.9 * uNebulosity) * 0.35;
    glow = mix(glow, glow * uGlowColor * 2.0, 0.35);
  }

  if (!hit) col = background(rd, pixAngle) * trans;
  return col + glow;
}

void main() {
  vec3 rd = normalize(vDir);
  vec3 eyeRel = cameraPosition * uLocalPerMetre;
  vec3 ro = uPlayer + eyeRel;
  float pixAngle = 2.0 / (vP11 * uViewHeight);

  float depth;
  vec3 col = renderPixel(rd, eyeRel, ro, pixAngle, depth);
  col *= uNearFade;

  float cosA = dot(rd, normalize(vFwd));
  float edge = 1.0 - smoothstep(0.35, 0.85, cosA);
  col *= 1.0 - uVignette * edge;
  col += vec3(0.25, 0.08, 0.35) * uWarn * edge;

  col = aces(col * uExposure);
#ifdef LOW_RES
  gl_FragColor = vec4(col, depth);
#else
  gl_FragColor = vec4(col, 1.0);
  gl_FragDepth = depth;
#endif
  #include <colorspace_fragment>
}

#endif
