// H85. An H02 pressure model adapted to the game audio clock, not a played-back run.
class Pipe65 extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.enabled=false;
    this.port.onmessage=({data})=>{ if(data==='stop'){this.enabled=false;return}
      this.state=data;this.enabled=true;
    };
    this.capture=options.processorOptions.capture;
    this.recorded=0;this.reset();
  }
  reset(){
    const sr=sampleRate,size=Math.sqrt(65/125);
    this.phase=1;this.age=0;this.power=0;this.speed=1;this.r=1900;this.t=0;this.load=0;this.level=0;
    this.s=0x129127;this.prev=0;this.dc=0;this.air=0;this.reed=0;this.z=0;
    this.echo=new Float32Array(Math.round(sr*(.00255+.00145*size)));this.idx=0;
    function ring(f,decay){
      const d=Math.exp(-1/(decay*sr)),w=2*Math.PI*f/sr,a=2*d*Math.cos(w),b=d*d,n=Math.sin(w);
      let u=0,v=0;return x=>{const y=x*n+a*u-b*v;v=u;u=y;return y};
    }
    this.shell=ring(510/size,.0017);this.pipe=ring(1380/size,.0013);this.edge=ring(2830/size,.00056);
    this.sm=1-Math.exp(-1/(sr*.011));this.k=1-Math.exp(-2*Math.PI*68/sr);
  }
  noise(){this.s=(Math.imul(this.s,1664525)+1013904223)>>>0;return this.s/4294967296}
  process([input],[[out]]){
    const ref=input[0];
    if(!this.enabled||!ref)return true;
    const [rpm,thr,load,level]=this.state;
    const sr=sampleRate;
    for(let i=0;i<out.length;i++){
      const s=this.sm;
      const r=this.r+=s*(rpm-this.r),t=this.t+=s*(thr-this.t),l=this.load+=s*(load-this.load);
      this.level+=s*(level-this.level);
      const n=Math.min(1,Math.max(0,(r-1900)/11900)),drive=t*(.42+.58*l),band=1/(1+Math.exp(-16*(n-.62)));
      this.phase+=r*this.speed/(60*sr);
      if(this.phase>=1){
        this.phase-=1;this.age=0;
        this.speed=1+(.09*(1-t)+.012)*(this.noise()-.5);
        const weak=this.noise()<(.13+.46*n)*(1-t)**3;
        this.power=(weak?.16:1)*(.73+.49*this.noise())*(.79+.26*drive+.23*band*drive);
      }
      const z=this.age++/(.000267*sr),noise=this.noise()*2-1;
      const charge=this.power*(Math.exp(-z)-Math.exp(-5*z))*(1+.31*noise);
      const pressure=charge-this.echo[this.idx]*.58;
      this.echo[this.idx]=pressure;this.idx=(this.idx+1)%this.echo.length;
      const diff=pressure-this.prev;this.prev=pressure;
      const bark=this.shell(diff)*1.3+this.pipe(diff)*(.64+.37*drive+.28*band)+this.edge(diff)*(.26+.32*t);
      const tone=Math.tanh(1.55*(pressure+.74*bark));this.dc+=this.k*(tone-this.dc);
      this.air+=.32*(noise-this.z-this.air);this.z=noise;
      this.reed+=.23*(Math.abs(pressure)-this.reed);
      const hiss=this.air*(.069+.43*t+.16*l*t)*(.095+this.reed*2);
      const dry=(tone-this.dc)*Math.pow(1900/r,.34)+hiss;
      // Keep the closed-throttle pulse audible alongside the stock bed.
      const b=.42*ref[i]+dry*this.level*(1.61-.60*t);
      out[i]=.94*Math.tanh(b/.94);
    }
    if(this.capture&&this.recorded<sr*24){
      if(!this.buf){this.buf=new Float32Array(4096*2);this.start=currentFrame;this.j=0}
      for(let i=0;i<out.length;i++){this.buf[this.j++]=ref[i];this.buf[this.j++]=out[i]}
      if(this.j===this.buf.length){this.port.postMessage([this.start,this.buf],[this.buf.buffer]);this.buf=null;this.recorded+=4096}
    }
    return true;
  }
}
registerProcessor('pipe65',Pipe65)
