// Natural Earth geography; the surface styling is illustrative, not climate data.
export type GlobeView = { lon: number; lat: number; zoom: number };
export type GlobeTile = { id: string; bbox: number[] };
const radians = Math.PI / 180;

export function projectPoint(lon: number, lat: number, view: GlobeView) {
  const lambda = (lon - view.lon) * radians, phi = lat * radians, tilt = view.lat * radians;
  const x = Math.cos(phi) * Math.sin(lambda);
  const y = Math.sin(phi) * Math.cos(tilt) - Math.cos(phi) * Math.cos(lambda) * Math.sin(tilt);
  const z = Math.sin(phi) * Math.sin(tilt) + Math.cos(phi) * Math.cos(lambda) * Math.cos(tilt);
  return { x: 50 + x * 45 * view.zoom, y: 50 - y * 45 * view.zoom, visible: z > 0.12 };
}

export function unprojectPoint(x: number, y: number, view: GlobeView) {
  const nx=(x*2-1)/(.9*view.zoom), ny=(1-y*2)/(.9*view.zoom);
  if(nx*nx+ny*ny>1) return null;
  const nz=Math.sqrt(1-nx*nx-ny*ny), tilt=view.lat*radians, rotation=view.lon*radians;
  const back=nz*Math.cos(tilt)-ny*Math.sin(tilt);
  const worldX=nx*Math.cos(rotation)+back*Math.sin(rotation);
  const worldY=ny*Math.cos(tilt)+nz*Math.sin(tilt);
  const worldZ=-nx*Math.sin(rotation)+back*Math.cos(rotation);
  const lon=Math.atan2(worldX,worldZ)/radians, lat=Math.asin(Math.max(-1,Math.min(1,worldY)))/radians;
  const h=Math.max(0,Math.min(17,Math.floor((lon+180)/20))), v=Math.max(0,Math.min(8,Math.floor((90-lat)/20)));
  return {lon,lat,tile:`h${String(h).padStart(2,"0")}v${String(v).padStart(2,"0")}`};
}

export type GlobeOrbital = {
  centerX: number; // viewport CSS px from left
  centerY: number; // viewport CSS px from top
  radiusPx: number; // sphere radius in CSS px
  sun: [number, number, number];
  cinematic?: number; // 1 = orbital intro (terminator/twilight/night lights), 0 = clean scientific atlas
};

