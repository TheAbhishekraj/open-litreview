import {
  db,
  type ExtractionColumnRecord,
  type ExtractionRecord,
  type IntakeLogRecord,
  type PaperRecord,
  type ProjectRecord,
  type ProtocolRecord,
  type QualityRubricRecord,
  type QualityScoreRecord,
  type ScreeningLogRecord,
} from "../db/schema";
import { defaultExtractionColumns, defaultQualityCriteria, qualityRubricSignature } from "../modules/extraction/extractionStorage";

export const DEMO_PROJECT_ID = "openlitreview-demo-project-v2";
const LEGACY_DEMO_PROJECT_ID = "openlitreview-demo-project-v1";

export const SHOWCASE_BUNDLE_FORMAT = "openlitreview-showcase-demo";
export const SHOWCASE_BUNDLE_VERSION = 1;

export interface ShowcaseBundle {
  format: typeof SHOWCASE_BUNDLE_FORMAT;
  version: typeof SHOWCASE_BUNDLE_VERSION;
  exportedAt: string;
  copyrightNotice: string;
  data: {
    project: ProjectRecord;
    protocol: ProtocolRecord | null;
    papers: Array<Omit<PaperRecord, "pages">>;
    intakeLogs: IntakeLogRecord[];
    screeningLogs: ScreeningLogRecord[];
    extractions: ExtractionRecord[];
    extractionColumns: ExtractionColumnRecord[];
    qualityRubrics: QualityRubricRecord[];
    qualityScores: QualityScoreRecord[];
  };
}

interface DemoPaper extends Omit<PaperRecord, "projectId" | "importedAt" | "source"> {
  venue: string;
}

