import {
  db,
  type ExtractionRecord,
  type ExtractionColumnRecord,
  type PaperRecord,
  type ProjectRecord,
  type ProtocolRecord,
  type QualityScoreRecord,
  type ScreeningLogRecord,
} from "../db/schema";
import { defaultExtractionColumns, defaultQualityCriteria, qualityRubricSignature } from "../modules/extraction/extractionStorage";

export const DEMO_PROJECT_ID = "openlitreview-demo-project-v1";

interface DemoPaper extends Omit<PaperRecord, "projectId" | "importedAt" | "source" | "sourceDb"> {
  venue: string;
}

const demoPapers: DemoPaper[] = [
  {
    id: "openlitreview-demo-bengio-2003",
    title: "A Neural Probabilistic Language Model",
    authors: ["Yoshua Bengio", "Réjean Ducharme", "Pascal Vincent", "Christian Jauvin"],
    year: 2003,
    doi: "10.1162/153244303322533223",
    abstract: "This foundational study jointly learns distributed word representations and a probability function for word sequences to improve language-model generalization.",
    bibtexKey: "bengio2003neural",
    pdfFilename: null,
    venue: "Journal of Machine Learning Research",
    pages: [{
      page: 1,
      text: "A Neural Probabilistic Language Model. We propose to fight the curse of dimensionality by learning a distributed representation for words. Traditional but very successful approaches based on n-grams obtain generalization by concatenating very short overlapping sequences seen during training. The model learns simultaneously a distributed representation for each word along with the probability function for word sequences, expressed in terms of these representations.",
    }],
  },
  {
    id: "openlitreview-demo-mikolov-2010",
    title: "Recurrent neural network based language model",
    authors: ["Tomáš Mikolov", "Martin Karafiát", "Lukáš Burget", "Jan Černocký", "Sanjeev Khudanpur"],
    year: 2010,
    doi: "10.21437/Interspeech.2010-343",
    abstract: "The paper presents a recurrent neural language model and compares its perplexity and speech-recognition performance with backoff language models.",
    bibtexKey: "mikolov2010recurrent",
    pdfFilename: null,
    venue: "Interspeech 2010",
    pages: [{
      page: 1,
      text: "Recurrent neural network based language model. A new recurrent neural network based language model (RNN LM) with applications to speech recognition is presented. Results indicate that it is possible to obtain around 50% reduction of perplexity by using mixture of several RNN LMs, compared to a state of the art backoff language model. Speech recognition experiments show around 18% reduction of word error rate on the Wall Street Journal task.",
    }],
  },
  {
    id: "openlitreview-demo-sutskever-2014",
    title: "Sequence to Sequence Learning with Neural Networks",
    authors: ["Ilya Sutskever", "Oriol Vinyals", "Quoc V. Le"],
    year: 2014,
    doi: "10.48550/arXiv.1409.3215",
    abstract: "An encoder-decoder approach uses stacked LSTMs to map input sequences to fixed-dimensional vectors and decode target sequences.",
    bibtexKey: "sutskever2014sequence",
    pdfFilename: null,
    venue: "Advances in Neural Information Processing Systems",
    pages: [{
      page: 1,
      text: "Sequence to Sequence Learning with Neural Networks. We present a general end-to-end approach to sequence learning that makes minimal assumptions on the sequence structure. Our method uses a multilayered Long Short-Term Memory (LSTM) to map the input sequence to a vector of a fixed dimensionality, and then another deep LSTM to decode the target sequence from the vector. On an English to French translation task, the translations produced by the LSTM achieve a BLEU score of 34.8 on the entire test set. A phrase-based SMT system achieves a BLEU score of 33.3 on the same dataset.",
    }],
  },
  {
    id: "openlitreview-demo-vaswani-2017",
    title: "Attention Is All You Need",
    authors: ["Ashish Vaswani", "Noam Shazeer", "Niki Parmar", "Jakob Uszkoreit", "Llion Jones", "Aidan N. Gomez", "Łukasz Kaiser", "Illia Polosukhin"],
    year: 2017,
    doi: "10.48550/arXiv.1706.03762",
    abstract: "The Transformer replaces recurrent and convolutional sequence models with an architecture based solely on attention mechanisms.",
    bibtexKey: "vaswani2017attention",
    pdfFilename: null,
    venue: "Advances in Neural Information Processing Systems",
    pages: [{
      page: 1,
      text: "Attention Is All You Need. The dominant sequence transduction models are based on complex recurrent or convolutional neural networks that include an encoder and a decoder. We propose a new simple network architecture, the Transformer, based solely on attention mechanisms, dispensing with recurrence and convolutions entirely. Our model achieves 28.4 BLEU on the WMT 2014 English-to-German translation task.",
    }],
  },
  {
    id: "openlitreview-demo-devlin-2019",
    title: "BERT: Pre-training of Deep Bidirectional Transformers for Language Understanding",
    authors: ["Jacob Devlin", "Ming-Wei Chang", "Kenton Lee", "Kristina Toutanova"],
    year: 2019,
    doi: "10.18653/v1/N19-1423",
    abstract: "BERT pre-trains deep bidirectional text representations by conditioning jointly on left and right context, then fine-tunes them for language tasks.",
    bibtexKey: "devlin2019bert",
    pdfFilename: null,
    venue: "Proceedings of NAACL-HLT 2019",
    pages: [{
      page: 1,
      text: "BERT: Pre-training of Deep Bidirectional Transformers for Language Understanding. We introduce a new language representa- tion model called BERT, which stands for Bidirectional Encoder Representations from Transformers. BERT is designed to pre-train deep bidirectional representations from unlabeled text by jointly conditioning on both left and right context in all layers. It obtains new state-of-the-art results on eleven natural language processing tasks, including pushing the GLUE score to 80.5%.",
    }],
  },
];

