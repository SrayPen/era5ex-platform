/**
 * Plain-language reading of `recombines_to_annual_by`.
 *
 * The attribute exists because four aggregation rules coexist among the 26
 * indices and the variable name alone does not distinguish them. Misusing one
 * raises no error — it returns a plausible wrong number — so the rule is spelled
 * out wherever a layer is shown.
 */
export type RecombinationRule =
  | "sum"
  | "max"
  | "min"
  | "daymean"
  | "ratio"
  | "none";

export const RECOMBINATION: Record<
  string,
  { title: string; description: string; formula?: string }
> = {
  sum: {
    title: "Additive — add the twelve months",
    description:
      "Each day contributes to exactly one month, so the twelve monthly values sum to the annual value. Seven of these reproduce the annual product bit for bit.",
    formula: "annual = sum(month[1..12])",
  },
  max: {
    title: "Extremal — take the largest month",
    description:
      "The annual value is the largest of the twelve monthly maxima. Each candidate lies inside one month, so nothing is lost at the boundary.",
    formula: "annual = max(month[1..12])",
  },
  min: {
    title: "Extremal — take the smallest month",
    description:
      "The annual value is the smallest of the twelve monthly minima. Both indices in this class reproduce the annual product exactly.",
    formula: "annual = min(month[1..12])",
  },
  daymean: {
    title: "Day-weighted mean — weight by days in month",
    description:
      "A percentage or a mean per day must be weighted by the number of days in each month. A plain arithmetic mean over the twelve months is wrong, because February and July do not carry equal weight.",
    formula:
      "annual = sum(month[m] * days_in_month[m]) / sum(days_in_month[m])",
  },
  ratio: {
    title: "Ratio — recombine numerator and denominator separately",
    description:
      "SDII is wet-day precipitation divided by the wet-day count, so the annual value is the wet-day-weighted mean of the monthly values — equivalently, total wet-day precipitation over total wet days.",
    formula: "annual = sum(PRCPTOT[1..12]) / sum(R1mm[1..12])",
  },
  none: {
    title: "Not aggregable — truncated at the month boundary",
    description:
      "This statistic takes an extremum over a continuous run, and a run can straddle a month boundary. The monthly value is the longest run lying entirely inside the month, which is a distinct statistic rather than an approximation of the annual one. Measured globally, truncation discards 47.5 days on average for CDD and 6.4 for CWD.",
  },
};

/** Binary units with IEC names, matching what the Python CLI prints. */
export function humanBytes(value: number | null | undefined): string {
  if (value == null) return "unknown";
  if (value < 1024) return `${value} B`;
  const units = ["KiB", "MiB", "GiB", "TiB"];
  let size = value / 1024;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size.toFixed(2)} ${units[unit]}`;
}
