precision highp float;
varying vec2 vUv;
uniform vec3 uKeyDir;

#define PI 3.14159265

vec3 hash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx) * 2.0 - 1.0;
}

float noise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(dot(hash33(i), f), dot(hash33(i + vec3(1, 0, 0)), f - vec3(1, 0, 0)), u.x),
                 mix(dot(hash33(i + vec3(0, 1, 0)), f - vec3(0, 1, 0)), dot(hash33(i + vec3(1, 1, 0)), f - vec3(1, 1, 0)), u.x), u.y),
             mix(mix(dot(hash33(i + vec3(0, 0, 1)), f - vec3(0, 0, 1)), dot(hash33(i + vec3(1, 0, 1)), f - vec3(1, 0, 1)), u.x),
                 mix(dot(hash33(i + vec3(0, 1, 1)), f - vec3(0, 1, 1)), dot(hash33(i + vec3(1, 1, 1)), f - vec3(1, 1, 1)), u.x), u.y), u.z);
}

float fbm(vec3 p) {
  float a = 0.5;
  float s = 0.0;
  for (int i = 0; i < 7; i++) {
    s += a * noise(p);
    p = p * 2.03 + vec3(1.7, 9.2, 4.1);
    a *= 0.5;
  }
  return s;
}

void main() {
  float phi = (vUv.x - 0.5) * 2.0 * PI;
  float theta = (1.0 - vUv.y) * PI;
  vec3 d = vec3(sin(theta) * cos(phi), cos(theta), sin(theta) * sin(phi));

  vec3 q = d * 2.2;
  vec3 warp = vec3(fbm(q + 3.1), fbm(q + 7.7), fbm(q + 1.3));
  float n1 = fbm(q + warp * 1.6);
  float n2 = fbm(q * 2.3 - warp);
  float band = pow(max(0.0, 1.0 - abs(dot(d, normalize(vec3(0.3, 1.0, -0.2)))) * 1.3), 2.0);
  float nearKey = pow(max(0.0, dot(d, uKeyDir)), 3.0);

  float dens = smoothstep(-0.05, 0.6, n1) * (0.25 + 0.75 * band + 0.8 * nearKey);
  vec3 c1 = vec3(0.16, 0.05, 0.30);
  vec3 c2 = vec3(0.02, 0.10, 0.22);
  vec3 c3 = vec3(0.45, 0.12, 0.28);
  vec3 col = mix(c2, c1, smoothstep(-0.2, 0.5, n2)) * dens;
  col += c3 * pow(max(n1, 0.0), 3.0) * (0.4 + nearKey) * 1.5;
  col += vec3(0.6, 0.45, 0.7) * nearKey * 0.08;
  col *= 0.35 + 0.65 * smoothstep(-0.3, 0.2, fbm(q * 3.1 + 11.0));
  col = max(col, vec3(0.004, 0.003, 0.008));
  gl_FragColor = vec4(col * 0.8, 1.0);
}