const demoExtractionInputs = [
  {
    paperId: "openlitreview-demo-bengio-2003",
    values: [
      ["methodology", "Distributed neural word representations jointly model word-sequence probabilities.", "We propose to fight the curse of dimensionality by learning a distributed representation for words."],
      ["prior-baseline-built-upon", "Traditional n-gram language models.", "Traditional but very successful approaches based on n-grams obtain generalization by concatenating very short overlapping sequences seen during training."],
      ["historical-era-paradigm-stage", "Foundational distributed neural language modeling.", "The model learns simultaneously a distributed representation for each word along with the probability function for word sequences, expressed in terms of these representations."],
    ],
  },
  {
    paperId: "openlitreview-demo-mikolov-2010",
    values: [
      ["methodology", "A recurrent neural language model is applied to speech recognition.", "A new recurrent neural network based language model (RNN LM) with applications to speech recognition is presented."],
      ["prior-baseline-built-upon", "Backoff language models.", "compared to a state of the art backoff language model."],
      ["historical-era-paradigm-stage", "Classical recurrent neural language modeling.", "A new recurrent neural network based language model (RNN LM) with applications to speech recognition is presented."],
      ["key-metrics-results", "Approximately 50% perplexity reduction for a mixture of RNN LMs.", "around 50% reduction of perplexity by using mixture of several RNN LMs"],
    ],
  },
  {
    paperId: "openlitreview-demo-sutskever-2014",
    values: [
      ["methodology", "A stacked LSTM encoder-decoder maps and decodes sequences.", "Our method uses a multilayered Long Short-Term Memory (LSTM) to map the input sequence to a vector of a fixed dimensionality, and then another deep LSTM to decode the target sequence from the vector."],
      ["prior-baseline-built-upon", "Phrase-based statistical machine translation.", "A phrase-based SMT system achieves a BLEU score of 33.3 on the same dataset."],
      ["historical-era-paradigm-stage", "Neural sequence-to-sequence encoder-decoder models.", "We present a general end-to-end approach to sequence learning that makes minimal assumptions on the sequence structure."],
      ["key-metrics-results", "BLEU score 34.8 on the English–French test set.", "the translations produced by the LSTM achieve a BLEU score of 34.8 on the entire test set"],
    ],
  },
  {
    paperId: "openlitreview-demo-vaswani-2017",
    values: [
      ["methodology", "The Transformer uses attention without recurrence or convolutions.", "We propose a new simple network architecture, the Transformer, based solely on attention mechanisms, dispensing with recurrence and convolutions entirely."],
      ["prior-baseline-built-upon", "Recurrent and convolutional encoder-decoder models.", "The dominant sequence transduction models are based on complex recurrent or convolutional neural networks that include an encoder and a decoder."],
      ["historical-era-paradigm-stage", "Attention-based Transformer architecture.", "We propose a new simple network architecture, the Transformer, based solely on attention mechanisms"],
      ["key-metrics-results", "BLEU score 28.4 on WMT 2014 English-to-German.", "Our model achieves 28.4 BLEU on the WMT 2014 English-to-German translation task."],
    ],
  },
  {
    paperId: "openlitreview-demo-devlin-2019",
    values: [
      ["methodology", "BERT pre-trains bidirectional representations using both left and right context.", "BERT is designed to pre-train deep bidirectional representations from unlabeled text by jointly conditioning on both left and right context in all layers."],
      ["prior-baseline-built-upon", "Unlabeled text is used as the pretraining source.", "from unlabeled text by jointly conditioning on both left and right context"],
      ["historical-era-paradigm-stage", "Deep bidirectional Transformer pretraining.", "BERT is designed to pre-train deep bidirectional representations from unlabeled text by jointly conditioning on both left and right context in all layers."],
      ["key-metrics-results", "GLUE score 80.5%.", "including pushing the GLUE score to 80.5%."],
    ],
  },
] as const;

