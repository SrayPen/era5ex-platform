export const PAPER_URL="https://doi.org/10.1038/s41597-026-08312-x";

export function PaperCitation({compact=false}:{compact?:boolean}) {
  const reference=<p className="paper-reference">Peng, S., Luo, S., Wang, B. <em>et al.</em> A global 0.1-degree gridded dataset of single and compound temperature and precipitation extremes from 1950 to 2025. <em>Sci Data</em> (2026). <a href={PAPER_URL} target="_blank" rel="noreferrer">doi:10.1038/s41597-026-08312-x ↗</a></p>;
  return compact ? <details className="paper-citation"><summary>Our paper · Peng et al., Scientific Data (2026) ↗</summary>{reference}</details> : <div className="paper-citation">{reference}</div>;
}