const demoPapers: DemoPaper[] = [
  {
    id: "openlitreview-demo-bengio-2003",
    title: "A Neural Probabilistic Language Model",
    authors: ["Yoshua Bengio", "Réjean Ducharme", "Pascal Vincent", "Christian Jauvin"],
    year: 2003,
    doi: "10.1162/153244303322533223",
    openAccessPdfUrl: "https://www.jmlr.org/papers/volume3/bengio03a/bengio03a.pdf",
    abstract: "This foundational study jointly learns distributed word representations and a probability function for word sequences to improve language-model generalization.",
    bibtexKey: "bengio2003neural",
    pdfFilename: "bengio2003-neural-lm.pdf",
    sourceDb: "OpenAlex",
    sourceDbs: ["OpenAlex"],
    venue: "Journal of Machine Learning Research",
    pages: [{
      page: 1,
      text: "A Neural Probabilistic Language Model. A fundamental problem in statistical language modeling is the curse of dimensionality when modeling discrete word sequences. We propose to fight the curse of dimensionality by learning a distributed representation for words. Traditional but very successful approaches based on n-grams obtain generalization by concatenating very short overlapping sequences seen during training. The model learns simultaneously a distributed representation for each word along with the probability function for word sequences, expressed in terms of these representations. Experiments on the Brown corpus and Associated Press news show perplexity improvements of up to 24% compared with smoothed n-gram models. Training neural networks over large vocabularies remains computationally expensive and relies on short fixed context windows. Future work should scale distributed representations to much larger corpora and longer-range syntactic dependencies.",
    }],
  },
  {
    id: "openlitreview-demo-mikolov-2010",
    title: "Recurrent neural network based language model",
    authors: ["Tomáš Mikolov", "Martin Karafiát", "Lukáš Burget", "Jan Černocký", "Sanjeev Khudanpur"],
    year: 2010,
    doi: "10.21437/Interspeech.2010-343",
    openAccessPdfUrl: "https://www.isca-archive.org/interspeech_2010/mikolov10_interspeech.pdf",
    abstract: "The paper presents a recurrent neural language model and compares its perplexity and speech-recognition performance with backoff language models.",
    bibtexKey: "mikolov2010recurrent",
    pdfFilename: "mikolov2010-rnnlm.pdf",
    sourceDb: "OpenAlex",
    sourceDbs: ["OpenAlex"],
    venue: "Interspeech 2010",
    pages: [{
      page: 1,
      text: "Recurrent neural network based language model. Fixed-context language models struggle to capture variable-length historical context in speech recognition. A new recurrent neural network based language model (RNN LM) with applications to speech recognition is presented. Results indicate that it is possible to obtain around 50% reduction of perplexity by using mixture of several RNN LMs, compared to a state of the art backoff language model. Speech recognition experiments show around 18% reduction of word error rate on the Wall Street Journal task. Training was performed on Penn Treebank and Wall Street Journal speech corpora using standard CPU hardware. However, sequential backpropagation through time slows training and limits scalability to very large corpora. Further investigation is needed on efficient parallelization and long-term dependency modeling.",
    }],
  },
  {
    id: "openlitreview-demo-sutskever-2014",
    title: "Sequence to Sequence Learning with Neural Networks",
    authors: ["Ilya Sutskever", "Oriol Vinyals", "Quoc V. Le"],
    year: 2014,
    doi: "10.48550/arXiv.1409.3215",
    openAccessPdfUrl: "https://arxiv.org/pdf/1409.3215.pdf",
    abstract: "An encoder-decoder approach uses stacked LSTMs to map input sequences to fixed-dimensional vectors and decode target sequences.",
    bibtexKey: "sutskever2014sequence",
    pdfFilename: "sutskever2014-seq2seq.pdf",
    sourceDb: "arXiv",
    sourceDbs: ["arXiv"],
    venue: "Advances in Neural Information Processing Systems",
    pages: [{
      page: 1,
      text: "Sequence to Sequence Learning with Neural Networks. Standard deep neural networks cannot easily be applied to problems whose inputs and targets are encoded as variable-length sequences. We present a general end-to-end approach to sequence learning that makes minimal assumptions on the sequence structure. Our method uses a multilayered Long Short-Term Memory (LSTM) to map the input sequence to a vector of a fixed dimensionality, and then another deep LSTM to decode the target sequence from the vector. On the WMT-14 English to French translation task, the translations produced by the LSTM achieve a BLEU score of 34.8 on the entire test set using an 8-GPU training setup. A phrase-based SMT system achieves a BLEU score of 33.3 on the same dataset. Compressing long source sentences into a single fixed-size vector can degrade performance on lengthy inputs. Future work should explore non-bottlenecked alignment and attention mechanisms for long sequences.",
    }],
  },
  {
    id: "openlitreview-demo-vaswani-2017",
    title: "Attention Is All You Need",
    authors: ["Ashish Vaswani", "Noam Shazeer", "Niki Parmar", "Jakob Uszkoreit", "Llion Jones", "Aidan N. Gomez", "Łukasz Kaiser", "Illia Polosukhin"],
    year: 2017,
    doi: "10.48550/arXiv.1706.03762",
    openAccessPdfUrl: "https://arxiv.org/pdf/1706.03762.pdf",
    abstract: "The Transformer replaces recurrent and convolutional sequence models with an architecture based solely on attention mechanisms.",
    bibtexKey: "vaswani2017attention",
    pdfFilename: "vaswani2017-transformer.pdf",
    sourceDb: "arXiv",
    sourceDbs: ["arXiv"],
    venue: "Advances in Neural Information Processing Systems",
    pages: [{
      page: 1,
      text: "Attention Is All You Need. The dominant sequence transduction models are based on complex recurrent or convolutional neural networks that include an encoder and a decoder, whose sequential computation precludes parallelization within training examples. We propose a new simple network architecture, the Transformer, based solely on attention mechanisms, dispensing with recurrence and convolutions entirely. Models were trained on 8 NVIDIA P100 GPUs using the WMT 2014 English-to-German and English-to-French datasets. Our model achieves 28.4 BLEU on the WMT 2014 English-to-German translation task and 41.8 BLEU on English-to-French. Self-attention incurs quadratic computational complexity in sequence length, making very long documents costly. Extending attention-based models to multimodal inputs and longer context windows remains an open research direction.",
    }],
  },
  {
    id: "openlitreview-demo-devlin-2019",
    title: "BERT: Pre-training of Deep Bidirectional Transformers for Language Understanding",
    authors: ["Jacob Devlin", "Ming-Wei Chang", "Kenton Lee", "Kristina Toutanova"],
    year: 2019,
    doi: "10.18653/v1/N19-1423",
    openAccessPdfUrl: "https://aclanthology.org/N19-1423.pdf",
    abstract: "BERT pre-trains deep bidirectional text representations by conditioning jointly on left and right context, then fine-tunes them for language tasks.",
    bibtexKey: "devlin2019bert",
    pdfFilename: "devlin2019-bert.pdf",
    sourceDb: "ACL Anthology",
    sourceDbs: ["ACL Anthology"],
    venue: "Proceedings of NAACL-HLT 2019",
    pages: [{
      page: 1,
      text: "BERT: Pre-training of Deep Bidirectional Transformers for Language Understanding. Existing strategies for applying pre-trained language representations to downstream tasks are constrained by unidirectional architectures that restrict context. We introduce a new language representation model called BERT, which stands for Bidirectional Encoder Representations from Transformers. BERT is designed to pre-train deep bidirectional representations from unlabeled text by jointly conditioning on both left and right context in all layers. Pre-training used BooksCorpus and English Wikipedia on Cloud TPUs. It obtains new state-of-the-art results on eleven natural language processing tasks, including pushing the GLUE score to 80.5%. Masked language modeling creates a pre-train and fine-tune discrepancy because the mask token does not appear during fine-tuning. Further work is needed on multilingual transfer, pre-training efficiency, and reducing downstream compute demands.",
    }],
  },
];

