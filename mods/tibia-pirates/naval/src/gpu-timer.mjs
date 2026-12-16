/** One asynchronous GPU timer in flight; never waits or reads pixels. */
export class GpuTimer {
  constructor(gl,{sampleInterval=60,pollInterval=8}={}) { this.gl=gl;this.extension=gl.getExtension('EXT_disjoint_timer_query_webgl2');this.milliseconds=null;this.frames=0;this.sampleInterval=sampleInterval;this.pollInterval=pollInterval; }
  begin() {
    const gl=this.gl,ext=this.extension;if(!ext)return;
    this.frames++;
    if(this.query&&this.frames%this.pollInterval===0&&gl.getQueryParameter(this.query,gl.QUERY_RESULT_AVAILABLE)){
      this.milliseconds=gl.getParameter(ext.GPU_DISJOINT_EXT)?null:gl.getQueryParameter(this.query,gl.QUERY_RESULT)/1e6;
      gl.deleteQuery(this.query);this.query=null;
    }
    if(!this.query&&(this.frames-1)%this.sampleInterval===0){this.query=gl.createQuery();gl.beginQuery(ext.TIME_ELAPSED_EXT,this.query);this.active=true;}
  }
  end(){if(this.active){this.gl.endQuery(this.extension.TIME_ELAPSED_EXT);this.active=false;}}
  dispose(){this.end();if(this.query)this.gl.deleteQuery(this.query);this.query=null;}
}
