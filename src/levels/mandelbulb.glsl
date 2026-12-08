uniform float uPower;
uniform vec2 uPhase;
uniform vec4 uPhaseCS;
uniform float uJulia;
uniform vec3 uJuliaC;
uniform vec2 uRotCS;

#define PERT 2
uniform int uRefValid;
uniform vec3 uRefZ[PERT + 1];
uniform vec3 uRefZlo[PERT + 1];
uniform vec4 uRefTrig[PERT];
uniform vec3 uRefRad[PERT];

const vec2 TILT = vec2(0.8775826, 0.4794255);

float g_iter;

vec2 cmul(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }

vec2 cpowi(vec2 a, int m) {
  vec2 r = (m & 1) != 0 ? a : vec2(1.0, 0.0);
  a = cmul(a, a);
  if ((m & 2) != 0) r = cmul(r, a);
  if (m >= 4) {
    a = cmul(a, a);
    if ((m & 4) != 0) r = cmul(r, a);
    if (m >= 8) {
      a = cmul(a, a);
      if ((m & 8) != 0) r = cmul(r, a);
      if (m >= 16) r = cmul(r, cmul(a, a));
    }
  }
  return r;
}
float powi(float x, int m) {
  float r = (m & 1) != 0 ? x : 1.0;
  x *= x;
  if ((m & 2) != 0) r *= x;
  if (m >= 4) {
    x *= x;
    if ((m & 4) != 0) r *= x;
    if (m >= 8) {
      x *= x;
      if ((m & 8) != 0) r *= x;
      if (m >= 16) r *= x * x;
    }
  }
  return r;
}

float log1pS(float x) { return abs(x) < 1e-2 ? x * (1.0 - x * (0.5 - x * (1.0 / 3.0 - x * 0.25))) : log(1.0 + x); }
float expm1S(float x) { return abs(x) < 1e-2 ? x * (1.0 + x * (0.5 + x * (1.0 / 6.0 + x / 24.0))) : exp(x) - 1.0; }
float sinS(float a) { float a2 = a * a; return abs(a) < 0.1 ? a * (1.0 - a2 / 6.0 * (1.0 - a2 / 20.0)) : sin(a); }
float atan2S(float y, float x) {
  if (x > 0.0 && abs(y) < 0.1 * x) { float s = y / x, s2 = s * s; return s * (1.0 - s2 * (1.0 / 3.0 - s2 * 0.2)); }
  return atan(y, x);
}

vec3 pertStep(int k, vec3 d, float n, bool frac) {
  vec3 Z = uRefZ[k];
  float r = uRefRad[k].x, rho = uRefRad[k].y, R = uRefRad[k].z;
  vec3 z = Z + d;
  float rz = length(z);
  float rhoz = length(z.xz);
  float dr = (2.0 * dot(Z, d) + dot(d, d)) / (rz + r);
  float drho = (2.0 * (Z.x * d.x + Z.z * d.z) + d.x * d.x + d.z * d.z) / (rhoz + rho);
  float a = n * atan2S(Z.y * drho - rho * d.y, Z.y * z.y + rho * rhoz);
  float b = atan2S(Z.z * d.x - Z.x * d.z, Z.z * z.z + Z.x * z.x);
  if (frac) {
    float raw = atan(z.x, z.z) - atan(Z.x, Z.z);
    b += 6.2831853 * floor((raw - b) / 6.2831853 + 0.5);
  }
  b *= n;
  vec4 tr = uRefTrig[k];
  float ha = sinS(0.5 * a), hb = sinS(0.5 * b);
  float ca = -2.0 * ha * ha, sa = sinS(a);
  float cb = -2.0 * hb * hb, sb = sinS(b);
  float dsT = tr.x * ca + tr.y * sa, dcT = tr.y * ca - tr.x * sa;
  float dsP = tr.z * cb + tr.w * sb, dcP = tr.w * cb - tr.z * sb;
  float dR = R * expm1S(n * log1pS(dr / r));
  float sT = tr.x + dsT, cT = tr.y + dcT, sP = tr.z + dsP, cP = tr.w + dcP;
  return vec3(dR * sT * sP + R * (dsT * sP + tr.x * dsP),
              dR * cT + R * dcT,
              dR * sT * cP + R * (dsT * cP + tr.x * dcP));
}

float mapDE(vec3 q, out vec4 trap) {
  vec3 d = vec3(q.x, TILT.x * q.y + TILT.y * q.z, -TILT.y * q.y + TILT.x * q.z);
  d = vec3(uRotCS.x * d.x + uRotCS.y * d.z, d.y, -uRotCS.y * d.x + uRotCS.x * d.z);
  float n = uPower;
  int m = int(floor(n + 1e-4));
  float f = max(n - float(m), 0.0);
  bool frac = f > 1e-4;
  vec3 z = uRefZ[0] + (uRefZlo[0] + d);
  vec3 c = mix(z, uJuliaC, uJulia);
  float dr = 1.0;
  float r = length(z);
  trap = vec4(abs(z), dot(z, z));
  g_iter = 0.0;

  int start = 0;
  if (uRefValid == 1) {
    vec3 dc = d * (1.0 - uJulia);
    for (int k = 0; k < PERT; k++) {
      if (k >= uIter || r > 2.0) break;
      r = max(r, 1e-12);
      float rn1 = powi(r, m - 1);
      if (frac) rn1 *= pow(r, f);
      dr = n * rn1 * dr + (1.0 - uJulia);
      d = pertStep(k, d, n, frac) + dc;
      z = uRefZ[k + 1] + (uRefZlo[k + 1] + d);
      trap = min(trap, vec4(abs(z), dot(z, z)));
      r = length(z);
      g_iter += 1.0;
      start = k + 1;
    }
  }

  for (int j = 0; j < MAX_ITER; j++) {
    int i = j + start;
    if (i >= uIter || r > 2.0) break;
    r = max(r, 1e-12);
    float rho = length(z.xz);
    vec2 a = vec2(z.y, rho) / r;
    vec2 b = rho > 1e-20 ? vec2(z.z, z.x) / rho : vec2(1.0, 0.0);
    float rn1;
    if (m == 8 && !frac) {
      a = cmul(a, a); a = cmul(a, a); a = cmul(a, a);
      b = cmul(b, b); b = cmul(b, b); b = cmul(b, b);
      float r2 = r * r, r4 = r2 * r2;
      rn1 = r4 * r2 * r;
    } else {
      vec2 a0 = a, b0 = b;
      a = cpowi(a0, m);
      b = cpowi(b0, m);
      rn1 = powi(r, m - 1);
      if (frac) {
        float fa = f * atan(a0.y, a0.x), fb = f * atan(b0.y, b0.x);
        a = cmul(a, vec2(cos(fa), sin(fa)));
        b = cmul(b, vec2(cos(fb), sin(fb)));
        rn1 *= pow(r, f);
      }
    }
    a = cmul(a, uPhaseCS.xy);
    b = cmul(b, uPhaseCS.zw);
    z = (rn1 * r) * vec3(a.y * b.y, a.x, a.y * b.x) + c;
    dr = n * rn1 * dr + (1.0 - uJulia);
    trap = min(trap, vec4(abs(z), dot(z, z)));
    r = length(z);
    g_iter += 1.0;
  }
  return 0.5 * log(max(r, 1e-12)) * r / dr;
}