const vertexSource = `
attribute vec2 a_position;
varying vec2 v_uv;
void main() { v_uv = a_position * 0.5 + 0.5; gl_Position = vec4(a_position, 0.0, 1.0); }
`;
const fragmentSource = `
precision highp float;
varying vec2 v_uv;
uniform sampler2D u_land;
uniform sampler2D u_map;
uniform float u_hasMap;
uniform vec3 u_view;
uniform vec4 u_selected;
uniform float u_time;
uniform vec2 u_res;
uniform vec2 u_center;
uniform float u_radius;
uniform vec3 u_sun;
uniform float u_cinematic;
const float PI = 3.14159265359;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);
}
float terrain(vec2 p) {
  return 0.5*noise(p)+0.25*noise(p*2.03)+0.125*noise(p*4.09)+0.0625*noise(p*8.17);
}
float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}
float starLayer(vec2 uv, float scale, float density, float t) {
  vec2 gv = fract(uv * scale) - 0.5;
  vec2 id = floor(uv * scale);
  float rnd = hash21(id);
  if (rnd < density) return 0.0;
  vec2 offset = vec2(hash21(id + 17.3) - 0.5, hash21(id + 91.7) - 0.5) * 0.68;
  float d = length(gv - offset);
  float radius = mix(0.016, 0.048, fract(rnd * 37.1));
  float star = smoothstep(radius, 0.0, d);
  float twinkle = 0.72 + 0.28 * sin(t * (0.8 + fract(rnd * 13.7) * 2.0) + rnd * 62.8);
  return star * star * twinkle;
}
vec3 deepSpace(vec2 frag, vec2 res, float t) {
  vec2 uv = frag / max(min(res.x, res.y), 1.0);
  vec3 col = vec3(0.008, 0.010, 0.016);
  float s1 = starLayer(uv + vec2(0.11, 0.23), 38.0, 0.962, t);
  float s2 = starLayer(uv + vec2(0.57, 0.81), 78.0, 0.976, t * 0.7);
  float s3 = starLayer(uv + vec2(0.31, 0.19), 135.0, 0.984, t * 0.5);
  col += vec3(0.92, 0.94, 1.0) * (s1 * 0.95 + s2 * 0.65 + s3 * 0.42);
  return col;
}
void main() {
  vec2 frag = v_uv * u_res;
  vec2 p = (frag - u_center) / max(u_radius * u_view.z, 1.0);
  float rr = dot(p,p);
  vec3 sunDir = normalize(u_sun);
  vec3 space = deepSpace(frag, u_res, u_time);
  if (rr > 1.0) {
    float r = sqrt(rr);
    float dist = r - 1.0;
    vec3 rimDir = normalize(vec3(p / r, 0.18));
    float sunSide = smoothstep(-0.30, 0.92, dot(rimDir, sunDir));
    float outerGlow = exp(-dist * 42.0) * (0.04 + 0.42 * sunSide);
    float crispLimb = exp(-dist * 120.0) * (0.10 + 0.68 * sunSide);
    vec3 rayleigh = mix(vec3(0.24, 0.52, 0.98), vec3(0.76, 0.90, 1.0), clamp(crispLimb * 1.4, 0.0, 1.0));
    gl_FragColor = vec4(space + rayleigh * (outerGlow + crispLimb * 0.65), 1.0);
    return;
  }
  vec3 n = vec3(p,sqrt(1.-rr));
  float cp = cos(u_view.y), sp = sin(u_view.y), cl = cos(u_view.x), sl = sin(u_view.x);
  float back = n.z*cp-n.y*sp;
  vec3 w = vec3(n.x*cl+back*sl,n.y*cp+n.z*sp,-n.x*sl+back*cl);
  float lon = atan(w.x,w.z), lat = asin(clamp(w.y,-1.,1.));
  vec2 uv = vec2(lon/(2.*PI)+.5,.5-lat/PI);
  float land = texture2D(u_land,uv).r;
  vec2 field = vec2(lon*4.,lat*5.);
  float height = terrain(field*3.);
  float fine = pow(abs(sin(height*155.+lon*4.)),18.);
  vec3 sea = mix(vec3(.012,.038,.082),vec3(.028,.098,.185),terrain(field*2.));
  vec3 ground = mix(vec3(.07,.16,.17),vec3(.24,.38,.36),height);
  ground = mix(ground,vec3(.46,.45,.34),smoothstep(.48,.76,height)*.58);
  ground += fine*vec3(.09,.14,.15);
  ground = mix(ground,vec3(.74,.80,.84),smoothstep(1.06,1.46,abs(lat))*.72);
  vec3 colour = mix(sea,ground,land);
  if(u_hasMap<.5) {
    float clouds = smoothstep(.56,.86,terrain(field*2.1+vec2(u_time*.012,-u_time*.004)));
    colour = mix(colour,vec3(.88,.93,.98),clouds*.26);
  } else {
    vec4 layer=texture2D(u_map,uv);
    colour=mix(sea,vec3(.10,.14,.18),land);
    colour=mix(colour,layer.rgb,step(.5,layer.a)*land);
  }
  vec2 grid = fract((vec2(lon,lat)*180./PI+vec2(180.,90.))/20.);
  vec2 edge = min(grid,1.-grid);
  float lines = 1.-smoothstep(.003,.011,min(edge.x,edge.y));
  colour = mix(colour,vec3(.52,.74,.96),lines*.17);
  vec2 deg = vec2(lon,lat)*180./PI;
  bool selected = deg.x >= u_selected.x && deg.x <= u_selected.z && deg.y >= u_selected.y && deg.y <= u_selected.w;
  if (selected) {
    float border = min(min(deg.x-u_selected.x,u_selected.z-deg.x),min(deg.y-u_selected.y,u_selected.w-deg.y));
    float outline=1.-smoothstep(.08,.35,border);
    colour = mix(colour,vec3(.65,.85,1.0),u_hasMap>.5 ? outline*.85 : .14+outline*.72);
  }
  float ndl = dot(n, sunDir);
  float diffuse = smoothstep(-0.14, 0.85, ndl);
  float cinematicLight = .07 + 1.08*diffuse;
  float atlasLight = .68 + .32*max(0.,ndl);
  float lighting = u_hasMap>.5 ? (.76+.24*max(0.,ndl)) : mix(atlasLight, cinematicLight, u_cinematic);
  vec3 tint = mix(vec3(1.0), mix(vec3(0.42,0.58,0.88), vec3(1.0,0.99,0.96), diffuse), u_cinematic);
  colour *= lighting * tint;
  // Golden-hour twilight scattering band along the day/night terminator (orbital intro only)
  float twilight = exp(-pow((ndl + 0.02) * 8.5, 2.0)) * u_cinematic;
  colour += vec3(0.92, 0.46, 0.18) * twilight * (u_hasMap>.5 ? 0.0 : 0.24) * (0.45 + 0.55 * land);
  // Subtle warm city-light clusters emerging on land inside the solar shadow (orbital intro only)
  if (u_hasMap < 0.5 && u_cinematic > 0.01) {
    float nightMask = smoothstep(0.04, -0.26, ndl) * land * smoothstep(1.12, 0.72, abs(lat)) * u_cinematic;
    float macroPop = smoothstep(0.46, 0.78, terrain(field * 1.9 + vec2(3.1, 1.7)));
    float microLit = pow(noise(field * 26.0), 4.0) + 0.55 * pow(noise(field * 58.0), 6.0);
    float coastalBoost = smoothstep(0.25, 0.65, height) * (1.0 - smoothstep(0.65, 0.92, height));
    float lights = nightMask * macroPop * microLit * (0.45 + 0.95 * coastalBoost);
    colour += vec3(1.0, 0.78, 0.42) * lights * 1.55;
  }
  // Ocean solar specular glint
  vec3 halfVec = normalize(sunDir + vec3(0.0, 0.0, 1.0));
  float spec = pow(max(0.0, dot(n, halfVec)), 44.0) * (1.0 - land) * diffuse;
  colour += vec3(0.95, 0.97, 1.0) * spec * (u_hasMap>.5 ? 0.12 : 0.14 + 0.22 * u_cinematic);
  // Crisp Apogee Fresnel atmospheric limb scatter
  float fresnel = pow(1.0 - n.z, 3.2);
  float sunRim = mix(0.65, smoothstep(-0.25, 0.9, ndl), u_cinematic);
  vec3 atmo = mix(vec3(0.14, 0.34, 0.72), vec3(0.68, 0.86, 1.0), sunRim);
  atmo = mix(atmo, vec3(0.95, 0.54, 0.26), twilight * 0.42);
  colour += atmo * fresnel * (0.24 + 0.78 * sunRim);
  colour += (hash(gl_FragCoord.xy)-.5)*.016;
  float edgeMask = 1.0 - smoothstep(0.994, 1.0, rr);
  gl_FragColor = vec4(mix(space, colour, edgeMask), 1.0);
}
`;

