import { mercator } from './geometry.js';

const vertex = `
attribute vec4 a_gate;
uniform mat4 u_matrix;
varying vec2 v_bin;
void main() {
  v_bin = a_gate.zw;
  gl_Position = u_matrix * vec4(a_gate.xy, 0., 1.);
}
`;

const fragment = `
precision highp float;
uniform vec2 u_size;
uniform float u_opacity;
uniform sampler2D u_values;
varying vec2 v_bin;
void main() {
  vec4 color = texture2D(u_values, (floor(v_bin + vec2(0.0, 0.5)) + 0.5) / u_size);
  if (color.a == 0.) discard;
  gl_FragColor = vec4(color.rgb * u_opacity, u_opacity);
}
`;

const modelFragment = `
precision highp float;
uniform vec2 u_size;
uniform float u_opacity;
uniform sampler2D u_values;
uniform sampler2D u_palette;
uniform bool u_smooth;
varying vec2 v_bin;
float codeAt(vec2 ij) {
  return texture2D(u_values, (clamp(ij, vec2(0.), u_size-1.)+0.5)/u_size).r * 255.0;
}
void main() {
  float code;
  float coverage=1.0;
  if (u_smooth) {
    // Interpolate encoded scalar values BEFORE applying the palette.
    // Code zero is a transparent/missing/thresholded cell, never a numeric zero.
    vec2 pos=v_bin-0.5;
    vec2 ij=floor(pos);
    vec2 f=fract(pos);
    vec4 c=vec4(codeAt(ij),codeAt(ij+vec2(1.,0.)),codeAt(ij+vec2(0.,1.)),codeAt(ij+vec2(1.,1.)));
    vec4 w=vec4((1.-f.x)*(1.-f.y),f.x*(1.-f.y),(1.-f.x)*f.y,f.x*f.y);
    vec4 valid=step(vec4(0.5),c);
    coverage=dot(w,valid);
    if (coverage<0.001) discard;
    code=dot(w,c*valid)/coverage;
  } else {
    code=codeAt(floor(v_bin));
    if (code<0.5) discard;
  }
  vec4 color=texture2D(u_palette,vec2((clamp(code,1.,255.)+0.5)/256.0,0.5));
  float alpha=u_opacity*coverage;
  gl_FragColor=vec4(color.rgb*alpha,alpha);
}
`;

function shader(gl, type, source) {
  const handle = gl.createShader(type);
  gl.shaderSource(handle, source);
  gl.compileShader(handle);
  if (!gl.getShaderParameter(handle, gl.COMPILE_STATUS)) {
    const error = gl.getShaderInfoLog(handle);
    gl.deleteShader(handle);
    throw new Error(error);
  }
  return handle;
}

export class RadarLayer {
  id = 'level2-gates';
  type = 'custom';
  renderingMode = '2d';

  constructor(opacity, model = false) {
    this.opacity = opacity;
    this.model = model;
    if (model) this.id = 'model-grid';
  }

  onAdd(map, gl) {
    this.map = map;
    this.gl = gl;
    const vs = shader(gl, gl.VERTEX_SHADER, vertex);
    const fs = shader(gl, gl.FRAGMENT_SHADER, this.model ? modelFragment : fragment);
    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const error = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw new Error(error);
    }
    this.program = program;
    this.gate = gl.getAttribLocation(program, 'a_gate');
    this.matrix = gl.getUniformLocation(program, 'u_matrix');
    this.size = gl.getUniformLocation(program, 'u_size');
    this.fade = gl.getUniformLocation(program, 'u_opacity');
    this.values = gl.getUniformLocation(program, 'u_values');
    this.texture = gl.createTexture();
    if (this.model) {
      this.palette = gl.createTexture();
      this.paletteUniform = gl.getUniformLocation(program, 'u_palette');
      this.smoothUniform = gl.getUniformLocation(program, 'u_smooth');
    }
    this.buffer = gl.createBuffer();
    this.uploaded = null;
  }

  setSweep(sweep) {
    this.sweep = sweep;
    this.map?.triggerRepaint();
  }

  render(gl, args) {
    const sweep = this.sweep;
    if (!sweep || !this.program || this.opacity <= 0) return;
    const matrix = args?.defaultProjectionData?.mainMatrix || args?.modelViewProjectionMatrix || args;
    if (!matrix?.length) return;
    const center = mercator(sweep.origin);
    center[0] += Math.round(mercator(this.map.getCenter().toArray())[0] - center[0]);
    // Translate in double precision before uploading so the radar-centered mesh stays stable at high zoom.
    const local = new Float32Array(matrix);
    gl.useProgram(this.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    if (this.uploaded !== sweep) {
      const sameGrid = this.model && this.uploaded && sweep.renderGridKey != null && this.uploaded.renderGridKey === sweep.renderGridKey;
      if (!sameGrid) gl.bufferData(gl.ARRAY_BUFFER, sweep.vertices, gl.STATIC_DRAW);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      // MapLibre shares this context; do not inherit its texture unpack state.
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      if (gl.UNPACK_ROW_LENGTH !== undefined) {
        gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
        gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
        gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
        gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
      }
      if (this.model) {
        const channel = gl.RED || gl.LUMINANCE;
        // Redefine the scalar texture on frame changes rather than relying on
        // the previous texture storage being valid after shared-context rendering.
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8 || channel, sweep.width, sweep.height, 0, channel, gl.UNSIGNED_BYTE, sweep.pixels);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.palette);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, sweep.table);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, sweep.width, sweep.rays.length, 0, gl.RGBA, gl.UNSIGNED_BYTE, sweep.pixels);
      }
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      const error = gl.getError();
      if (error !== gl.NO_ERROR) {
        this.uploaded = null;
        console.error('WxVector texture upload failed', {error, model:this.model, width:sweep.width, height:sweep.height});
        this.map.fire('error', {error:new Error('Weather texture upload failed (WebGL '+error+')')});
        return;
      }
      this.uploaded = sweep;
    }
    if (this.model) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.palette);
      gl.uniform1i(this.paletteUniform, 1);
      gl.uniform1i(this.smoothUniform, this.smooth ? 1 : 0);
      gl.activeTexture(gl.TEXTURE0);
    }
    gl.uniform2f(this.size, sweep.width, sweep.height || sweep.rays.length);
    gl.uniform1f(this.fade, this.opacity);
    gl.uniform1i(this.values, 0);
    gl.enableVertexAttribArray(this.gate);
    gl.vertexAttribPointer(this.gate, 4, gl.FLOAT, false, 0, 0);
    for (const offset of sweep.global ? [-1, 0, 1] : [0]) {
      for (let i = 0; i < 4; i++) local[12 + i] = matrix[12 + i] + matrix[i] * (center[0] + offset) + matrix[4 + i] * center[1];
      gl.uniformMatrix4fv(this.matrix, false, local);
      gl.drawArrays(gl.TRIANGLES, 0, sweep.vertices.length / 4);
    }
    gl.disableVertexAttribArray(this.gate);
  }

  onRemove(_map, gl) {
    gl.deleteTexture(this.texture);
    if (this.palette) gl.deleteTexture(this.palette);
    gl.deleteBuffer(this.buffer);
    gl.deleteProgram(this.program);
    this.uploaded = null;
    this.program = null;
    this.map = null;
  }
}