const demoExcludedPapers: DemoPaper[] = [
  {
    id: "openlitreview-demo-excluded-stage-a",
    title: "Scaling Laws for Sparse Mixture-of-Experts Language Models (Illustrative Stage A Exclusion)",
    authors: ["Example Author A", "Example Author B"],
    year: 2021,
    doi: null,
    openAccessPdfUrl: null,
    abstract: "Illustrative out-of-range record published after the locked 2003–2019 protocol window, included solely to demonstrate Stage A PRISMA exclusion tracking.",
    bibtexKey: "example2021moe",
    pdfFilename: null,
    sourceDb: "arXiv",
    sourceDbs: ["arXiv"],
    venue: "arXiv Preprint",
    pages: [],
  },
  {
    id: "openlitreview-demo-excluded-stage-b",
    title: "Rule-Based Finite-State Morphological Parsing for Lexicon Generation (Illustrative Stage B Exclusion)",
    authors: ["Example Author C", "Example Author D"],
    year: 2015,
    doi: null,
    openAccessPdfUrl: null,
    abstract: "Evaluates a hand-crafted finite-state morphological analyzer rather than a neural language model architecture, used to demonstrate Stage B full-text exclusion.",
    bibtexKey: "example2015fst",
    pdfFilename: null,
    sourceDb: "ACL Anthology",
    sourceDbs: ["ACL Anthology"],
    venue: "Workshop on Morphological Analysis",
    pages: [],
  },
];

