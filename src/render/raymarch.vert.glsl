varying vec3 vDir;
varying vec3 vFwd;
varying float vP11;
varying vec2 vPz;
varying vec2 vNdc;
varying float vP00;

void main() {
  vP11 = projectionMatrix[1][1];
  vP00 = projectionMatrix[0][0];
  vNdc = position.xy;
  vPz = vec2(projectionMatrix[2][2], projectionMatrix[3][2]);
  mat4 invView = inverse(viewMatrix);
  vec4 near = inverse(projectionMatrix) * vec4(position.xy, -1.0, 1.0);
  vDir = (invView * vec4(near.xyz / near.w, 0.0)).xyz;
  vFwd = (invView * vec4(0.0, 0.0, -1.0, 0.0)).xyz;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
