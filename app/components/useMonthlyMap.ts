"use client";
import { useEffect,useState } from "react";
import { IS_STATIC_EXPORT } from "../lib/base-path";
import { nextMonth } from "./monthly-timeline";

export type MonthlyLayer={id:string;title:string;family:string;theme:string;units:string};
export type MapLegend=MonthlyLayer & {minimum:number;maximum:number;palette:string[];first_month:string;last_month:string};

type MapFrame={key:string;index:string;month:string;url:string;image:HTMLImageElement};
const frames=new Map<string,MapFrame>();
const pending=new Map<string,Promise<MapFrame>>();
const FRAME_LIMIT=18;

function loadFrame(index:string,month:string):Promise<MapFrame> {
  const key=`${index}/${month}`,cached=frames.get(key);
  if(cached) {frames.delete(key);frames.set(key,cached);return Promise.resolve(cached);}
  const existing=pending.get(key);if(existing)return existing;
  const request=(async()=> {
    const controller=new AbortController();
    const timeout=window.setTimeout(()=>controller.abort(),15000);
    let url:string|null=null;
    try {
      const response=await fetch(`/api/map?${new URLSearchParams({index,month})}`,{signal:controller.signal});
      if(!response.ok) {const body=await response.json() as {error?:string};throw new Error(body.error??"Spatial preview unavailable");}
      url=URL.createObjectURL(await response.blob());
      const image=new Image();image.decoding="async";image.src=url;
      await image.decode();
      const frame={key,index,month,url,image};frames.set(key,frame);
      while(frames.size>FRAME_LIMIT) {
        const oldest=frames.keys().next().value!;
        URL.revokeObjectURL(frames.get(oldest)!.url);frames.delete(oldest);
      }
      return frame;
    } catch(reason) {if(url)URL.revokeObjectURL(url);throw reason;}
    finally {window.clearTimeout(timeout);}
  })();
  pending.set(key,request);
  void request.finally(()=>pending.delete(key)).catch(()=>{});
  return request;
}

export function useMonthlyMap(index:string,month:string,prefetch=false) {
  const [legends,setLegends]=useState<MapLegend[]>([]);
  const [state,setState]=useState<{key:string;frame:MapFrame|null;loading:boolean;error:string}>({key:"",frame:null,loading:true,error:""});
  const [revision,setRevision]=useState(0);
  const key=`${index}/${month}`;
  useEffect(()=>{
    if (IS_STATIC_EXPORT) return;
    const controller=new AbortController();
    fetch("/api/map-metadata",{signal:controller.signal}).then(async response=> {
      const body=await response.json() as {layers?:MapLegend[]};
      if(response.ok) setLegends(body.layers ?? []);
    }).catch(()=>{});
    return()=>controller.abort();
  },[]);
  useEffect(()=>{
    if (IS_STATIC_EXPORT) return;
    let disposed=false;
    setState(previous=>({...previous,key,loading:true,error:""}));
    const timer=window.setTimeout(()=> {
      loadFrame(index,month).then(frame=> {if(!disposed)setState({key,frame,loading:false,error:""});}).catch(reason=> {
        if(!disposed)setState(previous=>({...previous,key,loading:false,error:reason.name==="AbortError"?"Spatial preview timed out. Press play to retry.":reason.message}));
      });
    },frames.has(key)?0:120);
    return()=>{disposed=true;clearTimeout(timer);};
  },[key,index,month,revision]);
  const loading=IS_STATIC_EXPORT?false:(state.key!==key||state.loading);
  const ready=IS_STATIC_EXPORT?false:(!loading&&!state.error&&state.frame?.key===key);
  useEffect(()=> {
    if(!prefetch||!ready)return;
    for(const offset of [1,2])void loadFrame(index,nextMonth(month,offset)).catch(()=>{});
  },[index,month,prefetch,ready]);
  return {frame:state.frame,url:state.frame?.url??null,ready,loading,error:state.key===key?state.error:"",legend:legends.find(layer=>layer.id===(state.frame?.index??index)),retry:()=>setRevision(value=>value+1)};
}
