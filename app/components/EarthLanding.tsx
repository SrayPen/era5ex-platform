"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ContactLink } from "./ContactLink";
import { IS_STATIC_EXPORT, withBasePath } from "../lib/base-path";
import { PaperCitation } from "./PaperCitation";
import { TimeSeries } from "./TimeSeries";
import { useMonthlyMap, type MonthlyLayer } from "./useMonthlyMap";
import { createGlobeRenderer, projectPoint, unprojectPoint, type GlobeTile, type GlobeView } from "./globe-renderer";
import { FIRST_MONTH,LAST_MONTH,MONTH_COUNT,PLAYBACK_SPEEDS,monthNumber,monthAt,nextMonth } from "./monthly-timeline";

function coordinate(value: number, latitude = false) {
  return `${Math.abs(value)}°${latitude ? (value < 0 ? "S" : "N") : (value < 0 ? "W" : "E")}`;
}
export function EarthLanding({ tiles,indices }: { tiles: GlobeTile[]; indices:MonthlyLayer[] }) {
  const [selectedId,setSelectedId]=useState("h14v02");
  const [index,setIndex]=useState("TXx");
  const [month,setMonth]=useState("2025-12");
  const [playing,setPlaying]=useState(false);
  const [playbackSpeed,setPlaybackSpeed]=useState(1);
  const [pageVisible,setPageVisible]=useState(true);
  const [showCurve,setShowCurve]=useState(false);
  const [fullRecord,setFullRecord]=useState(false);
  const [view,setView]=useState<GlobeView>({lon:75,lat:22,zoom:1});
  const [paused,setPaused]=useState(false);
  const [fallback,setFallback]=useState(false);
  const [reducedMotion,setReducedMotion]=useState(false);
  const [layerError,setLayerError]=useState<{key:string;message:string}|null>(null);
  const map=useMonthlyMap(index,month,playing&&pageVisible,()=>setPlaying(false));
  const layerImageError=layerError&&layerError.key===map.frame?.key?layerError.message:"";
  const active=indices.find(item=>item.id===index)!;
  const selected=tiles.find(tile=>tile.id===selectedId) ?? tiles[0];
  const canvasRef=useRef<HTMLCanvasElement>(null);
  const stageRef=useRef<HTMLDivElement>(null);
  const profileRef=useRef<HTMLElement>(null);
  const [scrolledPastHero,setScrolledPastHero]=useState(false);
  const [entered,setEntered]=useState(false);
  const rendererRef=useRef<ReturnType<typeof createGlobeRenderer>>(null);
  const drag=useRef<{x:number;y:number;view:GlobeView;moved:boolean}|null>(null);
  const renderState=useRef({view,selected,paused,reducedMotion,entered});
  const displayedIndex=map.frame?.index??index,displayedMonth=map.frame?.month??month;
  const year=displayedMonth.slice(0,4), step=monthNumber(month);
  const lower=map.legend?.minimum, upper=map.legend?.maximum;
  useEffect(()=> {
    const update=()=>setPageVisible(!document.hidden);
    update();document.addEventListener("visibilitychange",update);
    return()=>document.removeEventListener("visibilitychange",update);
  },[]);
  useEffect(()=> {
    if(!playing||!pageVisible||!map.ready)return;
    const timer=window.setTimeout(()=>{if(!document.hidden)setMonth(current=>nextMonth(current));},1000/playbackSpeed);
    return()=>window.clearTimeout(timer);
  },[playing,pageVisible,map.ready,index,month,playbackSpeed]);
  useEffect(()=> {
    if(showCurve&&window.matchMedia("(max-width:760px)").matches)profileRef.current?.scrollIntoView({block:"nearest",behavior:reducedMotion?"auto":"smooth"});
  },[showCurve,selectedId,reducedMotion]);
  useEffect(()=> {renderState.current={view,selected,paused,reducedMotion,entered};},[view,selected,paused,reducedMotion,entered]);
  useEffect(()=> {
    const preference=window.matchMedia("(prefers-reduced-motion: reduce)");
    const update=()=> {setReducedMotion(preference.matches);if(preference.matches)setPaused(true);};
    update();preference.addEventListener("change",update);
    return()=>preference.removeEventListener("change",update);
  },[]);
  useEffect(()=> {
    const canvas=canvasRef.current;if(!canvas)return;
    let renderer:ReturnType<typeof createGlobeRenderer>=null;
    try {renderer=createGlobeRenderer(canvas);}catch{/* Accessible map/list fallback. */}
    rendererRef.current=renderer;
    if(!renderer){setFallback(true);return;}
    let frame=0,previous=0,elapsed=0;
    let smoothT = 0;
    let smoothCinematic = 1;
    const lerp = (a:number,b:number,t:number) => a + (b - a) * t;
    const mix3 = (a:[number,number,number],b:[number,number,number],t:number):[number,number,number] => [lerp(a[0],b[0],t),lerp(a[1],b[1],t),lerp(a[2],b[2],t)];
    const onScroll = () => setScrolledPastHero(window.scrollY > 60);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    const draw=(now:number)=> {
      frame=requestAnimationFrame(draw);if(now-previous<32||document.hidden)return;
      const state=renderState.current;
      if(!state.paused&&!state.reducedMotion)elapsed+=Math.min(now-previous,100)/1000;
      previous=now;

      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const rawT = Math.max(0, Math.min(1, window.scrollY / maxScroll));
      smoothT = state.reducedMotion ? rawT : smoothT + (rawT - smoothT) * 0.12;

      const vw = window.innerWidth, vh = window.innerHeight;
      const rect = stageRef.current?.getBoundingClientRect();
      // Anchor State 0 (Blue Marble) pixel-for-pixel to .earth-stage at y=0
      const baseCx = rect ? rect.left + rect.width * 0.5 : vw * 0.72;
      const baseCy = rect ? (rect.top + window.scrollY) + rect.height * 0.5 : vh * 0.52;
      const baseRad = rect ? Math.min(rect.width, rect.height) * 0.45 : Math.min(vw, vh) * 0.42;

      // 4 solved Apogee orbital camera & terminator lighting keyframes:
      // 0: Daylight Blue Marble -> 1: Night Limb Terminator -> 2: Glowing Crescent -> 3: Grazing Horizon Arc
      const stops = [
        { t: 0.00, cx: baseCx, cy: baseCy, rad: baseRad, lonAdd: 0, latAdd: 0, sun: [-0.68, 0.36, 0.64] as [number,number,number] },
        { t: 0.34, cx: vw * 0.78, cy: vh * 0.52, rad: baseRad * 1.32, lonAdd: 24, latAdd: 4, sun: [-0.94, 0.16, 0.14] as [number,number,number] },
        { t: 0.68, cx: vw * 0.22, cy: vh * 0.52, rad: baseRad * 1.48, lonAdd: 58, latAdd: -6, sun: [0.88, 0.14, -0.44] as [number,number,number] },
        { t: 1.00, cx: vw * 0.50, cy: vh * 1.46, rad: Math.max(vw, vh) * 0.92, lonAdd: 92, latAdd: 10, sun: [0.0, 0.44, -0.90] as [number,number,number] },
      ];

      let seg = 0;
      while (seg < stops.length - 2 && smoothT > stops[seg + 1].t) seg += 1;
      const a = stops[seg], b = stops[seg + 1];
      const local = Math.max(0, Math.min(1, (smoothT - a.t) / Math.max(0.001, b.t - a.t)));
      const eased = local * local * (3 - 2 * local);

      const orbitalView: GlobeView = {
        lon: state.view.lon + lerp(a.lonAdd, b.lonAdd, eased),
        lat: Math.max(-75, Math.min(75, state.view.lat + lerp(a.latAdd, b.latAdd, eased))),
        zoom: state.view.zoom,
      };

      // Smoothly cross-fade between cinematic solar shadow (orbital intro) and clean even lighting (entered atlas)
      const targetCinematic = state.entered ? 0 : 1;
      smoothCinematic = state.reducedMotion ? targetCinematic : smoothCinematic + (targetCinematic - smoothCinematic) * 0.14;

      const baseSun = mix3(a.sun, b.sun, eased);
      const sunAngle = state.reducedMotion || state.entered ? 0 : elapsed * 0.16;
      const cs = Math.cos(sunAngle), sn = Math.sin(sunAngle);
      const orbitalSun: [number, number, number] = [
        baseSun[0] * cs - baseSun[2] * sn,
        baseSun[1] + 0.08 * Math.sin(sunAngle * 0.7),
        baseSun[0] * sn + baseSun[2] * cs,
      ];
      const atlasSun: [number, number, number] = [-0.35, 0.35, 0.92];
      const dynamicSun = mix3(atlasSun, orbitalSun, smoothCinematic);

      renderer!.draw(orbitalView, state.selected, elapsed, {
        centerX: lerp(a.cx, b.cx, eased),
        centerY: lerp(a.cy, b.cy, eased),
        radiusPx: lerp(a.rad, b.rad, eased),
        sun: dynamicSun,
        cinematic: smoothCinematic,
      });
    };
    frame=requestAnimationFrame(draw);
    const lost=(event:Event)=>{event.preventDefault();setFallback(true);};
    canvas.addEventListener("webglcontextlost",lost);
    return()=>{cancelAnimationFrame(frame);window.removeEventListener("scroll",onScroll);canvas.removeEventListener("webglcontextlost",lost);renderer?.dispose();rendererRef.current=null;};
  },[]);
  useEffect(()=> {
    const frame=map.frame;
    if(!frame)return;
    let cancelled=false;
    try {rendererRef.current?.setMap(frame.image,frame.key);}
    catch {
      queueMicrotask(()=> {
        if(cancelled)return;
        setLayerError({key:frame.key,message:"The spatial layer could not be displayed. Try another month."});
        setPlaying(false);
      });
    }
    return()=>{cancelled=true;};
  },[map.frame]);
  useEffect(()=> {
    if(paused||reducedMotion)return;
    const timer=window.setInterval(()=>{if(!document.hidden&&!drag.current)setView(current=>({...current,lon:((current.lon+180.06)%360)-180}));},100);
    return()=>window.clearInterval(timer);
  },[paused,reducedMotion]);

  function selectTile(id:string) {
    const tile=tiles.find(item=>item.id===id);if(!tile)return;
    setEntered(true);setSelectedId(id);setPaused(true);setShowCurve(true);
    setView(current=>({...current,lon:(tile.bbox[0]+tile.bbox[2])/2,lat:Math.max(-75,Math.min(75,(tile.bbox[1]+tile.bbox[3])/2-25))}));
  }
  function changeMonth(value:string) {
    if(/^\d{4}-(?:0[1-9]|1[0-2])$/.test(value)&&value>="1950-01"&&value<="2025-12")setMonth(value);
  }
  function togglePlayback() {
    if(playing) {
      setPlaying(false);
      if(map.frame?.index===index)setMonth(map.frame.month);
    } else {
      if(map.error)map.retry();
      if(month===LAST_MONTH)setMonth(FIRST_MONTH);
      setPlaying(true);
    }
  }

  return <section className={`earth-landing monthly-atlas${entered ? " is-entered" : " is-orbital-intro"}`} aria-labelledby="earth-title">
    <canvas ref={canvasRef} className="earth-canvas earth-canvas-fixed" aria-label="Monthly climate spatial distribution on Earth. Click any grid for its monthly profile, or drag to rotate."/>
    <div className="earth-layout shell">
      <div className="earth-intro">
        <p className="atlas-kicker"><span /> MONTHLY EXTREMES · 1950—2025</p>
        <h1 id="earth-title">Every extreme.<br /><em>One Earth.</em></h1>
        <p className="earth-description">Change the month. See the pattern.<br />Click Earth to enter the 0.1° monthly atlas.</p>
        {!entered ? (
          <div className="apogee-intro-actions">
            <button type="button" className="apogee-enter-pill" onClick={() => setEntered(true)}>
              Enter Earth Atlas <span>→</span>
            </button>
            <Link className="apogee-ghost-pill" href="/query">
              DuckDB-Wasm SQL Lab
            </Link>
          </div>
        ) : (
          <button type="button" className="apogee-back-orbital" onClick={() => { setEntered(false); setShowCurve(false); setPaused(false); }}>
            ← Return to orbital view
          </button>
        )}
        <div className="map-controls">
          <label className="map-control"><span>CLIMATE INDEX</span><select aria-label="Monthly climate index" value={index} onChange={event=>setIndex(event.target.value)}>
            {[['temperature','Temperature'],['precipitation','Precipitation'],['compound','Compound events']].map(([theme,label])=><optgroup label={label} key={theme}>{indices.filter(item=>item.theme===theme).map(item=><option key={item.id} value={item.id}>{item.id} — {item.title}</option>)}</optgroup>)}
          </select></label>
          <label className="map-control"><span>MONTH</span><div className="map-month-controls">
            <button type="button" aria-label="Previous month" disabled={step===0} onClick={()=>setMonth(monthAt(step-1))}>←</button>
            <input aria-label="Map month" type="month" min="1950-01" max="2025-12" value={month} onChange={event=>changeMonth(event.target.value)} onInput={event=>changeMonth(event.currentTarget.value)}/>
            <button type="button" aria-label="Next month" disabled={step===911} onClick={()=>setMonth(monthAt(step+1))}>→</button>
          </div></label>
          <div className="month-playback" role="group" aria-label="Month playback controls">
            <button className="month-play-toggle" type="button" aria-label={playing?'Pause months':'Play months'} aria-pressed={playing} onClick={togglePlayback}><span aria-hidden="true">{playing?'Ⅱ':'▶'}</span>{playing?'Pause months':'Play months'}</button>
            <label className="month-speed"><span>Speed</span><select aria-label="Month playback speed" value={playbackSpeed} onChange={event=>setPlaybackSpeed(Number(event.target.value))}>{PLAYBACK_SPEEDS.map(speed=><option key={speed} value={speed}>{speed}×</option>)}</select></label>
          </div>
          <div className="playback-meta"><span>{1/playbackSpeed} s / month</span><span>LOOP 1950—2025</span></div>
          <input className="month-slider" aria-label="Month timeline" type="range" min="0" max={MONTH_COUNT-1} value={step} onChange={event=>setMonth(monthAt(Number(event.target.value)))}/>
          <div className="month-timeline-labels"><span>1950 JAN</span><strong>{month}</strong><span>2025 DEC</span></div>
          {IS_STATIC_EXPORT ? (
            <div className="map-legend" aria-label="Static web atlas mode">
              <div className="map-legend-heading"><span>{active.units || "INDEX"}</span><span>DUCKDB-WASM · 0.1° POINT SERIES</span></div>
              <p className="map-state" role="status">{`${index} · ${month} · click any grid centre for its 1950–2025 curve`}</p>
            </div>
          ) : (
            <>
              <div className="map-legend" aria-label={`${index} colour scale`}>
                <div className="map-legend-heading"><span>{map.legend?.units??active.units}</span><span>FIXED SCALE ACROSS MONTHS</span></div>
                <div className="map-colour-ramp" style={{background:map.legend?`linear-gradient(90deg,${map.legend.palette.join(',')})`:undefined}}/>
                <div className="map-legend-values"><span>{lower===undefined?'—':`≤ ${Number(lower.toFixed(2))}`}</span><span className="missing-key"><i/> No data</span><span>{upper===undefined?'—':`≥ ${Number(upper.toFixed(2))}`}</span></div>
              </div>
              <p className="map-state" role="status" aria-live={playing?'off':'polite'}>{map.loading?`Loading ${index} · ${month}…`:map.error||layerImageError||`${displayedIndex} · ${displayedMonth} · 1° spatial preview`}</p>
              <p className="map-resolution-note">Map: 1° point sampling · curves: original 0.1° cells</p>
            </>
          )}
        </div>
      </div>
      <div ref={stageRef} className={`earth-stage${scrolledPastHero ? " is-scrolled" : ""}${!entered ? " is-clickable-entry" : ""}`}
        onPointerDown={event=> {
          if((event.target as HTMLElement).closest('button'))return;
          drag.current={x:event.clientX,y:event.clientY,view,moved:false};setPaused(true);event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={event=> {
          if(!drag.current)return;const origin=drag.current;
          if(Math.hypot(event.clientX-origin.x,event.clientY-origin.y)>5)origin.moved=true;
          if(origin.moved)setView({...origin.view,lon:origin.view.lon-(event.clientX-origin.x)*.25,lat:Math.max(-75,Math.min(75,origin.view.lat+(event.clientY-origin.y)*.2))});
        }}
        onPointerUp={event=> {
          const origin=drag.current;drag.current=null;
          if(!origin||origin.moved||fallback)return;
          const box=event.currentTarget.getBoundingClientRect();
          const point=unprojectPoint((event.clientX-box.left)/box.width,(event.clientY-box.top)/box.height,origin.view);
          if(point)selectTile(point.tile);
          else if(!entered)setEntered(true);
        }} onPointerCancel={()=>{drag.current=null;}}>
        <div className="earth-orbit-ring" aria-hidden="true"/>
        {!entered && !scrolledPastHero && (
          <div className="apogee-earth-cue" aria-hidden="true">
            <span>CLICK EARTH TO ENTER</span>
            <small>SCROLL TO ORBIT ↓</small>
          </div>
        )}
        {fallback&&<div className="earth-fallback"><img src={map.url??withBasePath('/globe/land-mask.png')} alt={`${active.title}, ${month}, global spatial preview`}/><p>Choose a grid below to view its monthly profile.</p></div>}
        {!fallback&&<div className="earth-markers" role="group" aria-label="Geographic grid entry points">{tiles.map(tile=> {
          const lon=(tile.bbox[0]+tile.bbox[2])/2,lat=(tile.bbox[1]+tile.bbox[3])/2,point=projectPoint(lon,lat,view);
          const visible=point.visible&&point.x>2&&point.x<98&&point.y>2&&point.y<98;
          return <button key={tile.id} type="button" className={`earth-marker${tile.id===selectedId?' is-selected':''}${Math.abs(lat)>=60?' polar-marker':''}`}
            style={{left:`${point.x.toFixed(4)}%`,top:`${point.y.toFixed(4)}%`,visibility:visible?'visible':'hidden'}} aria-label={`Select grid ${tile.id}`} aria-pressed={tile.id===selectedId}
            title={`${tile.id} · ${coordinate(lon)} ${coordinate(lat,true)}`} onClick={()=>selectTile(tile.id)}><i/><span>{tile.id}</span></button>;
        })}</div>}
        <span className="earth-north" aria-hidden="true">N <span>↑</span></span>
        <div className="earth-layer-label" aria-hidden="true"><strong>{displayedIndex}</strong><span>{displayedMonth}</span></div>
      </div>
      <div className="earth-selection">
        <div className="selection-heading"><span className="atlas-kicker">GRID CENTRE</span><button className="profile-open" type="button" onClick={()=>{setShowCurve(true);setPaused(true);}}>Monthly profile ↗</button></div>
        <label className="grid-jump"><span className="sr-only">Choose geographic grid</span><select value={selectedId} onChange={event=>selectTile(event.target.value)}>{tiles.map(tile=><option key={tile.id} value={tile.id}>{tile.id} · {coordinate((tile.bbox[0]+tile.bbox[2])/2)} {coordinate((tile.bbox[1]+tile.bbox[3])/2,true)}</option>)}</select><span aria-hidden="true">⌄</span></label>
        <p className="selected-boundary">{coordinate(selected.bbox[0])} — {coordinate(selected.bbox[2])}<span> / </span>{coordinate(selected.bbox[1],true)} — {coordinate(selected.bbox[3],true)}</p>
        <Link className="earth-workspace-link" href={`/workspace?tile=${selected.id}`}>Open the full workspace ↗</Link>
      </div>
      <div className="earth-tools"><span>CLICK A GRID · DRAG TO ROTATE</span><div className="earth-tool-buttons">
        <button type="button" aria-label="Zoom out" disabled={view.zoom<=.8} onClick={()=>setView(current=>({...current,zoom:Math.max(.8,current.zoom-.15)}))}>−</button>
        <button type="button" aria-label="Zoom in" disabled={view.zoom>=1.45} onClick={()=>setView(current=>({...current,zoom:Math.min(1.45,current.zoom+.15)}))}>+</button>
        <button type="button" aria-label={paused?'Resume globe rotation':'Pause globe rotation'} aria-pressed={!paused} onClick={()=>setPaused(current=>!current)}>{paused?'▷':'Ⅱ'}</button>
        <button type="button" aria-label="Reset globe view" onClick={()=>{setView({lon:75,lat:22,zoom:1});setPaused(reducedMotion);}}>↺</button>
      </div></div>
      {showCurve&&<aside ref={profileRef} className="earth-profile" aria-label="Selected grid monthly profile">
        <div className="profile-toolbar"><span>{selectedId} · MONTHLY PROFILE</span><button type="button" aria-label="Close monthly profile" onClick={()=>setShowCurve(false)}>×</button></div>
        <div className="profile-period" role="group" aria-label="Curve period"><button type="button" className={!fullRecord?'is-active':''} onClick={()=>setFullRecord(false)}>{year} · 12 months</button><button type="button" className={fullRecord?'is-active':''} onClick={()=>setFullRecord(true)}>1950—2025</button></div>
        <TimeSeries index={displayedIndex} frequency="monthly" tiles={[selectedId]} start={fullRecord?'1950-01':`${year}-01`} end={fullRecord?'2025-12':`${year}-12`} highlightedMonth={displayedMonth} compact/>
      </aside>}
    </div>
    <footer className="earth-footer shell"><div><span className="earth-live-dot"/><strong>66</strong> monthly layers <span className="footer-divider">/</span><strong>34</strong> annual layers</div><span>162 planning cells · read-only intranet</span><a href="https://doi.org/10.1038/s41597-026-08312-x" target="_blank" rel="noreferrer">OUR PAPER · SCIENTIFIC DATA (2026) ↗</a></footer>
    <div className="earth-contact shell"><ContactLink/><PaperCitation compact/></div>
  </section>;
}