const demoExtractionInputs: Array<{
  paperId: string;
  values: ReadonlyArray<readonly [string, string, string]>;
}> = [
  {
    paperId: "openlitreview-demo-bengio-2003",
    values: [
      ["problem-statement", "Curse of dimensionality in discrete statistical language modeling.", "A fundamental problem in statistical language modeling is the curse of dimensionality when modeling discrete word sequences."],
      ["methodology", "Distributed neural word representations jointly model word-sequence probabilities.", "We propose to fight the curse of dimensionality by learning a distributed representation for words."],
      ["hardware-dataset", "Brown corpus and Associated Press news corpora.", "Experiments on the Brown corpus and Associated Press news show perplexity improvements of up to 24% compared with smoothed n-gram models."],
      ["key-metrics-results", "Perplexity reduction of up to 24% over smoothed n-gram models.", "perplexity improvements of up to 24% compared with smoothed n-gram models."],
      ["limitations", "High training cost on large vocabularies and fixed context windows.", "Training neural networks over large vocabularies remains computationally expensive and relies on short fixed context windows."],
      ["research-gap", "Scaling distributed representations to larger corpora and longer dependencies.", "Future work should scale distributed representations to much larger corpora and longer-range syntactic dependencies."],
      ["study-period-data-span", "Fixed short overlapping word sequences (2003 publication).", "The model learns simultaneously a distributed representation for each word along with the probability function for word sequences, expressed in terms of these representations."],
      ["prior-baseline-built-upon", "Smoothed n-gram language models.", "Traditional but very successful approaches based on n-grams obtain generalization by concatenating very short overlapping sequences seen during training."],
      ["historical-era-paradigm-stage", "Foundational distributed neural language modeling.", "We propose to fight the curse of dimensionality by learning a distributed representation for words."],
    ],
  },
  {
    paperId: "openlitreview-demo-mikolov-2010",
    values: [
      ["problem-statement", "Fixed-context models struggle with variable-length history in speech recognition.", "Fixed-context language models struggle to capture variable-length historical context in speech recognition."],
      ["methodology", "Recurrent neural network language model (RNN LM) for speech recognition.", "A new recurrent neural network based language model (RNN LM) with applications to speech recognition is presented."],
      ["hardware-dataset", "Penn Treebank and Wall Street Journal speech corpora on CPU hardware.", "Training was performed on Penn Treebank and Wall Street Journal speech corpora using standard CPU hardware."],
      ["key-metrics-results", "50% perplexity reduction and 18% WER reduction on Wall Street Journal.", "around 50% reduction of perplexity by using mixture of several RNN LMs, compared to a state of the art backoff language model."],
      ["limitations", "Sequential backpropagation through time slows training and limits scalability.", "However, sequential backpropagation through time slows training and limits scalability to very large corpora."],
      ["research-gap", "Efficient parallelization and long-term dependency modeling.", "Further investigation is needed on efficient parallelization and long-term dependency modeling."],
      ["study-period-data-span", "Variable-length speech history on WSJ and Penn Treebank.", "Speech recognition experiments show around 18% reduction of word error rate on the Wall Street Journal task."],
      ["prior-baseline-built-upon", "Backoff language models.", "compared to a state of the art backoff language model."],
      ["historical-era-paradigm-stage", "Recurrent neural language modeling.", "A new recurrent neural network based language model (RNN LM) with applications to speech recognition is presented."],
    ],
  },
  {
    paperId: "openlitreview-demo-sutskever-2014",
    values: [
      ["problem-statement", "Variable-length input and target sequences are hard for standard DNNs.", "Standard deep neural networks cannot easily be applied to problems whose inputs and targets are encoded as variable-length sequences."],
      ["methodology", "Stacked LSTM encoder-decoder maps and decodes variable-length sequences.", "Our method uses a multilayered Long Short-Term Memory (LSTM) to map the input sequence to a vector of a fixed dimensionality, and then another deep LSTM to decode the target sequence from the vector."],
      ["hardware-dataset", "WMT-14 English-to-French translation task on an 8-GPU training setup.", "On the WMT-14 English to French translation task, the translations produced by the LSTM achieve a BLEU score of 34.8 on the entire test set using an 8-GPU training setup."],
      ["key-metrics-results", "BLEU score 34.8 vs 33.3 SMT baseline on English–French translation.", "the translations produced by the LSTM achieve a BLEU score of 34.8 on the entire test set using an 8-GPU training setup."],
      ["limitations", "Fixed-size bottleneck vector degrades performance on long source sentences.", "Compressing long source sentences into a single fixed-size vector can degrade performance on lengthy inputs."],
      ["research-gap", "Non-bottlenecked alignment and attention mechanisms for long sequences.", "Future work should explore non-bottlenecked alignment and attention mechanisms for long sequences."],
      ["study-period-data-span", "WMT-14 English-to-French benchmark evaluation.", "A phrase-based SMT system achieves a BLEU score of 33.3 on the same dataset."],
      ["prior-baseline-built-upon", "Phrase-based statistical machine translation (SMT).", "A phrase-based SMT system achieves a BLEU score of 33.3 on the same dataset."],
      ["historical-era-paradigm-stage", "Sequence-to-sequence encoder-decoder models.", "We present a general end-to-end approach to sequence learning that makes minimal assumptions on the sequence structure."],
    ],
  },
  {
    paperId: "openlitreview-demo-vaswani-2017",
    values: [
      ["problem-statement", "Sequential recurrence in encoder-decoder models prevents training parallelization.", "whose sequential computation precludes parallelization within training examples."],
      ["methodology", "Transformer architecture built solely on attention mechanisms without recurrence.", "We propose a new simple network architecture, the Transformer, based solely on attention mechanisms, dispensing with recurrence and convolutions entirely."],
      ["hardware-dataset", "8 NVIDIA P100 GPUs on WMT 2014 English-to-German and English-to-French.", "Models were trained on 8 NVIDIA P100 GPUs using the WMT 2014 English-to-German and English-to-French datasets."],
      ["key-metrics-results", "28.4 BLEU (En-De) and 41.8 BLEU (En-Fr) translation scores.", "Our model achieves 28.4 BLEU on the WMT 2014 English-to-German translation task and 41.8 BLEU on English-to-French."],
      ["limitations", "Quadratic self-attention complexity makes very long documents costly.", "Self-attention incurs quadratic computational complexity in sequence length, making very long documents costly."],
      ["research-gap", "Multimodal attention and longer context window efficiency.", "Extending attention-based models to multimodal inputs and longer context windows remains an open research direction."],
      ["study-period-data-span", "WMT 2014 English-to-German and English-to-French benchmarks.", "Models were trained on 8 NVIDIA P100 GPUs using the WMT 2014 English-to-German and English-to-French datasets."],
      ["prior-baseline-built-upon", "Recurrent and convolutional encoder-decoder models.", "The dominant sequence transduction models are based on complex recurrent or convolutional neural networks that include an encoder and a decoder"],
      ["historical-era-paradigm-stage", "Attention-based Transformer architecture.", "We propose a new simple network architecture, the Transformer, based solely on attention mechanisms"],
    ],
  },
  {
    paperId: "openlitreview-demo-devlin-2019",
    values: [
      ["problem-statement", "Unidirectional pretraining restricts context available to downstream tasks.", "Existing strategies for applying pre-trained language representations to downstream tasks are constrained by unidirectional architectures that restrict context."],
      ["methodology", "BERT pre-trains deep bidirectional Transformer representations from unlabeled text.", "BERT is designed to pre-train deep bidirectional representations from unlabeled text by jointly conditioning on both left and right context in all layers."],
      ["hardware-dataset", "BooksCorpus and English Wikipedia trained on Cloud TPUs.", "Pre-training used BooksCorpus and English Wikipedia on Cloud TPUs."],
      ["key-metrics-results", "GLUE score 80.5% across 11 NLP benchmark tasks.", "It obtains new state-of-the-art results on eleven natural language processing tasks, including pushing the GLUE score to 80.5%."],
      ["limitations", "Mask token discrepancy between pre-training and fine-tuning.", "Masked language modeling creates a pre-train and fine-tune discrepancy because the mask token does not appear during fine-tuning."],
      ["research-gap", "Multilingual transfer, pre-training efficiency, and lower compute demands.", "Further work is needed on multilingual transfer, pre-training efficiency, and reducing downstream compute demands."],
      ["study-period-data-span", "Large unlabeled BooksCorpus and Wikipedia pre-training.", "Pre-training used BooksCorpus and English Wikipedia on Cloud TPUs."],
      ["prior-baseline-built-upon", "Unidirectional pre-trained language representations.", "Existing strategies for applying pre-trained language representations to downstream tasks are constrained by unidirectional architectures that restrict context."],
      ["historical-era-paradigm-stage", "Bidirectional Transformer pretraining.", "BERT is designed to pre-train deep bidirectional representations from unlabeled text by jointly conditioning on both left and right context in all layers."],
    ],
  },
];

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
      // Remove legacy v1 demo fixture if present (never touches user projects).
      const legacy = await db.projects.get(LEGACY_DEMO_PROJECT_ID);
      if (legacy) {
        await deleteProjectRows(LEGACY_DEMO_PROJECT_ID);
      }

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
        prismaChecklist: {
          "1": true,
          "4": true,
          "5": true,
          "6": true,
          "7": true,
          "16": true,
          "17": true,
          "18": true,
          "27": true,
        },
      };
      const protocol: ProtocolRecord = {
        id: `${DEMO_PROJECT_ID}-protocol`,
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

      const allDemoPapers = [...demoPapers, ...demoExcludedPapers];
      const papers: PaperRecord[] = allDemoPapers.map((paper) => ({
        ...paper,
        projectId: DEMO_PROJECT_ID,
        source: "Demo fixture",
        importedAt: now,
      }));

      const intakeLogs: IntakeLogRecord[] = [
        {
          id: `${DEMO_PROJECT_ID}-intake-arxiv`,
          projectId: DEMO_PROJECT_ID,
          sourceDb: "arXiv",
          recordsIdentified: 4,
          uniqueAdded: 3,
          duplicatesRemoved: 1,
          createdAt: now,
        },
        {
          id: `${DEMO_PROJECT_ID}-intake-openalex`,
          projectId: DEMO_PROJECT_ID,
          sourceDb: "OpenAlex",
          recordsIdentified: 3,
          uniqueAdded: 2,
          duplicatesRemoved: 1,
          createdAt: now,
        },
        {
          id: `${DEMO_PROJECT_ID}-intake-acl`,
          projectId: DEMO_PROJECT_ID,
          sourceDb: "ACL Anthology",
          recordsIdentified: 2,
          uniqueAdded: 2,
          duplicatesRemoved: 0,
          createdAt: now,
        },
      ];

      const screeningLogs: ScreeningLogRecord[] = [
        // Stage A + Stage B for the 5 included papers (paired AI-vs-Human decisions)
        ...demoPapers.flatMap((paper, index): ScreeningLogRecord[] => {
          const overrideStageA = index === 1;
          return [
            {
              id: `${paper.id}-title-abstract`,
              projectId: DEMO_PROJECT_ID,
              paperId: paper.id,
              stage: "title-abstract",
              decision: "include",
              reason: "Illustrative preloaded demo decision; meets neural LM inclusion criteria.",
              reviewer: "Demo fixture — illustrative only",
              createdAt: now,
              humanConfirmed: true,
              aiDecision: overrideStageA ? "borderline" : "include",
              aiConfidence: overrideStageA ? 0.58 : 0.94,
              aiRationaleQuote: paper.abstract.slice(0, 90),
              aiAgreement: !overrideStageA,
              humanOverride: overrideStageA,
            },
            {
              id: `${paper.id}-full-text`,
              projectId: DEMO_PROJECT_ID,
              paperId: paper.id,
              stage: "full-text",
              decision: "include",
              reason: "Illustrative preloaded demo decision; full-text architecture confirmed.",
              reviewer: "Demo fixture — illustrative only",
              createdAt: now,
              humanConfirmed: true,
              aiDecision: "include",
              aiConfidence: 0.96,
              aiRationaleQuote: paper.abstract.slice(0, 90),
              aiAgreement: true,
              humanOverride: false,
            },
          ];
        }),
        // Stage A exclusion (out of locked 2003-2019 date range)
        {
          id: "openlitreview-demo-excluded-stage-a-title-abstract",
          projectId: DEMO_PROJECT_ID,
          paperId: "openlitreview-demo-excluded-stage-a",
          stage: "title-abstract",
          decision: "exclude",
          reason: "Out of date range",
          exclusionReason: "Out of date range",
          reviewer: "Demo fixture — illustrative only",
          createdAt: now,
          humanConfirmed: true,
          aiDecision: "exclude",
          aiConfidence: 0.91,
          aiRationaleQuote: "Illustrative out-of-range record published after the locked 2003–2019 protocol window",
          aiSuggestedExclusionReason: "Out of date range",
          aiAgreement: true,
          humanOverride: false,
        },
        // Stage B exclusion (passed Stage A, excluded at full text for wrong intervention)
        {
          id: "openlitreview-demo-excluded-stage-b-title-abstract",
          projectId: DEMO_PROJECT_ID,
          paperId: "openlitreview-demo-excluded-stage-b",
          stage: "title-abstract",
          decision: "include",
          reason: "Passed title/abstract screening to verify methodology at full text.",
          reviewer: "Demo fixture — illustrative only",
          createdAt: now,
          humanConfirmed: true,
          aiDecision: "borderline",
          aiConfidence: 0.54,
          aiRationaleQuote: "Evaluates a hand-crafted finite-state morphological analyzer",
          aiAgreement: false,
          humanOverride: true,
        },
        {
          id: "openlitreview-demo-excluded-stage-b-full-text",
          projectId: DEMO_PROJECT_ID,
          paperId: "openlitreview-demo-excluded-stage-b",
          stage: "full-text",
          decision: "exclude",
          reason: "Wrong intervention",
          exclusionReason: "Wrong intervention",
          reviewer: "Demo fixture — illustrative only",
          createdAt: now,
          humanConfirmed: true,
          aiDecision: "exclude",
          aiConfidence: 0.89,
          aiRationaleQuote: "hand-crafted finite-state morphological analyzer rather than a neural language model",
          aiSuggestedExclusionReason: "Wrong intervention",
          aiAgreement: true,
          humanOverride: false,
        },
      ];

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
          verificationStatus: "matched",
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

      const rubric: QualityRubricRecord = {
        id: `${DEMO_PROJECT_ID}-quality-rubric`,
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

      const qualityScores: QualityScoreRecord[] = demoPapers.map((paper, paperIndex) => {
        const scores = illustrativeScores[paperIndex];
        const totalScore = scores.reduce<number>((sum, value) => sum + value, 0);
        return {
          id: `${paper.id}-demo-quality`,
          projectId: DEMO_PROJECT_ID,
          paperId: paper.id,
          criteria: defaultQualityCriteria.map((criterion, criterionIndex) => ({
            criterionId: criterion.id,
            question: criterion.question,
            score: scores[criterionIndex],
            note: "DEMO ONLY: illustrative human-confirmed appraisal score.",
            aiScore: scores[criterionIndex],
          })),
          totalScore,
          assessedAt: now,
          aiSuggestedAt: now,
          humanConfirmedAt: now,
          rubricSignature: qualityRubricSignature(defaultQualityCriteria),
        };
      });

      await db.projects.add(project);
      await db.protocols.add(protocol);
      await db.papers.bulkAdd(papers);
      await db.intakeLogs.bulkAdd(intakeLogs);
      await db.screeningLogs.bulkAdd(screeningLogs);
      await db.extractions.bulkAdd(extractions);
      await db.extractionColumns.bulkAdd(columns);
      await db.qualityRubrics.add(rubric);
      await db.qualityScores.bulkAdd(qualityScores);
      return { project, protocol };
    },
  );
}

