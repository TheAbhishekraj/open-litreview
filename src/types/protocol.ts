export interface Picoc {
  population: string;
  intervention: string;
  comparison: string;
  outcome: string;
  context: string;
}

export interface ProtocolDraft {
  problemStatement: string;
  picoc: Picoc;
  researchQuestions: string[];
  searchStrings: string[];
  inclusionCriteria: string[];
  exclusionCriteria: string[];
  startYear: number | null;
  endYear: number | null;
}

export const emptyProtocolDraft = (): ProtocolDraft => ({
  problemStatement: "",
  picoc: {
    population: "",
    intervention: "",
    comparison: "",
    outcome: "",
    context: "",
  },
  researchQuestions: [""],
  searchStrings: [""],
  inclusionCriteria: [""],
  exclusionCriteria: [""],
  startYear: null,
  endYear: null,
});

export interface RefinedProtocol extends ProtocolDraft {
  rationale?: string;
}
