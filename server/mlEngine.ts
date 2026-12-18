export type RiskCategory = 'Low Risk' | 'Medium Risk' | 'High Risk';

export interface CreditFeatures {
  monthlyIncome: number;
  requestedAmount: number;
  existingMonthlyDebt: number;
  repaymentHistoryScore: number; // 0 to 100
  loanTenureMonths: number;
  employmentStability: number; // 0: Variable/Gig, 1: Self-Employed, 2: Salaried <2y, 3: Salaried 2y+
}

export interface FeatureImpact {
  feature: string;
  label: string;
  valueDisplay: string;
  importanceWeight: number;
  impactDirection: 'positive' | 'neutral' | 'negative';
  note: string;
}

export interface CreditPredictionResult {
  riskCategory: RiskCategory;
  probabilities: {
    low: number;
    medium: number;
    high: number;
  };
  riskScoreNormalized: number; // 0-100 where higher = higher risk
  proposedEmi: number;
  debtToIncomeRatio: number;
  loanToAnnualIncomeRatio: number;
  featureImpacts: FeatureImpact[];
  explanation: string;
  modelName: string;
  treesVoted: number;
}

export interface ModelEvaluationReport {
  modelType: string;
  datasetSize: number;
  trainSize: number;
  testSize: number;
  numTrees: number;
  maxDepth: number;
  accuracy: number;
  classes: RiskCategory[];
  confusionMatrix: number[][];
  classMetrics: Array<{
    riskClass: RiskCategory;
    precision: number;
    recall: number;
    f1Score: number;
    support: number;
  }>;
  featureImportances: Array<{
    feature: string;
    label: string;
    importance: number;
  }>;
  sensitiveAttributesExcluded: string[];
  trainedAt: string;
}

interface TreeNode {
  isLeaf: boolean;
  prediction?: number;
  classCounts?: [number, number, number];
  featureIndex?: number;
  threshold?: number;
  left?: TreeNode;
  right?: TreeNode;
}

const CLASSES: RiskCategory[] = ['Low Risk', 'Medium Risk', 'High Risk'];
const FEATURE_KEYS: Array<keyof CreditFeatures> = [
  'monthlyIncome',
  'requestedAmount',
  'existingMonthlyDebt',
  'repaymentHistoryScore',
  'loanTenureMonths',
  'employmentStability',
];
const FEATURE_LABELS: Record<keyof CreditFeatures, string> = {
  monthlyIncome: 'Monthly Income',
  requestedAmount: 'Requested Loan Amount',
  existingMonthlyDebt: 'Existing Monthly Debt',
  repaymentHistoryScore: 'Previous Repayment History',
  loanTenureMonths: 'Loan Tenure',
  employmentStability: 'Income Stability Indicator',
};

// Seeded PRNG (Mulberry32) so training & evaluation are reproducible
function createRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalNoise(rng: () => number, stdDev: number): number {
  const u1 = Math.max(rng(), 1e-9);
  const u2 = rng();
  const z0 = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
  return z0 * stdDev;
}

function toVector(f: CreditFeatures): number[] {
  const proposedEmi = f.requestedAmount / Math.max(f.loanTenureMonths, 1);
  const dti = (f.existingMonthlyDebt + proposedEmi) / Math.max(f.monthlyIncome, 1);
  const loanToAnnual = f.requestedAmount / Math.max(f.monthlyIncome * 12, 1);
  return [
    f.monthlyIncome,
    f.requestedAmount,
    f.existingMonthlyDebt,
    f.repaymentHistoryScore,
    f.loanTenureMonths,
    f.employmentStability,
    dti,
    loanToAnnual,
  ];
}