/**
 * Exports a copyright-safe showcase demo bundle for a single project.
 * Raw full PDF page text (`paper.pages`) is stripped so the JSON can be shared publicly
 * while preserving protocol, metadata, DOIs, PDF filenames, PRISMA counts, screening logs,
 * verified short verbatim quotes + page numbers, and quality scores.
 */
export async function exportShowcaseBundle(projectId: string): Promise<ShowcaseBundle> {
  const [
    project,
    protocols,
    papers,
    intakeLogs,
    screeningLogs,
    extractions,
    extractionColumns,
    qualityRubrics,
    qualityScores,
  ] = await Promise.all([
    db.projects.get(projectId),
    db.protocols.where("projectId").equals(projectId).toArray(),
    db.papers.where("projectId").equals(projectId).toArray(),
    db.intakeLogs.where("projectId").equals(projectId).toArray(),
    db.screeningLogs.where("projectId").equals(projectId).toArray(),
    db.extractions.where("projectId").equals(projectId).toArray(),
    db.extractionColumns.where("projectId").equals(projectId).toArray(),
    db.qualityRubrics.where("projectId").equals(projectId).toArray(),
    db.qualityScores.where("projectId").equals(projectId).toArray(),
  ]);

  if (!project) {
    throw new Error("Active review project could not be found.");
  }

  protocols.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const strippedPapers = papers.map((paper) => {
    const rest = { ...paper };
    delete rest.pages;
    return rest;
  });

  return {
    format: SHOWCASE_BUNDLE_FORMAT,
    version: SHOWCASE_BUNDLE_VERSION,
    exportedAt: new Date().toISOString(),
    copyrightNotice: "Raw full PDF page text has been stripped for copyright-safe sharing. Only metadata, DOIs, PDF filenames, PRISMA counts, screening logs, verified short verbatim quotes with page numbers, and quality scores are included.",
    data: {
      project: {
        ...project,
        isDemo: true,
        isShowcaseReference: true,
      },
      protocol: protocols[0] ?? null,
      papers: strippedPapers,
      intakeLogs,
      screeningLogs,
      extractions,
      extractionColumns,
      qualityRubrics,
      qualityScores,
    },
  };
}

