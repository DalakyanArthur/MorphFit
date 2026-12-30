export type AnalysisInsight = {
  category:string;
  confidence:string;
  finding:string;
  title: string;
  explanation: string;
  recommendation?: string;
  type: string;
  refs: string[];
  evidence: string[];
};
export type AnalysisState = {
  enough: boolean;
  days: number;
  count: number;
  stale: boolean;
  configured: boolean;
  running?: boolean;
  limited?: boolean;
  external?: boolean;
  error?: string;
  localCards?: AnalysisInsight[];
  result: null | {
    created: string;
    start: string;
    end: string;
    insights: AnalysisInsight[];
  };
};