export async function loadDemoProject(): Promise<{ project: ProjectRecord; protocol: ProtocolRecord }> {
  return db.transaction(
    "rw",
    [
      db.projects,
      db.protocols,
      db.papers,
      db.intakeLogs,
      db.screeningLogs,
      db.extractions,
      db.extractionColumns,
      db.qualityRubrics,
      db.qualityScores,
    ],
    async () => {
      const existing = await db.projects.get(DEMO_PROJECT_ID);
      if (existing) {
        const protocol = await db.protocols.where("projectId").equals(DEMO_PROJECT_ID).first();
        if (!protocol) throw new Error("The existing demo project is incomplete; your other reviews were left untouched.");
        return { project: existing, protocol };
      }

      const now = new Date().toISOString();
      const project: ProjectRecord = {
        id: DEMO_PROJECT_ID,
        name: "DEMO — Historical Evolution of Neural Language Models",
        createdAt: now,
        updatedAt: now,
        extractionDefaultsVersion: 2,
        isDemo: true,
      };
      const protocol: ProtocolRecord = {
        id: "openlitreview-demo-protocol-v1",
        projectId: DEMO_PROJECT_ID,
        problemStatement: "Neural language modeling evolved from distributed word representations through recurrent and sequence-to-sequence models to attention-based and bidirectional Transformer pretraining.",
        picoc: {
          population: "Published language-modeling studies",
          intervention: "Neural language-model architecture",
          comparison: "N-gram, recurrent, encoder-decoder, and attention-based approaches",
          outcome: "Reported modeling methods, evaluation tasks, and evidence-backed limitations",
          context: "Research published from 2003 through 2019",
        },
        researchQuestions: [
          "How did neural language-model architectures change between 2003 and 2019?",
          "Which earlier modeling paradigms are explicitly used as baselines?",
        ],
        searchStrings: ["(\"neural language model\" OR Transformer OR BERT) AND (architecture OR pretraining)"],
        inclusionCriteria: ["Primary research describing a language-model architecture.", "Publication year is within 2003–2019."],
        exclusionCriteria: ["Non-primary summaries or papers outside the locked publication period."],
        startYear: 2003,
        endYear: 2019,
        createdAt: now,
        updatedAt: now,
        lockedAt: now,
      };
      const papers: PaperRecord[] = demoPapers.map((paper) => ({
        ...paper,
        projectId: DEMO_PROJECT_ID,
        source: "Demo fixture",
        sourceDb: "Demo bibliography",
        importedAt: now,
      }));
      const intakeLog = {
        id: "openlitreview-demo-intake-v1",
        projectId: DEMO_PROJECT_ID,
        sourceDb: "Demo bibliography",
        recordsIdentified: papers.length,
        uniqueAdded: papers.length,
        duplicatesRemoved: 0,
        createdAt: now,
      };
      const screeningLogs: ScreeningLogRecord[] = papers.flatMap((paper): ScreeningLogRecord[] => (
        (["title-abstract", "full-text"] as const).map((stage) => ({
          id: `${paper.id}-${stage}`,
          projectId: DEMO_PROJECT_ID,
          paperId: paper.id,
          stage,
          decision: "include",
          reason: "Illustrative preloaded demo decision; not a real researcher screening outcome.",
          reviewer: "Demo fixture — illustrative only",
          createdAt: now,
          humanConfirmed: true,
          aiAgreement: null,
          humanOverride: false,
        }))
      ));
      const extractions: ExtractionRecord[] = demoExtractionInputs.flatMap(({ paperId, values }) => (
        values.map(([columnKey, claim, quote]): ExtractionRecord => ({
          id: `${paperId}-${columnKey}`,
          projectId: DEMO_PROJECT_ID,
          paperId,
          columnKey,
          claim,
          quote,
          pageNumber: 1,
          verifiedAt: now,
          humanVerifiedAt: now,
          verificationStatus: "manual",
          createdAt: now,
        }))
      ));
      const columns: ExtractionColumnRecord[] = defaultExtractionColumns.map((column, position) => ({
        id: `${DEMO_PROJECT_ID}-${column.key}`,
        projectId: DEMO_PROJECT_ID,
        key: column.key,
        label: column.label,
        position,
        updatedAt: now,
      }));
      const rubric = {
        id: "openlitreview-demo-quality-rubric-v1",
        projectId: DEMO_PROJECT_ID,
        criteria: defaultQualityCriteria.map((criterion) => ({ ...criterion })),
        updatedAt: now,
      };
      const illustrativeScores: Array<Array<0 | 0.5 | 1>> = [
        [1, 0.5, 0.5, 0.5, 0, 1],
        [1, 0.5, 1, 0.5, 0.5, 1],
        [1, 1, 0.5, 1, 0.5, 1],
        [1, 1, 1, 1, 0.5, 1],
        [1, 1, 1, 1, 0.5, 1],
      ];
      const qualityScores: QualityScoreRecord[] = papers.map((paper, paperIndex) => ({
        id: `${paper.id}-demo-quality`,
        projectId: DEMO_PROJECT_ID,
        paperId: paper.id,
        criteria: defaultQualityCriteria.map((criterion, criterionIndex) => ({
          criterionId: criterion.id,
          question: criterion.question,
          score: illustrativeScores[paperIndex][criterionIndex],
          note: "DEMO ONLY: illustrative prefilled value, not a real researcher assessment. Review and confirm your own appraisal.",
          aiScore: null,
        })),
        totalScore: null,
        assessedAt: now,
        aiSuggestedAt: null,
        humanConfirmedAt: null,
        rubricSignature: qualityRubricSignature(defaultQualityCriteria),
      }));

      await db.projects.add(project);
      await db.protocols.add(protocol);
      await db.papers.bulkAdd(papers);
      await db.intakeLogs.add(intakeLog);
      await db.screeningLogs.bulkAdd(screeningLogs);
      await db.extractions.bulkAdd(extractions);
      await db.extractionColumns.bulkAdd(columns);
      await db.qualityRubrics.add(rubric);
      await db.qualityScores.bulkAdd(qualityScores);
      return { project, protocol };
    },
  );
}