export function createGlobeRenderer(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl", { alpha: false, antialias: true });
  if (!gl) return null;
  function shader(type: number, source: string) {
    const result = gl!.createShader(type)!;
    gl!.shaderSource(result, source); gl!.compileShader(result);
    if (!gl!.getShaderParameter(result, gl!.COMPILE_STATUS)) {
      const message = gl!.getShaderInfoLog(result); gl!.deleteShader(result);
      throw new Error(`Globe shader: ${message}`);
    }
    return result;
  }
  const vertex = shader(gl.VERTEX_SHADER, vertexSource), fragment = shader(gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram()!;
  gl.attachShader(program, vertex); gl.attachShader(program, fragment); gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error("Unable to initialise globe");
  gl.useProgram(program);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, "a_position");
  gl.enableVertexAttribArray(position); gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array([0,0,0]));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.uniform1i(gl.getUniformLocation(program,"u_land"),0);
  const mapTexture=gl.createTexture();
  gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,mapTexture);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([0,0,0,0]));
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
  gl.uniform1i(gl.getUniformLocation(program,"u_map"),1);
  const hasMapUniform=gl.getUniformLocation(program,"u_hasMap");
  gl.activeTexture(gl.TEXTURE0);
  const image = new Image();
  let disposed = false;
  image.onload = () => {
    if (disposed) return;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
    canvas.dataset.geography = "ready";
  };
  const basePath = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/$/, "");
  image.src = `${basePath}/globe/land-mask.png`;
  const viewUniform = gl.getUniformLocation(program, "u_view"), selectedUniform = gl.getUniformLocation(program, "u_selected"), timeUniform = gl.getUniformLocation(program, "u_time");
  const resUniform = gl.getUniformLocation(program, "u_res"), centerUniform = gl.getUniformLocation(program, "u_center"), radiusUniform = gl.getUniformLocation(program, "u_radius"), sunUniform = gl.getUniformLocation(program, "u_sun"), cinematicUniform = gl.getUniformLocation(program, "u_cinematic");
  return {
    setMap(layer: TexImageSource|null,key="") {
      gl.uniform1f(hasMapUniform,layer?1:0);
      if(layer) {
        gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,mapTexture);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,layer);
        gl.activeTexture(gl.TEXTURE0);canvas.dataset.layer=key;
      } else { delete canvas.dataset.layer; }
    },
    draw(view: GlobeView, tile: GlobeTile, time: number, orbital?: GlobeOrbital) {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const cssW = Math.max(1, canvas.clientWidth);
      const cssH = Math.max(1, canvas.clientHeight);
      const w = Math.round(cssW * dpr);
      const h = Math.round(cssH * dpr);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h);
      const cx = (orbital ? orbital.centerX : cssW * 0.5) * dpr;
      const cy = (orbital ? cssH - orbital.centerY : cssH * 0.5) * dpr;
      const rad = (orbital ? orbital.radiusPx : Math.min(cssW, cssH) * 0.45) * dpr;
      const sun = orbital?.sun ?? [-0.72, 0.36, 0.62];
      gl.uniform2f(resUniform, w, h);
      gl.uniform2f(centerUniform, cx, cy);
      gl.uniform1f(radiusUniform, rad);
      gl.uniform3f(sunUniform, sun[0], sun[1], sun[2]);
      gl.uniform1f(cinematicUniform, orbital?.cinematic ?? 1.0);
      gl.uniform3f(viewUniform, view.lon*radians, view.lat*radians, view.zoom);
      gl.uniform4fv(selectedUniform, tile.bbox); gl.uniform1f(timeUniform, time);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    },
    dispose() {
      disposed = true; image.onload = null;
      gl.deleteTexture(texture);gl.deleteTexture(mapTexture); gl.deleteBuffer(buffer); gl.deleteProgram(program); gl.deleteShader(vertex); gl.deleteShader(fragment);
    },
  };
}
