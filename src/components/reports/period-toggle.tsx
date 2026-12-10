"use client";

import { useQueryStates } from "nuqs";

import { Segmented } from "@/components/ui/pills";
import { reportsParams, URL_OPTIONS } from "@/lib/search-params";

export function ReportPeriodToggle() {
  const [params, setParams] = useQueryStates(reportsParams, URL_OPTIONS);
  return (
    <Segmented
      label="Reporting period"
      value={params.period}
      onChange={(period) => void setParams({ period })}
      options={[
        { value: "90", label: "90 days" },
        { value: "180", label: "180 days" },
        { value: "365", label: "12 months" },
      ]}
    />
  );
}
