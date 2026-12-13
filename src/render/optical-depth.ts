// RG8 stores the linear depth and the coverage of the closest filament.
// Hardware depth testing picks the winner per pixel. Do not treat a halo
// as a solid surface or the transparent skirt will cut holes in its neighbours.
export const opticalDepth = `
uniform highp sampler2D filamentFront;
float transmitted(float depth) {
  vec2 front = texelFetch(filamentFront, ivec2(gl_FragCoord.xy), 0).rg;
  // One quantisation unit of bias. Soften the hand-off as two strands
  // exchange places, especially where many field lines meet at a pole.
  return 1.0 - front.g * smoothstep(.004, .048, front.r - depth);
}
`