function generateSyntheticDataset(nSamples = 1200, seed = 42): Array<{ x: number[]; y: number }> {
  const rng = createRng(seed);
  const tenures = [6, 12, 18, 24, 36, 48];
  const dataset: Array<{ x: number[]; y: number }> = [];

  for (let i = 0; i < nSamples; i++) {
    const monthlyIncome = Math.round(15000 + rng() * 165000);
    const requestedAmount = Math.round(10000 + rng() * 440000);
    const existingMonthlyDebt = Math.round(rng() * (monthlyIncome * 0.55));
    const repaymentHistoryScore = Math.round(35 + rng() * 64);
    const loanTenureMonths = tenures[Math.floor(rng() * tenures.length)];

    const rStab = rng();
    const employmentStability = rStab < 0.12 ? 0 : rStab < 0.35 ? 1 : rStab < 0.65 ? 2 : 3;

    const proposedEmi = requestedAmount / loanTenureMonths;
    const dti = (existingMonthlyDebt + proposedEmi) / Math.max(monthlyIncome, 1);
    const loanToAnnual = requestedAmount / Math.max(monthlyIncome * 12, 1);

    // Actuarial risk surface with realistic boundary noise
    let riskIndex =
      dti * 52.0 +
      (100 - repaymentHistoryScore) * 0.45 +
      loanToAnnual * 22.0 +
      (3 - employmentStability) * 6.5 +
      normalNoise(rng, 2.8);

    const y = riskIndex < 32 ? 0 : riskIndex < 52 ? 1 : 2;
    dataset.push({
      x: [
        monthlyIncome,
        requestedAmount,
        existingMonthlyDebt,
        repaymentHistoryScore,
        loanTenureMonths,
        employmentStability,
        dti,
        loanToAnnual,
      ],
      y,
    });
  }

  return dataset;
}

function giniImpurity(counts: [number, number, number], total: number): number {
  if (total === 0) return 0;
  let sumSq = 0;
  for (let c = 0; c < 3; c++) {
    const p = counts[c] / total;
    sumSq += p * p;
  }
  return 1 - sumSq;
}

function countClasses(rows: Array<{ x: number[]; y: number }>): [number, number, number] {
  const counts: [number, number, number] = [0, 0, 0];
  for (const r of rows) counts[r.y]++;
  return counts;
}

function argmax(counts: [number, number, number]): number {
  let bestIdx = 0;
  if (counts[1] > counts[bestIdx]) bestIdx = 1;
  if (counts[2] > counts[bestIdx]) bestIdx = 2;
  return bestIdx;
}

function buildDecisionTree(
  rows: Array<{ x: number[]; y: number }>,
  depth: number,
  maxDepth: number,
  minSamplesLeaf: number,
  rng: () => number,
  featureGainAccumulator: number[]
): TreeNode {
  const counts = countClasses(rows);
  const total = rows.length;
  const majorityClass = argmax(counts);
  const parentGini = giniImpurity(counts, total);

  if (depth >= maxDepth || total < minSamplesLeaf * 2 || parentGini === 0) {
    return { isLeaf: true, prediction: majorityClass, classCounts: counts };
  }

  // Random Forest feature subsampling (mtry = 4 features per split)
  const indices = [0, 1, 2, 3, 4, 5, 6, 7];
  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  const candidateFeatures = indices.slice(0, 4);

  let bestGain = 0;
  let bestFeature = -1;
  let bestThreshold = 0;
  let bestLeft: Array<{ x: number[]; y: number }> = [];
  let bestRight: Array<{ x: number[]; y: number }> = [];

  for (const fIdx of candidateFeatures) {
    const sorted = [...rows].sort((a, b) => a.x[fIdx] - b.x[fIdx]);
    // Evaluate up to 18 quantile split thresholds for fast deterministic CART training
    const step = Math.max(1, Math.floor(sorted.length / 18));
    for (let i = minSamplesLeaf; i < sorted.length - minSamplesLeaf; i += step) {
      const valA = sorted[i - 1].x[fIdx];
      const valB = sorted[i].x[fIdx];
      if (valA === valB) continue;
      const threshold = (valA + valB) / 2;

      const leftRows = sorted.slice(0, i);
      const rightRows = sorted.slice(i);
      const leftCounts = countClasses(leftRows);
      const rightCounts = countClasses(rightRows);

      const weightedGini =
        (leftRows.length / total) * giniImpurity(leftCounts, leftRows.length) +
        (rightRows.length / total) * giniImpurity(rightCounts, rightRows.length);

      const gain = parentGini - weightedGini;
      if (gain > bestGain) {
        bestGain = gain;
        bestFeature = fIdx;
        bestThreshold = threshold;
        bestLeft = leftRows;
        bestRight = rightRows;
      }
    }
  }

  if (bestFeature === -1 || bestGain <= 1e-6) {
    return { isLeaf: true, prediction: majorityClass, classCounts: counts };
  }

  featureGainAccumulator[bestFeature] += bestGain * total;

  return {
    isLeaf: false,
    featureIndex: bestFeature,
    threshold: bestThreshold,
    left: buildDecisionTree(bestLeft, depth + 1, maxDepth, minSamplesLeaf, rng, featureGainAccumulator),
    right: buildDecisionTree(bestRight, depth + 1, maxDepth, minSamplesLeaf, rng, featureGainAccumulator),
  };
}

