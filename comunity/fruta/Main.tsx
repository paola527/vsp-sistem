import {AbsoluteFill,Sequence,OffthreadVideo,staticFile,useCurrentFrame,useVideoConfig} from 'remotion';
import {SceneTransitionWrapper} from './Effects';

type Shot={start:number,frames:number,line:string,clip?:string,speaker:number};
function Actor({pear,talking}:{pear:boolean,talking:boolean}){
 const f=useCurrentFrame(),dir=pear?-1:1;
 const jump=Math.abs(Math.sin(f/7))*(talking?22:5);
 const blink=f%77>73;
 return <g transform={`translate(${pear?720:280} ${520-jump}) rotate(${dir*(talking?6:2)*Math.sin(f/9)})`}>
  <path d="M-48 120v72h-32 M48 120v72h32" stroke="#402032" strokeWidth="25" strokeLinecap="round" fill="none"/>
  <path d={pear?'M-65 -128C-42 -225 42 -225 65 -128C84 -42 176 4 148 98C115 210 -115 210 -148 98C-176 4 -84 -42 -65 -128Z':'M0 -144C222 -210 206 58 115 142Q70 194 0 166Q-70 194 -115 142C-206 58 -222 -210 0 -144Z'} fill={pear?'url(#pear)':'url(#apple)'}/>
  <path d={pear?'M0 -188q-5 -50 30 -61':'M0 -140q-5 -50 30 -61'} stroke="#5b382b" strokeWidth="18" fill="none" strokeLinecap="round"/>
  <path transform={pear?'translate(0 -45)':''} d="M5 -171Q-85 -150 -98 -226Q-7 -240 5 -171" fill="#398859"/>
  {[-1,1].map(k=><g key={k} transform={`translate(${k*49} 0)`}>
    <ellipse rx="30" ry={blink?3:39} fill="white"/>
    {!blink&&<><ellipse cx={10*dir} rx="17" ry="26" fill="#33243b"/><circle cx={10*dir+4} cy="-9" r="6" fill="white"/></>}
    <ellipse cy="46" cx={k*36} rx="22" ry="11" fill="#ed5759" opacity=".55"/>
    <path d="M-21 -55q20 -14 42 0" fill="none" stroke="#482634" strokeWidth="9" strokeLinecap="round"/>
  </g>)}
  {talking?<ellipse cy="77" rx="32" ry={9+21*Math.abs(Math.sin(f/3))} fill="#532331"/>:<path d="M-24 70q24 20 48 0" stroke="#532331" fill="none" strokeWidth="8"/>}
 </g>
}
function Scene({s}:{s:Shot}){
 const {width,height}=useVideoConfig();
 return <AbsoluteFill style={{background:'linear-gradient(#f4b474,#fff2cf 62%,#79b69d 62%)'}}>
  {s.clip?<SceneTransitionWrapper duration={s.frames} isFirstScene={!s.start}><OffthreadVideo src={staticFile(s.clip)} style={{width:'100%',height:'100%',objectFit:'cover'}}/></SceneTransitionWrapper>:
   <svg viewBox="0 0 1000 1000" width="100%" height="100%">
    <defs>{['apple','pear'].map((id,i)=><radialGradient key={id} id={id} cx=".28" cy=".22" r=".84"><stop stopColor={i?'#fff799':'#ff9971'}/><stop offset="1" stopColor={i?'#75aa34':'#ba193a'}/></radialGradient>)}</defs>
    {[280,720].map(x=><ellipse key={x} cx={x} cy="722" rx="144" ry="20" fill="#084a44" opacity=".26"/>)}
    <Actor pear={false} talking={s.speaker===0}/><Actor pear talking={s.speaker===1}/>
   </svg>}
  {s.line&&<div style={{position:'absolute',bottom:'6%',alignSelf:'center',maxWidth:'86%',fontFamily:'sans-serif',fontSize:Math.min(width,height)*.052,color:'white',background:'#24182cef',padding:'10px 18px',borderRadius:18,textAlign:'center',overflowWrap:'anywhere'}}>{s.line}</div>}
 </AbsoluteFill>
}
export function MainVideo({shots}:{shots:Shot[]}){
 return <AbsoluteFill>{shots.map(s=><Sequence key={s.start} from={s.start} durationInFrames={s.frames}><Scene s={s}/></Sequence>)}</AbsoluteFill>
}