/**
 * Loads an exported copyright-safe SLR showcase bundle as an isolated demo/reference project
 * without overwriting the user's active review.
 */
export async function loadShowcaseReference(rawJson: string): Promise<{ project: ProjectRecord; protocol: ProtocolRecord | null }> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error("The selected file is not valid JSON.");
  }

  if (!isShowcaseBundle(parsed)) {
    throw new Error("This file is not a valid OpenLitReview showcase reference bundle (.json).");
  }

  const src = parsed.data;
  const now = new Date().toISOString();
  const baseSlug = (src.project.name || "slr-reference")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "slr-reference";
  const referenceProjectId = `openlitreview-ref-${baseSlug}`;
  const prefix = (id: string) => `${referenceProjectId}::${id}`;

  const paperIdMap = new Map<string, string>();
  const papers: PaperRecord[] = src.papers.map((rawPaper) => {
    const paper = rawPaper as Partial<PaperRecord> & { id: string; title: string };
    const nextId = prefix(paper.id);
    paperIdMap.set(paper.id, nextId);
    const sourceDb = typeof paper.sourceDb === "string" && paper.sourceDb.trim()
      ? paper.sourceDb
      : typeof paper.source === "string" && paper.source.trim()
        ? paper.source
        : "Import";
    return {
      ...paper,
      id: nextId,
      projectId: referenceProjectId,
      title: typeof paper.title === "string" ? paper.title : "Untitled paper",
      authors: Array.isArray(paper.authors) ? paper.authors : [],
      year: typeof paper.year === "number" ? paper.year : null,
      doi: typeof paper.doi === "string" ? paper.doi : null,
      abstract: typeof paper.abstract === "string" ? paper.abstract : "",
      source: typeof paper.source === "string" && paper.source.trim() ? paper.source : sourceDb,
      sourceDb,
      sourceDbs: Array.isArray(paper.sourceDbs) && paper.sourceDbs.length > 0
        ? paper.sourceDbs
        : [sourceDb],
      pdfFilename: typeof paper.pdfFilename === "string" ? paper.pdfFilename : null,
      pages: Array.isArray(paper.pages) ? paper.pages : [],
      importedAt: typeof paper.importedAt === "string" ? paper.importedAt : now,
    };
  });

  const project: ProjectRecord = {
    ...src.project,
    id: referenceProjectId,
    name: src.project.name.startsWith("REFERENCE") ? src.project.name : `REFERENCE — ${src.project.name}`,
    updatedAt: now,
    isDemo: true,
    isShowcaseReference: true,
  };

  const protocol: ProtocolRecord | null = src.protocol
    ? {
      ...src.protocol,
      id: prefix(src.protocol.id),
      projectId: referenceProjectId,
      researchQuestions: Array.isArray(src.protocol.researchQuestions) ? src.protocol.researchQuestions : [],
      searchStrings: Array.isArray(src.protocol.searchStrings) ? src.protocol.searchStrings : [],
      inclusionCriteria: Array.isArray(src.protocol.inclusionCriteria) ? src.protocol.inclusionCriteria : [],
      exclusionCriteria: Array.isArray(src.protocol.exclusionCriteria) ? src.protocol.exclusionCriteria : [],
    }
    : null;

  const intakeLogs: IntakeLogRecord[] = src.intakeLogs.map((log) => ({
    ...log,
    id: prefix(log.id),
    projectId: referenceProjectId,
  }));

  const screeningLogs: ScreeningLogRecord[] = src.screeningLogs.map((log) => ({
    ...log,
    id: prefix(log.id),
    projectId: referenceProjectId,
    paperId: paperIdMap.get(log.paperId) ?? prefix(log.paperId),
  }));

  const extractions: ExtractionRecord[] = src.extractions.map((record) => ({
    ...record,
    id: prefix(record.id),
    projectId: referenceProjectId,
    paperId: paperIdMap.get(record.paperId) ?? prefix(record.paperId),
  }));

  const extractionColumns: ExtractionColumnRecord[] = src.extractionColumns.map((col) => ({
    ...col,
    id: prefix(col.id),
    projectId: referenceProjectId,
  }));

  const qualityRubrics: QualityRubricRecord[] = src.qualityRubrics.map((rubric) => ({
    ...rubric,
    id: prefix(rubric.id),
    projectId: referenceProjectId,
  }));

  const qualityScores: QualityScoreRecord[] = src.qualityScores.map((score) => ({
    ...score,
    id: prefix(score.id),
    projectId: referenceProjectId,
    paperId: paperIdMap.get(score.paperId) ?? prefix(score.paperId),
    criteria: Array.isArray(score.criteria) ? score.criteria : [],
  }));

  await db.transaction(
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
      await deleteProjectRows(referenceProjectId);
      await db.projects.put(project);
      if (protocol) await db.protocols.put(protocol);
      if (papers.length) await db.papers.bulkPut(papers);
      if (intakeLogs.length) await db.intakeLogs.bulkPut(intakeLogs);
      if (screeningLogs.length) await db.screeningLogs.bulkPut(screeningLogs);
      if (extractions.length) await db.extractions.bulkPut(extractions);
      if (extractionColumns.length) await db.extractionColumns.bulkPut(extractionColumns);
      if (qualityRubrics.length) await db.qualityRubrics.bulkPut(qualityRubrics);
      if (qualityScores.length) await db.qualityScores.bulkPut(qualityScores);
    },
  );

  return { project, protocol };
}