function predictTree(node: TreeNode, x: number[]): [number, number, number] {
  if (node.isLeaf) {
    return node.classCounts || [0, 0, 0];
  }
  const fIdx = node.featureIndex!;
  if (x[fIdx] <= node.threshold!) {
    return predictTree(node.left!, x);
  }
  return predictTree(node.right!, x);
}

class RandomForestCreditModel {
  private trees: TreeNode[] = [];
  private featureImportanceMap: Record<keyof CreditFeatures, number>;
  private evaluationReport: ModelEvaluationReport;

  constructor() {
    const NUM_TREES = 15;
    const MAX_DEPTH = 7;
    const MIN_LEAF = 4;
    const rng = createRng(202604);

    const dataset = generateSyntheticDataset(1200, 42);
    // Deterministic shuffle before 80/20 split
    for (let i = dataset.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [dataset[i], dataset[j]] = [dataset[j], dataset[i]];
    }

    const splitIdx = Math.floor(dataset.length * 0.8);
    const trainSet = dataset.slice(0, splitIdx);
    const testSet = dataset.slice(splitIdx);

    const gainAccumulator = [0, 0, 0, 0, 0, 0, 0, 0];

    for (let t = 0; t < NUM_TREES; t++) {
      // Bootstrap sample with replacement
      const bootstrap: Array<{ x: number[]; y: number }> = [];
      for (let i = 0; i < trainSet.length; i++) {
        bootstrap.push(trainSet[Math.floor(rng() * trainSet.length)]);
      }
      this.trees.push(buildDecisionTree(bootstrap, 0, MAX_DEPTH, MIN_LEAF, rng, gainAccumulator));
    }

    const totalGain = gainAccumulator.reduce((acc, v) => acc + v, 0) || 1;
    const rawImportances = gainAccumulator.map((g) => g / totalGain);
    this.featureImportanceMap = {
      monthlyIncome: Number((rawImportances[0] + rawImportances[6] * 0.4).toFixed(4)),
      requestedAmount: Number((rawImportances[1] + rawImportances[7]).toFixed(4)),
      existingMonthlyDebt: Number((rawImportances[2] + rawImportances[6] * 0.6).toFixed(4)),
      repaymentHistoryScore: Number(rawImportances[3].toFixed(4)),
      loanTenureMonths: Number(rawImportances[4].toFixed(4)),
      employmentStability: Number(rawImportances[5].toFixed(4)),
    };

    // Evaluate on held-out 20% test set
    const confusionMatrix: number[][] = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ];
    let correct = 0;

    for (const sample of testSet) {
      const predIdx = this.predictClassIndex(sample.x).predictedIndex;
      confusionMatrix[sample.y][predIdx]++;
      if (predIdx === sample.y) correct++;
    }

    const classMetrics = CLASSES.map((riskClass, cIdx) => {
      const tp = confusionMatrix[cIdx][cIdx];
      const fp = confusionMatrix.reduce((sum, row, rIdx) => (rIdx === cIdx ? sum : sum + row[cIdx]), 0);
      const fn = confusionMatrix[cIdx].reduce((sum, val, colIdx) => (colIdx === cIdx ? sum : sum + val), 0);
      const support = confusionMatrix[cIdx].reduce((sum, val) => sum + val, 0);
      const precision = tp + fp > 0 ? Number((tp / (tp + fp)).toFixed(4)) : 0;
      const recall = tp + fn > 0 ? Number((tp / (tp + fn)).toFixed(4)) : 0;
      const f1Score =
        precision + recall > 0 ? Number(((2 * precision * recall) / (precision + recall)).toFixed(4)) : 0;
      return { riskClass, precision, recall, f1Score, support };
    });

