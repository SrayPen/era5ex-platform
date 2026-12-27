export const FIRST_MONTH="1950-01";
export const LAST_MONTH="2025-12";
export const MONTH_COUNT=912;
export const PLAYBACK_SPEEDS=[0.5,1,2,4] as const;

export function monthNumber(month:string) {
  const [year,m]=month.split("-").map(Number);
  return (year-1950)*12+m-1;
}
export function monthAt(value:number) {
  return `${1950+Math.floor(value/12)}-${String(value%12+1).padStart(2,"0")}`;
}
export function nextMonth(month:string,offset=1) {
  return monthAt((monthNumber(month)+offset)%MONTH_COUNT);
}
