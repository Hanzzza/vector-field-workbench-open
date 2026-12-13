const P=`
uniform highp sampler2D filamentFront;
float transmitted(float depth) {
  vec2 front = texelFetch(filamentFront, ivec2(gl_FragCoord.xy), 0).rg;
  // One quantisation unit of bias. Soften the hand-off as two strands
  // exchange places, especially where many field lines meet at a pole.
  return 1.0 - front.g * smoothstep(.004, .048, front.r - depth);
}
`;function F(e,r){const t=((e-.5)**2+r*r)**-1.5,i=((e+.5)**2+r*r)**-1.5,o=(e+.5)*i-(e-.5)*t,d=r*(i-t),a=1/Math.hypot(o,d);return[o*a,d*a]}function S(e){let r=0,t=e,i=0;const o=[{x:r,r:t,s:i}];for(let a=0;a<144;++a){const p=Math.hypot(r-.5,t);if(p<.002)break;const s=Math.min(.022+e*.036,p*.16),[x,c]=F(r,t),[m,n]=F(r+s*x/2,t+s*c/2),[h,f]=F(r+s*m/2,t+s*n/2),[u,b]=F(r+s*h,t+s*f);r+=s*(x+2*(m+h)+u)/6,t+=s*(c+2*(n+f)+b)/6,i+=s,o.push({x:r,r:t,s:i})}return o.slice(1).reverse().map(a=>({x:a.x,r:a.r,s:i-a.s})).concat(o.map(a=>({x:-a.x,r:a.r,s:i+a.s})))}function L(e){let r=387;const t=()=>(r=Math.imul(1664525,r)+1013904223>>>0)/4294967296;return Array.from({length:e},(i,o)=>{const d=.028+2.22*((o+t())/e)**1.47;return{points:S(d),angle:o*2.399963+t()*.14,phase:t(),light:.17+.83*t()**2}})}function I(e){const r=e.getExtension("WEBGL_debug_renderer_info"),t=e.getParameter(r?.UNMASKED_RENDERER_WEBGL??e.RENDERER);return/SwiftShader|Basic Render Driver|llvmpipe|softpipe|\bWARP\b|software rasterizer/i.test(t)}const B=`
precision highp float;
uniform mat3 basis;
uniform vec2 origin, resolution;
uniform float scale, distanceToEye, time;
vec2 project(vec3 p) {
  vec2 xy = origin + p.xy * scale / (1.0 - p.z/distanceToEye);
  return xy * 2.0 / resolution - 1.0;
}
`,z=`#version 300 es
${B}
layout(location=0) in vec3 position;
layout(location=1) in vec3 tangent;
layout(location=2) in vec4 strand;
out vec4 track;
out vec3 dye;
out float depthKey;
void main() {
  vec3 p = basis * position;
  vec2 screen = project(p);
  vec2 dir = (project(p + basis * tangent * .002) - screen) * resolution;
  vec2 normal = vec2(-dir.y,dir.x)/max(length(dir), .00001);
  float depth = smoothstep(-1.05,1.05,p.z);
  float w = 1.0 - p.z/distanceToEye;
  float size = (.76 + depth * .52) * (.71 + strand.w * .54) * clamp(1./w,.78,1.38);
  // The opening uses a hand-built perspective camera. Retain its actual
  // homogeneous w so depth and arc length interpolate in world space.
  depthKey = .5 + .2*p.z;
  vec2 ndc = screen + normal * (strand.x * 7.0 * size) / resolution;
  gl_Position = vec4(ndc*w, -.10*p.z, w);
  float r = length(vec3(abs(position.x)-.5,position.yz));
  float fade = (0.16 + .9 * depth) * (1.0 - smoothstep(1.2,2.4,length(position)));
  float heat = exp(-r*2.8);
  vec3 cold = mix(vec3(.085,.22,.98),vec3(.01,.87,1.),smoothstep(.00,.32,heat));
  vec3 hot = mix(vec3(.15,1.,.87),vec3(1.,.63,.08),smoothstep(.30,.69,heat));
  dye = mix(cold,hot,smoothstep(.25,.48,heat));
  dye = mix(dye,vec3(1.,.79,.26),smoothstep(.72,.98,heat));
  track = vec4(strand.xy, strand.z, fade * strand.w);
}
`,C=`#version 300 es
precision highp float;
uniform float time, intro;
in vec4 track;
in vec3 dye;
in float depthKey;
uniform bool writeFront;
${P}
out vec4 rgb;
void main() {
  float d = abs(track.x) * 3.5;
  float energy = track.w;
  float aa = clamp(fwidth(d),.26,1.45);
  if(writeFront) {
    float feather = max(.68, .62*aa);
    float cover = (1.-smoothstep(.86-feather,.86+feather,d))*smoothstep(.015,.24,energy);
    if(cover < .012) discard;
    rgb = vec4(depthKey,cover,0.,1.);
    return;
  }
  float through = transmitted(depthKey);
  float core = through*exp(-d*d*4.7/(.78+.76*aa*aa));
  float skirt = .075*exp(-d*d*.25);
  float offset = track.y - time*(.145+.09*track.z) + track.z*8.;
  float wave = fract(offset*.81+.5)-.5;
  float wake = exp(-abs(wave)*mix(14.,440.,step(0.,wave)));
  float bead = exp(-abs(wave)*370.0);
  float flash = exp(-abs(track.y - (intro*7.6-.1))*8.)*(1.-smoothstep(.39,.82,intro));
  vec3 line = dye * (core + skirt) * (0.49 + wake*1.65 + 1.4*flash);
  vec3 head = mix(dye,vec3(1.),.83) * (bead + .10*flash)
       * (through*exp(-d*d*.64)*3.7 + exp(-d*d*.12)*.58);
  rgb = vec4((line + head) * energy, 1.);
}
`,G=`#version 300 es
${B}
layout(location=0) in vec4 star;
out vec2 uv;
out float kind;
void main(){
  vec3 p = basis*star.xyz;
  uv=vec2(float((gl_VertexID << 1) & 2),float(gl_VertexID & 2)) - 1.;
  kind = star.w;
  float radius = star.w>1. ? min(390.,scale*.52) : (.62+star.w*1.34)*(1.+.2*p.z);
  gl_Position=vec4(project(p) + uv * radius * 2. / resolution,0,1);
}
`,O=`#version 300 es
precision highp float;
in vec2 uv;
in float kind;
out vec4 rgb;
void main(){
  float r = length(uv);
  if (kind<1.) {
    rgb=vec4(vec3(.52,.78,1.)*(.13+.53*kind)*exp(-r*r*3.4),1.);
  } else {
    float ray = exp(-abs(uv.y)*497.)*exp(-r*7.);
    float hot = exp(-r*96.)*2.5;
    vec3 gold = vec3(1.,.55,.082);
    rgb=vec4(gold*(exp(-r*5.65)*.24 + exp(-r*20.)*.59 + ray*.44)
      + vec3(1.,.9,.63)*hot,1.);
  }
}`;function X(e){const r=e.reduce((o,d)=>o+d.points.length*2+2,0)*10,t=new Float32Array(r);let i=0;for(const{points:o,phase:d,light:a,angle:p}of e){const s=Math.cos(p),x=Math.sin(p);for(let c=0;c<o.length;c++){const m=o[c],n=o[Math.max(c-1,0)],h=o[Math.min(c+1,o.length-1)],f=h.x-n.x,u=h.r-n.r,b=Math.hypot(f,u);for(let v=c===0?-1:0;v<(c===o.length-1?3:2);v++)t.set([m.x,m.r*s,m.r*x,f/b,u*s/b,u*x/b,v<=0?-1:1,m.s,d,a],i),i+=10}}return t}function H(e,r){const t=[];function i(n,h,f,u,b=!1){const v=e.createProgram();t.push(()=>e.deleteProgram(v));for(const[E,l]of[[e.VERTEX_SHADER,n],[e.FRAGMENT_SHADER,h]]){const y=e.createShader(E);e.shaderSource(y,l),e.compileShader(y),e.attachShader(v,y),e.deleteShader(y)}if(e.linkProgram(v),!e.getProgramParameter(v,e.LINK_STATUS))throw new Error(e.getProgramInfoLog(v)||"Shader link failed");const _=e.createVertexArray(),A=e.createBuffer();t.push(()=>{e.deleteBuffer(A),e.deleteVertexArray(_)}),e.bindVertexArray(_),e.bindBuffer(e.ARRAY_BUFFER,A),e.bufferData(e.ARRAY_BUFFER,f,e.STATIC_DRAW);const w=u.reduce((E,l)=>E+l);let D=0;u.forEach((E,l)=>{e.enableVertexAttribArray(l),e.vertexAttribPointer(l,E,e.FLOAT,!1,w*4,D*4),b&&e.vertexAttribDivisor(l,1),D+=E});const T=["basis","origin","resolution","scale","distanceToEye","time","intro"].map(E=>e.getUniformLocation(v,E)),U=e.getUniformLocation(v,"writeFront");return(E,l,y,k,N=!1)=>{e.useProgram(v),e.uniform1i(U,N?1:0),e.bindVertexArray(_),e.uniformMatrix3fv(T[0],!1,E.basis),e.uniform2fv(T[1],E.origin),e.uniform2f(T[2],y,k),e.uniform1f(T[3],E.scale),e.uniform1f(T[4],E.distance),e.uniform1f(T[5],l.time),e.uniform1f(T[6],l.intro),b?e.drawArraysInstanced(e.TRIANGLE_STRIP,0,4,f.length/w):e.drawArrays(e.TRIANGLE_STRIP,0,f.length/w)}}const o=[.5,0,0,2,-.5,0,0,2];for(let n=1;n<1850;n++){const h=n*137.508,f=.23+Math.sqrt(n)*.066,u=Math.sin(n*17.95)*2.13;o.push(Math.sin(h)*f,Math.cos(h)*f,u,.5+.49*Math.sin(n*1001.7))}const d=i(z,C,X(r),[3,3,4]),a=i(G,O,new Float32Array(o),[4],!0),p=e.createFramebuffer(),s=e.createTexture(),x=e.createRenderbuffer();let c=0,m=0;return e.bindTexture(e.TEXTURE_2D,s),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MIN_FILTER,e.NEAREST),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MAG_FILTER,e.NEAREST),e.bindTexture(e.TEXTURE_2D,null),t.push(()=>{e.deleteFramebuffer(p),e.deleteRenderbuffer(x),e.deleteTexture(s)}),e.blendFunc(e.ONE,e.ONE),{render(n,h,f,u){e.bindFramebuffer(e.FRAMEBUFFER,p),(c!==e.drawingBufferWidth||m!==e.drawingBufferHeight)&&(c=e.drawingBufferWidth,m=e.drawingBufferHeight,e.bindTexture(e.TEXTURE_2D,s),e.texImage2D(e.TEXTURE_2D,0,e.RG8,c,m,0,e.RG,e.UNSIGNED_BYTE,null),e.framebufferTexture2D(e.FRAMEBUFFER,e.COLOR_ATTACHMENT0,e.TEXTURE_2D,s,0),e.bindRenderbuffer(e.RENDERBUFFER,x),e.renderbufferStorage(e.RENDERBUFFER,e.DEPTH_COMPONENT16,c,m),e.framebufferRenderbuffer(e.FRAMEBUFFER,e.DEPTH_ATTACHMENT,e.RENDERBUFFER,x)),e.viewport(0,0,c,m),e.bindTexture(e.TEXTURE_2D,null),e.disable(e.BLEND),e.enable(e.DEPTH_TEST),e.clearColor(0,0,0,0),e.clear(e.COLOR_BUFFER_BIT|e.DEPTH_BUFFER_BIT),d(n,h,f,u,!0),e.bindFramebuffer(e.FRAMEBUFFER,null),e.disable(e.DEPTH_TEST),e.enable(e.BLEND),e.bindTexture(e.TEXTURE_2D,s),e.clearColor(.021,.038,.061,1),e.clear(e.COLOR_BUFFER_BIT),d(n,h,f,u),a(n,h,f,u)},dispose:()=>{t.forEach(n=>n()),e.isContextLost()||e.getExtension("WEBGL_lose_context")?.loseContext()}}}let R,M;self.onmessage=({data:e})=>{if("surface"in e){R=e.surface;const p=R.getContext("webgl2",{alpha:!1,antialias:!1,depth:!1,powerPreference:"default"});if(!p||I(p)){p?.getExtension("WEBGL_lose_context")?.loseContext(),self.postMessage("fallback");return}R.addEventListener("webglcontextlost",()=>self.postMessage("fallback"),{once:!0}),M=H(p,L(376)),self.postMessage("ready");return}const{view:r,pose:t,w:i,h:o,width:d,height:a}=e;(R.width!==d||R.height!==a)&&(R.width=d,R.height=a),M.render(r,t,i,o),self.postMessage("drawn")};