    const featureImportances = FEATURE_KEYS.map((k) => ({
      feature: k,
      label: FEATURE_LABELS[k],
      importance: this.featureImportanceMap[k],
    })).sort((a, b) => b.importance - a.importance);

    this.evaluationReport = {
      modelType: 'Random Forest Classifier (15 CART Decision Trees, Gini Impurity)',
      datasetSize: dataset.length,
      trainSize: trainSet.length,
      testSize: testSet.length,
      numTrees: NUM_TREES,
      maxDepth: MAX_DEPTH,
      accuracy: Number((correct / testSet.length).toFixed(4)),
      classes: CLASSES,
      confusionMatrix,
      classMetrics,
      featureImportances,
      sensitiveAttributesExcluded: [
        'Gender',
        'Caste / Religion',
        'Aadhaar / National ID',
        'PAN Number',
        'Bank Account Number',
        'Home Address / Pin Code',
      ],
      trainedAt: new Date().toISOString(),
    };
  }

  private predictClassIndex(x: number[]): {
    predictedIndex: number;
    probabilities: [number, number, number];
  } {
    const classProbs: [number, number, number] = [0, 0, 0];
    for (const tree of this.trees) {
      const counts = predictTree(tree, x);
      const total = counts[0] + counts[1] + counts[2] || 1;
      classProbs[0] += counts[0] / total;
      classProbs[1] += counts[1] / total;
      classProbs[2] += counts[2] / total;
    }
    const n = this.trees.length || 1;
    const normalized: [number, number, number] = [
      Number((classProbs[0] / n).toFixed(4)),
      Number((classProbs[1] / n).toFixed(4)),
      Number((classProbs[2] / n).toFixed(4)),
    ];
    return {
      predictedIndex: argmax(normalized),
      probabilities: normalized,
    };
  }

  public predict(features: CreditFeatures): CreditPredictionResult {
    const vector = toVector(features);
    const { predictedIndex, probabilities } = this.predictClassIndex(vector);
    const riskCategory = CLASSES[predictedIndex];

    const proposedEmi = Math.round(features.requestedAmount / Math.max(features.loanTenureMonths, 1));
    const debtToIncomeRatio = Number(
      ((features.existingMonthlyDebt + proposedEmi) / Math.max(features.monthlyIncome, 1)).toFixed(4)
    );
    const loanToAnnualIncomeRatio = Number(
      (features.requestedAmount / Math.max(features.monthlyIncome * 12, 1)).toFixed(4)
    );
    const riskScoreNormalized = Math.round(probabilities[1] * 50 + probabilities[2] * 100);

    const stabilityNames = ['Variable / Freelance', 'Self-Employed / Contract', 'Salaried (< 2 yrs)', 'Salaried (2+ yrs)'];

    const featureImpacts: FeatureImpact[] = [
      {
        feature: 'repaymentHistoryScore',
        label: 'Previous Repayment History',
        valueDisplay: `${features.repaymentHistoryScore} / 100`,
        importanceWeight: this.featureImportanceMap.repaymentHistoryScore,
        impactDirection:
          features.repaymentHistoryScore >= 78 ? 'positive' : features.repaymentHistoryScore >= 58 ? 'neutral' : 'negative',
        note:
          features.repaymentHistoryScore >= 78
            ? 'Consistent historical repayments significantly lower default probability.'
            : features.repaymentHistoryScore >= 58
              ? 'Moderate repayment track record introduces measured caution.'
              : 'Irregular prior repayment score elevates predicted credit risk.',
      },
      {
        feature: 'existingMonthlyDebt',
        label: 'Debt-to-Income Load (with EMI)',
        valueDisplay: `${(debtToIncomeRatio * 100).toFixed(1)}% DTI`,
        importanceWeight: Number((this.featureImportanceMap.existingMonthlyDebt + this.featureImportanceMap.monthlyIncome).toFixed(4)),
        impactDirection: debtToIncomeRatio <= 0.35 ? 'positive' : debtToIncomeRatio <= 0.5 ? 'neutral' : 'negative',
        note:
          debtToIncomeRatio <= 0.35
            ? `Combined monthly obligations (₹${(features.existingMonthlyDebt + proposedEmi).toLocaleString('en-IN')}) remain comfortably under 35% of monthly income.`
            : debtToIncomeRatio <= 0.5
              ? `Combined obligations occupy ${(debtToIncomeRatio * 100).toFixed(1)}% of monthly income, leaving moderate buffer.`
              : `High monthly debt load (${(debtToIncomeRatio * 100).toFixed(1)}% DTI) strains repayment capacity.`,
      },
      {
        feature: 'requestedAmount',
        label: 'Requested Principal vs Annual Income',
        valueDisplay: `₹${features.requestedAmount.toLocaleString('en-IN')} (${(loanToAnnualIncomeRatio * 100).toFixed(1)}%)`,
        importanceWeight: this.featureImportanceMap.requestedAmount,
        impactDirection:
          loanToAnnualIncomeRatio <= 0.35 ? 'positive' : loanToAnnualIncomeRatio <= 0.65 ? 'neutral' : 'negative',
        note:
          loanToAnnualIncomeRatio <= 0.35
            ? 'Requested principal is conservative relative to annual earning capacity.'
            : loanToAnnualIncomeRatio <= 0.65
              ? 'Loan size is balanced relative to annual income.'
              : 'Requested principal represents a large share of annual income.',
      },
      {
        feature: 'employmentStability',
        label: 'Income Stability Indicator',
        valueDisplay: stabilityNames[Math.min(3, Math.max(0, Math.round(features.employmentStability)))],
        importanceWeight: this.featureImportanceMap.employmentStability,
        impactDirection:
          features.employmentStability >= 2 ? 'positive' : features.employmentStability === 1 ? 'neutral' : 'negative',
        note:
          features.employmentStability >= 2
            ? 'Steady salaried income supports predictable monthly installments.'
            : 'Variable or shorter-tenure earnings reduce cash-flow predictability.',
      },
      {
        feature: 'loanTenureMonths',
        label: 'Loan Tenure & Installment Pacing',
        valueDisplay: `${features.loanTenureMonths} months (₹${proposedEmi.toLocaleString('en-IN')}/mo)`,
        importanceWeight: this.featureImportanceMap.loanTenureMonths,
        impactDirection: proposedEmi / Math.max(features.monthlyIncome, 1) <= 0.2 ? 'positive' : 'neutral',
        note: `Amortizing over ${features.loanTenureMonths} months sets an estimated installment of ₹${proposedEmi.toLocaleString('en-IN')}/month.`,
      },
    ];

    const topPositive = featureImpacts.filter((f) => f.impactDirection === 'positive').map((f) => f.label);
    const topNegative = featureImpacts.filter((f) => f.impactDirection === 'negative').map((f) => f.label);

    let explanation = `The 15-tree Random Forest classifier assigned ${riskCategory} (${Math.round(
      Math.max(...probabilities) * 100
    )}% ensemble confidence) based on an estimated monthly installment of ₹${proposedEmi.toLocaleString(
      'en-IN'
    )} and a total Debt-to-Income ratio of ${(debtToIncomeRatio * 100).toFixed(1)}%. `;

    if (topPositive.length > 0) {
      explanation += `Favorable drivers: ${topPositive.join(', ')}. `;
    }
    if (topNegative.length > 0) {
      explanation += `Risk-elevating drivers: ${topNegative.join(', ')}.`;
    } else if (riskCategory === 'Medium Risk') {
      explanation += `Balanced mid-tier debt ratios and stability metrics place this application in the moderate review band.`;
    }

    return {
      riskCategory,
      probabilities: {
        low: probabilities[0],
        medium: probabilities[1],
        high: probabilities[2],
      },
      riskScoreNormalized,
      proposedEmi,
      debtToIncomeRatio,
      loanToAnnualIncomeRatio,
      featureImpacts,
      explanation: explanation.trim(),
      modelName: 'FinTrust Random Forest v1 (15 CART Estimators)',
      treesVoted: this.trees.length,
    };
  }

  public getEvaluationReport(): ModelEvaluationReport {
    return this.evaluationReport;
  }
}

export const creditRiskModel = new RandomForestCreditModel();
