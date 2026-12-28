import type { AnalysisInsight } from "./analysisTypes";
export function insightCards(insights:AnalysisInsight[]) {
  return insights.map(v=>({...v, topic:v.category}));
}
