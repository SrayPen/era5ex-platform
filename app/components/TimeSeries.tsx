"use client";

import { useEffect, useState } from "react";
import { IS_STATIC_EXPORT } from "../lib/base-path";
import { queryPointSeries } from "../lib/duckdb";

type Preview = { index:string; frequency:string; tile:string; longitude:number; latitude:number; units:string; samples:{time:string;value:number|null}[] };

export function TimeSeries({index,frequency,tiles,start,end,highlightedMonth,compact=false}:{index?:string;frequency:string;tiles:string[];start:string;end:string;highlightedMonth?:string;compact?:boolean}) {
  const [selectedTile,setSelectedTile] = useState("h14v02");
  const tile = tiles.includes(selectedTile) ? selectedTile : tiles[0];
  const requestKey = index && tile ? `${index}|${frequency}|${tile}|${start}|${end}` : "";
  const [result,setResult] = useState<{key:string;data:Preview|null;error:string}>({key:"",data:null,error:""});
  useEffect(() => {
    if (!index || !tile) return;
    const controller = new AbortController();
    const freq = frequency === "annual" ? "annual" : "monthly";
    const loadFromDuckDB = () =>
      queryPointSeries({ indexId: index, frequency: freq, tileId: tile, start, end });
    const promise = IS_STATIC_EXPORT
      ? loadFromDuckDB()
      : fetch(`/api/preview?${new URLSearchParams({index,frequency,tile,start,end})}`,{signal:controller.signal}).then(async response => {
          if (response.status === 404) return loadFromDuckDB();
          const body = await response.json() as Preview & { error?:string };
          if (!response.ok) throw new Error(body.error ?? "Preview unavailable");
          return body;
        }).catch(reason => {
          if (reason?.name === "AbortError") throw reason;
          return loadFromDuckDB();
        });
    promise.then(body => {
      if (!controller.signal.aborted) setResult({key:requestKey,data:body,error:""});
    }).catch(reason => {
      if (reason?.name !== "AbortError" && !controller.signal.aborted) setResult({key:requestKey,data:null,error:reason.message ?? "Preview unavailable"});
    });
    return () => controller.abort();
  },[index,frequency,tile,start,end,requestKey]);
  const isCurrent = Boolean(requestKey) && result.key === requestKey;
  const data = isCurrent ? result.data : null;
  const error = isCurrent ? result.error : "";
  const loading = Boolean(requestKey) && !isCurrent;
  const values = data?.samples.filter(item => item.value !== null).map(item => item.value as number) ?? [];
  const minimum = values.length ? Math.min(...values) : 0, maximum = values.length ? Math.max(...values) : 1;
  const range = maximum-minimum || 1;
  const line = data?.samples.map((sample,i) => {
    if (sample.value === null) return "";
    const x=90+i/Math.max(1,data.samples.length-1)*780, y=184-(sample.value-minimum)/range*146;
    const isStart = i === 0 || data.samples[i - 1].value === null;
    return `${isStart?"M":"L"}${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(" ") ?? "";
  const highlighted=data?.samples.findIndex(sample=>sample.time===highlightedMonth) ?? -1;
  const highlightedValue=highlighted>=0?data?.samples[highlighted].value:null;
  const highlightedX=highlighted>=0?90+highlighted/Math.max(1,(data?.samples.length??1)-1)*780:0;
  return <section className={`series-panel${compact?' series-compact':''}`} aria-labelledby="series-title">
    <div className="series-heading"><div><p className="series-kicker">READ-ONLY DATA VIEW</p><h3 id="series-title">{frequency === "monthly"?"Monthly":"Annual"} extremes <span>/{index ?? "—"}</span></h3></div><label className="series-tile"><span className="sr-only">Time-series grid centre</span><select value={tile ?? ""} disabled={!tiles.length} onChange={event => setSelectedTile(event.target.value)}>{!tiles.length && <option value="">Choose a grid</option>}{tiles.map(id => <option key={id} value={id}>{id}</option>)}</select></label></div>
    {!tile || !index ? <p className="series-message">Select an index and at least one grid to see its time series.</p>
      : loading ? <p className="series-message" role="status">Loading index values…</p>
      : error ? <p className="series-message" role="status">{error}</p>
      : !values.length ? <p className="series-message">No land value at this grid centre in the selected period.</p>
      : <><svg className="series-chart" viewBox="0 0 900 220" role="img" aria-label={`${index} ${frequency} time series at ${tile}, ${data?.units}`}>
        {[0,1,2,3].map(row => <g key={row}><line x1="90" x2="870" y1={38+row*146/3} y2={38+row*146/3} stroke="#78918b33" strokeDasharray="3 5"/><text x="78" y={42+row*146/3} textAnchor="end">{(maximum-row*range/3).toFixed(1)}</text></g>)}
        <path d={line} fill="none" stroke="#a2d4c4" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        {highlightedValue!==null&&highlightedValue!==undefined&&<g><line x1={highlightedX} x2={highlightedX} y1="28" y2="184" stroke="#e8bd77" strokeDasharray="4 4"/><circle cx={highlightedX} cy={184-(highlightedValue-minimum)/range*146} r="4" fill="#e8bd77"><title>{highlightedMonth}: {highlightedValue} {data?.units}</title></circle></g>}
        <text x="90" y="211">{data?.samples[0]?.time}</text><text x="870" y="211" textAnchor="end">{data?.samples.at(-1)?.time}</text>
      </svg><div className="series-meta"><span>{data?.samples.length} time steps · {data?.units}</span><span>Centre: {data?.longitude}°, {data?.latitude}°</span></div></>}
    <p className="series-note">Point sample at the selected grid centre, not an area mean. Browsing only; downloads and exports are disabled.</p>
  </section>;
}
