export interface ReviewSession {
  date: string;
  qty: number;
}

export interface Topic {
  id: string;
  name: string;
  reviews: ReviewSession[];
  targetQty: number; // The selected preset for this topic
}

export interface Subject {
  id: string;
  name: string;
  topics: Topic[];
}

export interface MistakeEntry {
  id: string;
  subjectId: string;
  topicId: string;
  questionText: string;
  notes: string; // "Conteúdo específico" or analysis
  date: string;
  tags: string[]; // For filtering
  frequency: number; // How many times this specific content appeared
}

export interface AppState {
  subjects: Subject[];
  mistakes: MistakeEntry[];
  qtyPresets: number[];
}

export interface AnalysisResult {
  isDuplicate: boolean;
  similarId?: string;
  similarityScore: number;
  frequencyCount: number;
  analysis: string;
  suggestedTags: string[];
}

export interface ExamConfig {
  name: string;
  date: string; // ISO date string
}
