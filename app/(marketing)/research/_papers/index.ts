import type { ComponentType } from "react";
import type { ResearchPaper } from "@/lib/research/papers";
import { AgentSkillsSupplyChain } from "./agent-skills-supply-chain";

/**
 * Each written paper's page body, by slug. A paper in lib/research/papers.ts
 * with no entry here gets the stub: its title, summary, and a link back.
 */
export const PAPER_BODIES: Record<string, ComponentType<{ paper: ResearchPaper }>> = {
  "agent-skills-supply-chain": AgentSkillsSupplyChain,
};