async function deleteProjectRows(projectId: string): Promise<void> {
  await Promise.all([
    db.projects.delete(projectId),
    db.protocols.where("projectId").equals(projectId).delete(),
    db.papers.where("projectId").equals(projectId).delete(),
    db.intakeLogs.where("projectId").equals(projectId).delete(),
    db.screeningLogs.where("projectId").equals(projectId).delete(),
    db.extractions.where("projectId").equals(projectId).delete(),
    db.extractionColumns.where("projectId").equals(projectId).delete(),
    db.qualityRubrics.where("projectId").equals(projectId).delete(),
    db.qualityScores.where("projectId").equals(projectId).delete(),
  ]);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isShowcaseBundle(value: unknown): value is ShowcaseBundle {
  if (!isRecord(value) || value.format !== SHOWCASE_BUNDLE_FORMAT || value.version !== SHOWCASE_BUNDLE_VERSION) {
    return false;
  }
  const data = value.data;
  if (!isRecord(data) || !isRecord(data.project) || typeof data.project.name !== "string") {
    return false;
  }
  return (
    Array.isArray(data.papers)
    && Array.isArray(data.intakeLogs)
    && Array.isArray(data.screeningLogs)
    && Array.isArray(data.extractions)
    && Array.isArray(data.extractionColumns)
    && Array.isArray(data.qualityRubrics)
    && Array.isArray(data.qualityScores)
  );
}
